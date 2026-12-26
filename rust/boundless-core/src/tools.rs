#![forbid(unsafe_code)]

//! Native Rust implementation of core `/api/v1/info` and `/api/v1/tools/*` operations,
//! sharing optimistic lock (`if_revision`), `dry_run`, and SQLite `receipts` idempotency
//! with `notebook_api.py`, plus native `eval_formula` backed by `boundless-formula`.

use crate::store::{now_ms, ReceiptMemo, Store, StoreError};
use boundless_formula::builtins::{RuntimeContext, MAX_TZ_OFFSET_MIN, MIN_TZ_OFFSET_MIN};
use boundless_formula::eval::{eval_source, MapResolver};
use boundless_formula::value::Value as FValue;
use rand::RngCore;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

fn new_uid(prefix: &str) -> String {
    let mut b = [0u8; 8];
    rand::rngs::OsRng.fill_bytes(&mut b);
    format!("{prefix}_{}", hex::encode(b))
}

fn strip_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

fn page_is_trashed(pages: &Map<String, Value>, page_id: &str) -> bool {
    let mut cur = Some(page_id);
    let mut hops = 0;
    while let Some(id) = cur {
        if hops > 64 {
            break;
        }
        hops += 1;
        let Some(p) = pages.get(id).and_then(Value::as_object) else {
            break;
        };
        if p.get("trash").and_then(Value::as_i64).unwrap_or(0) > 0 {
            return true;
        }
        cur = p.get("parent").and_then(Value::as_str);
    }
    false
}

fn is_guarded_tool(tool: &str) -> bool {
    matches!(
        tool,
        "update_page" | "trash_page" | "restore_page" | "update_record"
    )
}

fn is_read_tool(tool: &str) -> bool {
    matches!(
        tool,
        "workspace_info"
            | "list_pages"
            | "search_notes"
            | "get_page"
            | "list_databases"
            | "query_database"
            | "eval_formula"
    )
}

pub fn tools_catalog() -> Value {
    let defs = [
        ("workspace_info", true, "Read current revision, name, and counts."),
        ("list_pages", true, "List pages with optional parent, row, and trash filters."),
        ("search_notes", true, "Search page titles and block text."),
        ("get_page", true, "Read a page by ID with blocks and properties."),
        ("list_databases", true, "List database schemas and columns."),
        ("query_database", true, "Read database records with optional exact filters and query."),
        ("eval_formula", true, "Evaluate a Boundless Formula 2.0 expression natively in Rust using live clock (optional tz_offset_min in -720..=840; defaults to BOUNDLESS_TZ_OFFSET_MIN or 0 UTC)."),
        ("create_page", false, "Create a note page with optional parent and icon."),
        ("update_page", false, "Rename or update icon of an unlocked page (requires if_revision)."),
        ("trash_page", false, "Soft-delete a page or database record (requires if_revision)."),
        ("restore_page", false, "Restore a trashed page or record (requires if_revision)."),
        ("create_record", false, "Add a row to a database."),
        ("update_record", false, "Update properties or title of a database record (requires if_revision)."),
    ];
    let list: Vec<Value> = defs
        .into_iter()
        .map(|(name, ro, desc)| {
            serde_json::json!({
                "name": name,
                "description": desc,
                "annotations": {
                    "readOnlyHint": ro,
                    "destructiveHint": is_guarded_tool(name),
                    "idempotentHint": ro
                }
            })
        })
        .collect();
    serde_json::json!({ "tools": list })
}

/// Resolve a live wall-clock `RuntimeContext` for HTTP formula evaluation.
///
/// Timezone precedence:
/// 1. Explicit client `tz_offset_min` (validated in `-720..=840`)
/// 2. Server/workspace environment `BOUNDLESS_TZ_OFFSET_MIN` (if valid integer in `-720..=840`)
/// 3. Default `0` (UTC)
pub fn resolve_formula_context(req_tz_offset_min: Option<i32>) -> Result<RuntimeContext, StoreError> {
    let tz = match req_tz_offset_min {
        Some(v) => {
            if !(MIN_TZ_OFFSET_MIN..=MAX_TZ_OFFSET_MIN).contains(&v) {
                return Err(StoreError::Unprocessable(format!(
                    "tz_offset_min must be between {MIN_TZ_OFFSET_MIN} and {MAX_TZ_OFFSET_MIN}"
                )));
            }
            v
        }
        None => std::env::var("BOUNDLESS_TZ_OFFSET_MIN")
            .ok()
            .and_then(|s| s.trim().parse::<i32>().ok())
            .filter(|v| (MIN_TZ_OFFSET_MIN..=MAX_TZ_OFFSET_MIN).contains(v))
            .unwrap_or(0),
    };
    Ok(RuntimeContext::now_with_tz(tz))
}

/// Shared evaluation helper used by both `/api/v1/formula/eval` and `/api/v1/tools/eval_formula`.
/// Captures one single live system timestamp per request.
pub fn eval_formula_request(
    source: &str,
    props_json: &HashMap<String, Value>,
    record_id: Option<&str>,
    tz_offset_min: Option<i32>,
) -> Result<Value, StoreError> {
    let ctx = resolve_formula_context(tz_offset_min)?;
    let props: HashMap<String, FValue> = props_json
        .iter()
        .map(|(k, v)| (k.clone(), FValue::from_json(v)))
        .collect();
    let resolver = MapResolver {
        record_id,
        props: &props,
        related: None,
    };
    Ok(match eval_source(source, &resolver, ctx) {
        Ok(v) => serde_json::json!({ "ok": true, "value": v.to_json() }),
        Err(e) => serde_json::json!({ "ok": false, "error": e.message }),
    })
}

pub fn execute_tool(store: &Store, tool: &str, args: &Value) -> Result<Value, StoreError> {
    let Some(arg_obj) = args.as_object() else {
        return Err(StoreError::Unprocessable("Arguments must be a JSON object".into()));
    };

    if tool == "eval_formula" {
        let source = arg_obj
            .get("source")
            .and_then(Value::as_str)
            .ok_or_else(|| StoreError::Unprocessable("source is required".into()))?;
        let mut props_json = HashMap::new();
        if let Some(pm) = arg_obj.get("props").and_then(Value::as_object) {
            for (k, v) in pm {
                props_json.insert(k.clone(), v.clone());
            }
        }
        let tz_offset_min = match arg_obj.get("tz_offset_min") {
            None | Some(Value::Null) => None,
            Some(v) => {
                let n = v.as_i64().ok_or_else(|| {
                    StoreError::Unprocessable("tz_offset_min must be an integer".into())
                })?;
                let tz = i32::try_from(n).map_err(|_| {
                    StoreError::Unprocessable("tz_offset_min out of range".into())
                })?;
                Some(tz)
            }
        };
        return eval_formula_request(
            source,
            &props_json,
            arg_obj.get("record_id").and_then(Value::as_str),
            tz_offset_min,
        );
    }

    // Check idempotency receipt before mutation
    let request_id = arg_obj.get("request_id").and_then(Value::as_str);
    let fingerprint = if let Some(rid) = request_id {
        if rid.is_empty() || rid.len() > 128 {
            return Err(StoreError::Unprocessable("Invalid request_id".into()));
        }
        let fp_input = serde_json::json!({ "tool": tool, "args": args });
        let fp = hex::encode(Sha256::digest(serde_json::to_vec(&fp_input).unwrap_or_default()));
        if let Some((prev_fp, prev_res)) = store.receipt(rid)? {
            if prev_fp != fp {
                return Err(StoreError::Conflict(serde_json::json!({
                    "error": "request_id already used with different arguments",
                    "code": "idempotency_conflict"
                })));
            }
            return Ok(prev_res);
        }
        Some(fp)
    } else {
        None
    };

    let (rev, doc_opt) = store.read_head_parsed()?;
    let Some(mut doc) = doc_opt else {
        if tool == "workspace_info" {
            return Ok(serde_json::json!({
                "revision": 0,
                "name": "",
                "pages": 0,
                "records": 0,
                "databases": 0,
                "trash": 0
            }));
        }
        return Err(StoreError::NotFound("Workspace not initialized".into()));
    };

    if is_read_tool(tool) {
        return run_read_tool(rev, &doc, tool, arg_obj);
    }

    // Write tools: enforce if_revision when supplied or required
    let if_rev = arg_obj.get("if_revision").and_then(Value::as_i64);
    if is_guarded_tool(tool) && if_rev.is_none() {
        return Err(StoreError::Unprocessable(format!(
            "{tool} requires if_revision"
        )));
    }
    if let Some(expected) = if_rev {
        if expected != rev {
            return Err(StoreError::Conflict(serde_json::json!({
                "error": "Revision conflict",
                "revision": rev
            })));
        }
    }
    let dry_run = arg_obj.get("dry_run").and_then(Value::as_bool) == Some(true);

    let (mut result, label) = apply_write_tool(&mut doc, tool, arg_obj)?;
    if dry_run {
        if let Some(obj) = result.as_object_mut() {
            obj.insert("dry_run".into(), Value::Bool(true));
            obj.insert("revision".into(), Value::from(rev));
        }
        return Ok(result);
    }

    let memo = match (request_id, fingerprint.as_deref()) {
        (Some(rid), Some(fp)) => Some(ReceiptMemo {
            request_id: rid,
            fingerprint: fp,
            result_json: result.clone(),
        }),
        _ => None,
    };
    let next_rev = store.commit_full_doc(rev, &doc, &label, memo)?;
    if let Some(obj) = result.as_object_mut() {
        obj.insert("revision".into(), Value::from(next_rev));
    }
    Ok(result)
}

fn run_read_tool(
    rev: i64,
    doc: &Value,
    tool: &str,
    args: &Map<String, Value>,
) -> Result<Value, StoreError> {
    let pages = doc
        .get("pages")
        .and_then(Value::as_object)
        .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
    let dbs = doc
        .get("dbs")
        .and_then(Value::as_object)
        .ok_or_else(|| StoreError::Internal("Missing dbs".into()))?;

    let offset = args.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
    let limit = args
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(50)
        .clamp(1, 200) as usize;

    match tool {
        "workspace_info" => {
            let mut page_count = 0usize;
            let mut record_count = 0usize;
            let mut trash_count = 0usize;
            for (id, p) in pages {
                if page_is_trashed(pages, id) {
                    trash_count += 1;
                } else if p.get("db").and_then(Value::as_str).is_some() {
                    record_count += 1;
                } else {
                    page_count += 1;
                }
            }
            let db_count = dbs
                .values()
                .filter(|d| d.get("trash").and_then(Value::as_i64).unwrap_or(0) == 0)
                .count();
            Ok(serde_json::json!({
                "revision": rev,
                "name": doc.get("name").and_then(Value::as_str).unwrap_or(""),
                "pages": page_count,
                "records": record_count,
                "databases": db_count,
                "trash": trash_count
            }))
        }
        "list_pages" => {
            let parent_filter = args.get("parent_id").and_then(Value::as_str);
            let include_rows = args.get("include_rows").and_then(Value::as_bool) == Some(true);
            let want_trash = args.get("trash").and_then(Value::as_bool) == Some(true);
            let mut items = Vec::new();
            for (id, p) in pages {
                let trashed = page_is_trashed(pages, id);
                if trashed != want_trash {
                    continue;
                }
                let is_row = p.get("db").and_then(Value::as_str).is_some();
                if is_row && !include_rows {
                    continue;
                }
                if let Some(pid) = parent_filter {
                    let actual = p.get("parent").and_then(Value::as_str).unwrap_or("");
                    if actual != pid {
                        continue;
                    }
                }
                items.push(serde_json::json!({
                    "id": id,
                    "title": p.get("title").and_then(Value::as_str).unwrap_or(""),
                    "parent_id": p.get("parent").cloned().unwrap_or(Value::Null),
                    "db": p.get("db").cloned().unwrap_or(Value::Null),
                    "updated": p.get("updated").cloned().unwrap_or(Value::Null)
                }));
            }
            let total = items.len();
            let slice: Vec<Value> = items.into_iter().skip(offset).take(limit).collect();
            Ok(serde_json::json!({ "revision": rev, "total": total, "pages": slice }))
        }
        "search_notes" => {
            let q = args
                .get("query")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("query is required".into()))?
                .to_lowercase();
            let include_rows = args.get("include_rows").and_then(Value::as_bool) == Some(true);
            let mut hits = Vec::new();
            for (id, p) in pages {
                if page_is_trashed(pages, id) {
                    continue;
                }
                if !include_rows && p.get("db").and_then(Value::as_str).is_some() {
                    continue;
                }
                let title = p.get("title").and_then(Value::as_str).unwrap_or("");
                let mut excerpt = String::new();
                let mut matched = title.to_lowercase().contains(&q);
                if let Some(blocks) = p.get("blocks").and_then(Value::as_array) {
                    for b in blocks {
                        if let Some(html) = b.get("html").and_then(Value::as_str) {
                            let plain = strip_html(html);
                            if plain.to_lowercase().contains(&q) {
                                matched = true;
                                if excerpt.is_empty() {
                                    excerpt = plain.chars().take(160).collect();
                                }
                            }
                        }
                    }
                }
                if matched {
                    hits.push(serde_json::json!({
                        "id": id,
                        "title": title,
                        "excerpt": excerpt
                    }));
                }
            }
            let total = hits.len();
            let slice: Vec<Value> = hits.into_iter().skip(offset).take(limit).collect();
            Ok(serde_json::json!({ "revision": rev, "total": total, "results": slice }))
        }
        "get_page" => {
            let pid = args
                .get("page_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("page_id is required".into()))?;
            let Some(p) = pages.get(pid) else {
                return Err(StoreError::NotFound("Page not found".into()));
            };
            Ok(serde_json::json!({ "revision": rev, "page": p }))
        }
        "list_databases" => {
            let page_filter = args.get("page_id").and_then(Value::as_str);
            let mut items = Vec::new();
            for (id, db) in dbs {
                if db.get("trash").and_then(Value::as_i64).unwrap_or(0) > 0 {
                    continue;
                }
                if let Some(pid) = page_filter {
                    if db.get("page").and_then(Value::as_str) != Some(pid) {
                        continue;
                    }
                }
                items.push(serde_json::json!({
                    "id": id,
                    "title": db.get("title").and_then(Value::as_str).unwrap_or(""),
                    "page_id": db.get("page").cloned().unwrap_or(Value::Null),
                    "columns": db.get("columns").cloned().unwrap_or_else(|| Value::Array(vec![])),
                    "record_count": db.get("order").and_then(Value::as_array).map(|a| a.len()).unwrap_or(0)
                }));
            }
            let total = items.len();
            let slice: Vec<Value> = items.into_iter().skip(offset).take(limit).collect();
            Ok(serde_json::json!({ "revision": rev, "total": total, "databases": slice }))
        }
        "query_database" => {
            let db_id = args
                .get("database_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("database_id is required".into()))?;
            let Some(db) = dbs.get(db_id).and_then(Value::as_object) else {
                return Err(StoreError::NotFound("Database not found".into()));
            };
            let where_map = args.get("where").and_then(Value::as_object);
            let q = args
                .get("query")
                .and_then(Value::as_str)
                .map(|s| s.to_lowercase());
            let mut col_name_to_id: HashMap<String, String> = HashMap::new();
            if let Some(cols) = db.get("columns").and_then(Value::as_array) {
                for c in cols {
                    if let (Some(cid), Some(cname)) = (
                        c.get("id").and_then(Value::as_str),
                        c.get("name").and_then(Value::as_str),
                    ) {
                        col_name_to_id.insert(cname.to_string(), cid.to_string());
                        col_name_to_id.insert(cid.to_string(), cid.to_string());
                    }
                }
            }
            let order = db
                .get("order")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let mut matched_rows = Vec::new();
            for id_val in &order {
                let Some(rid) = id_val.as_str() else { continue };
                if page_is_trashed(pages, rid) {
                    continue;
                }
                let Some(rec) = pages.get(rid).and_then(Value::as_object) else {
                    continue;
                };
                if let Some(wm) = where_map {
                    let props = rec.get("props").and_then(Value::as_object);
                    let mut ok = true;
                    for (k, expected) in wm {
                        let cid = col_name_to_id.get(k).map(String::as_str).unwrap_or(k.as_str());
                        let actual = if cid == "title" {
                            rec.get("title")
                        } else {
                            props.and_then(|pm| pm.get(cid))
                        };
                        if actual != Some(expected) {
                            ok = false;
                            break;
                        }
                    }
                    if !ok {
                        continue;
                    }
                }
                if let Some(ref qs) = q {
                    let t = rec
                        .get("title")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_lowercase();
                    if !t.contains(qs) {
                        continue;
                    }
                }
                matched_rows.push(Value::Object(rec.clone()));
            }
            let total = matched_rows.len();
            let slice: Vec<Value> = matched_rows.into_iter().skip(offset).take(limit).collect();
            Ok(serde_json::json!({ "revision": rev, "total": total, "records": slice }))
        }
        _ => Err(StoreError::NotFound(format!("Unknown tool: {tool}"))),
    }
}

fn apply_write_tool(
    doc: &mut Value,
    tool: &str,
    args: &Map<String, Value>,
) -> Result<(Value, String), StoreError> {
    let ts = now_ms();
    match tool {
        "create_page" => {
            let title = args
                .get("title")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("title is required".into()))?;
            let parent_id = args.get("parent_id").and_then(Value::as_str).filter(|s| !s.is_empty());
            let icon = args.get("icon").and_then(Value::as_str).unwrap_or("");
            let pid = new_uid("p");

            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            if let Some(parent) = parent_id {
                let Some(pp) = pages.get_mut(parent).and_then(Value::as_object_mut) else {
                    return Err(StoreError::NotFound("Parent page not found".into()));
                };
                if pp.get("locked").and_then(Value::as_bool) == Some(true) {
                    return Err(StoreError::Locked("Parent page is locked".into()));
                }
                if let Some(blks) = pp.get_mut("blocks").and_then(Value::as_array_mut) {
                    blks.push(serde_json::json!({
                        "id": new_uid("b"),
                        "type": "page",
                        "page": pid
                    }));
                }
            }
            let mut blocks = Vec::new();
            if let Some(md) = args.get("markdown").and_then(Value::as_str) {
                for line in md.lines().filter(|l| !l.trim().is_empty()) {
                    blocks.push(serde_json::json!({
                        "id": new_uid("b"),
                        "type": "text",
                        "html": line
                    }));
                }
            }
            let page = serde_json::json!({
                "id": pid,
                "title": title,
                "icon": icon,
                "parent": parent_id,
                "created": ts,
                "updated": ts,
                "props": {},
                "blocks": blocks
            });
            pages.insert(pid.clone(), page);
            Ok((
                serde_json::json!({ "id": pid, "title": title }),
                format!("API create_page: {title}"),
            ))
        }
        "update_page" => {
            let pid = args
                .get("page_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("page_id is required".into()))?;
            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            let Some(p) = pages.get_mut(pid).and_then(Value::as_object_mut) else {
                return Err(StoreError::NotFound("Page not found".into()));
            };
            if p.get("locked").and_then(Value::as_bool) == Some(true) {
                return Err(StoreError::Locked("Page is locked".into()));
            }
            if let Some(t) = args.get("title").and_then(Value::as_str) {
                p.insert("title".into(), Value::String(t.to_string()));
            }
            if let Some(ic) = args.get("icon").and_then(Value::as_str) {
                p.insert("icon".into(), Value::String(ic.to_string()));
            }
            p.insert("updated".into(), Value::from(ts));
            let title = p.get("title").and_then(Value::as_str).unwrap_or("").to_string();
            Ok((
                serde_json::json!({ "id": pid, "title": title }),
                format!("API update_page: {title}"),
            ))
        }
        "trash_page" => {
            let pid = args
                .get("page_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("page_id is required".into()))?;
            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            let Some(p) = pages.get_mut(pid).and_then(Value::as_object_mut) else {
                return Err(StoreError::NotFound("Page not found".into()));
            };
            if p.get("locked").and_then(Value::as_bool) == Some(true) {
                return Err(StoreError::Locked("Page is locked".into()));
            }
            p.insert("trash".into(), Value::from(ts));
            p.insert("updated".into(), Value::from(ts));
            Ok((
                serde_json::json!({ "id": pid, "trashed": true }),
                format!("API trash_page: {pid}"),
            ))
        }
        "restore_page" => {
            let pid = args
                .get("page_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("page_id is required".into()))?;
            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            if !pages.contains_key(pid) {
                return Err(StoreError::NotFound("Page not found".into()));
            }
            let mut cur = Some(pid.to_string());
            let mut hops = 0;
            while let Some(id) = cur {
                if hops > 64 {
                    break;
                }
                hops += 1;
                if let Some(p) = pages.get_mut(&id).and_then(Value::as_object_mut) {
                    p.remove("trash");
                    p.insert("updated".into(), Value::from(ts));
                    cur = p.get("parent").and_then(Value::as_str).map(str::to_string);
                } else {
                    break;
                }
            }
            Ok((
                serde_json::json!({ "id": pid, "restored": true }),
                format!("API restore_page: {pid}"),
            ))
        }
        "create_record" => {
            let db_id = args
                .get("database_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("database_id is required".into()))?;
            let title = args
                .get("title")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("title is required".into()))?;
            let rid = new_uid("r");
            let (db_page, seq, col_map) = {
                let dbs = doc
                    .get_mut("dbs")
                    .and_then(Value::as_object_mut)
                    .ok_or_else(|| StoreError::Internal("Missing dbs".into()))?;
                let Some(db) = dbs.get_mut(db_id).and_then(Value::as_object_mut) else {
                    return Err(StoreError::NotFound("Database not found".into()));
                };
                if db.get("locked").and_then(Value::as_bool) == Some(true) {
                    return Err(StoreError::Locked("Database is locked".into()));
                }
                let next_seq = db.get("seq").and_then(Value::as_i64).unwrap_or(0) + 1;
                db.insert("seq".into(), Value::from(next_seq));
                if let Some(ord) = db.get_mut("order").and_then(Value::as_array_mut) {
                    ord.push(Value::String(rid.clone()));
                }
                let mut cm = HashMap::new();
                if let Some(cols) = db.get("columns").and_then(Value::as_array) {
                    for c in cols {
                        if let (Some(cid), Some(cname)) = (
                            c.get("id").and_then(Value::as_str),
                            c.get("name").and_then(Value::as_str),
                        ) {
                            cm.insert(cname.to_string(), cid.to_string());
                            cm.insert(cid.to_string(), cid.to_string());
                        }
                    }
                }
                let page_owner = db.get("page").cloned().unwrap_or(Value::Null);
                (page_owner, next_seq, cm)
            };
            let mut props = Map::new();
            if let Some(in_props) = args.get("properties").and_then(Value::as_object) {
                for (k, v) in in_props {
                    let cid = col_map.get(k).cloned().unwrap_or_else(|| k.clone());
                    if !v.is_null() {
                        props.insert(cid, v.clone());
                    }
                }
            }
            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            pages.insert(
                rid.clone(),
                serde_json::json!({
                    "id": rid,
                    "title": title,
                    "db": db_id,
                    "parent": db_page,
                    "num": seq,
                    "created": ts,
                    "updated": ts,
                    "props": props,
                    "blocks": []
                }),
            );
            Ok((
                serde_json::json!({ "id": rid, "database_id": db_id, "title": title }),
                format!("API create_record: {title}"),
            ))
        }
        "update_record" => {
            let pid = args
                .get("page_id")
                .and_then(Value::as_str)
                .ok_or_else(|| StoreError::Unprocessable("page_id is required".into()))?;
            let db_id = doc
                .get("pages")
                .and_then(Value::as_object)
                .and_then(|pm| pm.get(pid))
                .and_then(|p| p.get("db"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| StoreError::NotFound("Database record not found".into()))?;
            let mut col_map = HashMap::new();
            if let Some(cols) = doc
                .get("dbs")
                .and_then(Value::as_object)
                .and_then(|dm| dm.get(&db_id))
                .and_then(|d| d.get("columns"))
                .and_then(Value::as_array)
            {
                for c in cols {
                    if let (Some(cid), Some(cname)) = (
                        c.get("id").and_then(Value::as_str),
                        c.get("name").and_then(Value::as_str),
                    ) {
                        col_map.insert(cname.to_string(), cid.to_string());
                        col_map.insert(cid.to_string(), cid.to_string());
                    }
                }
            }
            let pages = doc
                .get_mut("pages")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| StoreError::Internal("Missing pages".into()))?;
            let Some(rec) = pages.get_mut(pid).and_then(Value::as_object_mut) else {
                return Err(StoreError::NotFound("Record not found".into()));
            };
            if rec.get("locked").and_then(Value::as_bool) == Some(true) {
                return Err(StoreError::Locked("Record is locked".into()));
            }
            if let Some(t) = args.get("title").and_then(Value::as_str) {
                rec.insert("title".into(), Value::String(t.to_string()));
            }
            if let Some(in_props) = args.get("properties").and_then(Value::as_object) {
                let props = rec
                    .entry("props".to_string())
                    .or_insert_with(|| Value::Object(Map::new()))
                    .as_object_mut()
                    .ok_or_else(|| StoreError::Internal("Invalid props".into()))?;
                for (k, v) in in_props {
                    let cid = col_map.get(k).cloned().unwrap_or_else(|| k.clone());
                    if v.is_null() {
                        props.remove(&cid);
                    } else {
                        props.insert(cid, v.clone());
                    }
                }
            }
            rec.insert("updated".into(), Value::from(ts));
            Ok((
                serde_json::json!({ "id": pid, "database_id": db_id }),
                format!("API update_record: {pid}"),
            ))
        }
        _ => Err(StoreError::NotFound(format!("Unknown tool: {tool}"))),
    }
}
