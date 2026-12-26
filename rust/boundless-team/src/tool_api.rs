//! Public MCP and private CLI share one locked schema and implementation.
use crate::{common::*, grants, markdown};
pub static TOOLS: LazyLock<J> =
    LazyLock::new(|| parse(include_str!("tools.json")).expect("checked-in tool catalog"));
fn entry(name: &str) -> Option<&'static J> {
    TOOLS.items().iter().find(|t| t["tool"]["name"] == name)
}
pub fn read(name: &str) -> bool {
    matches!(
        name,
        "workspace_info"
            | "list_pages"
            | "get_page"
            | "list_databases"
            | "query_database"
            | "search_notes"
    )
}
pub fn label(name: &str) -> &str {
    entry(name).map_or(name, |e| e["label"].s())
}
pub fn allowed(p: &J, name: &str) -> bool {
    if name == "batch" {
        return grants::writes(p);
    }
    entry(name).is_some_and(|t| grants::has(p, t["right"].s()))
        && (name != "search_notes" || grants::has(p, "read"))
}
pub fn list(p: &J, remote: bool) -> Vec<&'static J> {
    TOOLS
        .items()
        .iter()
        .map(|t| &t["tool"])
        .filter(|v| (remote || v["name"] != "upload_attachment") && allowed(p, v["name"].s()))
        .collect()
}
pub fn require(b: bool, s: &str) -> Result<()> {
    ensure(b, 422, s)
}
fn validate(value: &J, schema: &J, path: &str) -> Result<()> {
    let kind = schema["type"].s();
    require(
        match kind {
            "string" => value.is_string(),
            "object" => value.is_object(),
            "integer" => value.is_i64(),
            "array" => value.is_array(),
            "boolean" => value.is_boolean(),
            _ => false,
        },
        &format!("{path} must be {kind}"),
    )?;
    if let Some(values) = schema.get("enum") {
        require(
            values.items().contains(value),
            &format!(
                "{path} must be one of {}",
                map_strings(values).collect::<Vec<_>>().join(", ")
            ),
        )?;
    }
    match kind {
        "object" => {
            let props = &schema["properties"];
            for k in map_strings(&schema["required"]) {
                require(value.get(k).is_some(), &format!("{path}.{k} is required"))?;
            }
            for (k, v) in value.entries() {
                require(!reserved(k), "Reserved property name")?;
                if let Some(sub) = props.get(k) {
                    validate(v, sub, &format!("{path}.{k}"))?;
                } else {
                    require(
                        schema["additionalProperties"] != false,
                        &format!("Unknown field {path}.{k}"),
                    )?;
                }
            }
        }
        "array" => {
            let len = value.items().len() as i64;
            require(
                (schema["minItems"].n()..=schema["maxItems"].as_i64().unwrap_or(100000))
                    .contains(&len),
                &format!("{path} has invalid size"),
            )?;
            for (i, item) in value.items().iter().enumerate() {
                validate(item, &schema["items"], &format!("{path}[{i}]"))?;
            }
        }
        "integer" => require(
            (schema["minimum"].n()..=schema["maximum"].as_i64().unwrap_or(9007199254740991))
                .contains(&value.n()),
            &format!("{path} is out of range"),
        )?,
        "string" => require(
            (schema["minLength"].n()..=schema["maxLength"].as_i64().unwrap_or(32_000_000))
                .contains(&(value.s().chars().count() as i64)),
            &format!("{path} has invalid length"),
        )?,
        _ => (),
    }
    Ok(())
}
pub fn check(policy: &J, name: &str, args: &J, nested: bool) -> Result<()> {
    ensure(
        allowed(policy, name) && grants::has(policy, "read"),
        403,
        "连接未获得此操作权限",
    )?;
    let def = entry(name).ok_or_else(denied)?;
    let mut spec = def["tool"]["inputSchema"].clone();
    if nested {
        ensure(
            !read(name) && !matches!(name, "batch" | "upload_attachment"),
            403,
            "批量操作包含未授权的操作",
        )?;
        for k in ["request_id", "if_revision", "dry_run"] {
            spec["properties"].drop_key(k);
        }
        spec["required"].list_mut()?.retain(|v| v != "if_revision");
    }
    validate(args, &spec, "arguments")?;
    if name == "query_database" && (args["query"].yes() || args["where"].yes()) {
        ensure(grants::has(policy, "search"), 403, "此连接未获搜索权限")?;
    }
    if name == "batch" {
        for op in args["operations"].items() {
            let sub = op["tool"].s();
            ensure(
                !read(sub) && !matches!(sub, "batch" | "upload_attachment") && allowed(policy, sub),
                403,
                "批量操作包含未授权的操作",
            )?;
        }
    }
    Ok(())
}
pub fn hidden(doc: &J, p: &J) -> bool {
    let mut page = p;
    let mut n = 0;
    while page.is_object() {
        if page["trash"].yes() || n > 140 {
            return true;
        }
        page = &doc["pages"][page["parent"].s()];
        n += 1;
    }
    false
}
pub fn page<'a>(doc: &'a J, pid: &str, write: bool, trash: bool) -> Result<&'a J> {
    let p = &doc["pages"][pid];
    ensure(
        p.is_object() && (trash || !hidden(doc, p)),
        404,
        "Page not found",
    )?;
    if write {
        ensure(!p["locked"].yes(), 423, "Page is locked")?;
        if p["db"].yes() {
            let d = &doc["dbs"][p["db"].s()];
            ensure(
                d.is_object() && !doc["pages"][d["page"].s()]["locked"].yes(),
                423,
                "Database page is locked",
            )?;
        }
    }
    Ok(p)
}
pub fn table<'a>(doc: &'a J, id: &str, structure: bool) -> Result<&'a J> {
    let d = &doc["dbs"][id];
    let parent = &doc["pages"][d["page"].s()];
    ensure(
        d.is_object() && !d["trash"].yes() && parent.is_object() && !hidden(doc, parent),
        404,
        "Database not found",
    )?;
    ensure(
        !structure || !d["locked"].yes() && !parent["locked"].yes(),
        423,
        "Database is locked",
    )?;
    Ok(d)
}
pub fn col<'a>(d: &'a J, key: &str) -> Result<&'a J> {
    let a = d["columns"].items();
    if let Some(c) = a.iter().find(|c| c["id"] == key) {
        return Ok(c);
    }
    let mut by_name = a.iter().filter(|c| c["name"] == key);
    by_name
        .next()
        .filter(|_| by_name.next().is_none())
        .ok_or_else(|| err(422, &format!("Unknown or ambiguous property {key}")))
}
pub fn meta_page(p: &J) -> J {
    json!({"id":p["id"],"title":p["title"],"icon":p["icon"],"created":p["created"],"updated":p["updated"],"parent_id":p["parent"],"database_id":p["db"],"trashed":p["trash"].yes(),"locked":p["locked"].yes(),"path":format!("#/{}",p["id"].s())})
}
pub fn record_props(d: &J, p: &J) -> J {
    let mut out = json!({});
    for c in d["columns"].items() {
        let typ = c["type"].s();
        let value = match typ {
            "title" | "created" | "updated" => p[typ].clone(),
            "id" => format!(
                "{}{}",
                if c["prefix"].yes() {
                    format!("{}-", c["prefix"].s())
                } else {
                    String::new()
                },
                p.get("num").map_or(String::new(), dump)
            )
            .into(),
            "rollup" | "formula" => continue,
            _ => p["props"]
                .get(c["id"].s())
                .cloned()
                .unwrap_or(if typ == "check" {
                    J::Bool(false)
                } else {
                    J::Null
                }),
        };
        out[c["name"].s()] = value;
    }
    out
}
fn searchable(doc: &J, p: &J) -> String {
    let mut s = p["title"].s().to_string();
    for b in p["blocks"].items() {
        for v in [
            markdown::block_md(doc, b).as_str(),
            b["caption"].s(),
            b["media"]["name"].s(),
        ] {
            if !v.is_empty() {
                if !s.is_empty() {
                    s.push('\n');
                }
                s += v;
            }
        }
    }
    if let Some(d) = doc["dbs"].get(p["db"].s()) {
        s.push('\n');
        s += &dump(&record_props(d, p));
    }
    s
}
fn slice(rows: Vec<J>, args: &J) -> J {
    let start = args["offset"].n() as usize;
    let limit = args["limit"].as_u64().unwrap_or(50) as usize;
    let total = rows.len();
    let end = start.saturating_add(limit);
    json!({"results":rows.into_iter().skip(start).take(limit).collect::<Vec<_>>(),"total":total,"next_offset":(end<total).then_some(end)})
}
pub fn query(doc: &J, name: &str, a: &J) -> Result<J> {
    let query = a["query"].s().trim().to_lowercase();
    let mut rows = Vec::new();
    match name {
        "workspace_info" => {
            let mut pages = 0;
            let mut records = 0;
            for p in doc["pages"].entries().values() {
                if !hidden(doc, p) {
                    if !p["db"].yes() {
                        pages += 1;
                    } else if !p["template"].yes() {
                        records += 1;
                    }
                }
            }
            return Ok(
                json!({"name":if doc["name"]=="墨页"{"无界笔记"}else{doc["name"].s()},"homepage":doc["home"],"page_count":pages,"record_count":records,"database_count":doc["dbs"].entries().values().filter(|d|!d["trash"].yes()).count()}),
            );
        }
        "get_page" => {
            let p = page(doc, a["page_id"].s(), false, false)?;
            let mut out = meta_page(p);
            if let Some(d) = doc["dbs"].get(p["db"].s()) {
                out["properties"] = record_props(d, p);
            }
            let b = p["blocks"].items();
            let offset = a["offset"].n() as usize;
            let end = offset + a["limit"].as_u64().unwrap_or(200) as usize;
            let part = &b[offset.min(b.len())..end.min(b.len())];
            out.merge(json!({"total_blocks":b.len(),"next_offset":(end<b.len()).then_some(end)}));
            if a["format"] != "markdown" {
                out["blocks"] =
                    J::Array(part.iter().map(|v| markdown::block_meta(doc, v)).collect());
            }
            if a["format"] != "blocks" {
                out["markdown"] = part
                    .iter()
                    .map(|v| markdown::block_md(doc, v))
                    .collect::<Vec<_>>()
                    .join("\n")
                    .into();
            }
            return Ok(out);
        }
        "list_pages" | "search_notes" => {
            let with_rows = a["include_rows"]
                .as_bool()
                .unwrap_or(name == "search_notes");
            for p in doc["pages"].entries().values() {
                if p["template"].yes()
                    || p["db"].yes() && !with_rows
                    || if a["trash"].yes() {
                        !p["trash"].yes()
                    } else {
                        hidden(doc, p)
                    }
                {
                    continue;
                }
                if a.get("parent_id").is_some_and(|k| k.s() != p["parent"].s()) {
                    continue;
                }
                let mut item = meta_page(p);
                if !query.is_empty() {
                    let body = searchable(doc, p);
                    let lower = body.to_lowercase();
                    let Some(pos) = lower.find(&query) else {
                        continue;
                    };
                    let at = lower[..pos].chars().count();
                    let start = at.saturating_sub(48);
                    item["excerpt"] = body
                        .chars()
                        .skip(start)
                        .take(at - start + query.chars().count() + 100)
                        .collect::<String>()
                        .into();
                }
                rows.push(item);
            }
            rows.sort_by_key(|r| {
                (
                    !r["title"].s().to_lowercase().contains(&query),
                    std::cmp::Reverse(r["updated"].n()),
                )
            });
        }
        "list_databases" => {
            for d in doc["dbs"].entries().values() {
                let p = &doc["pages"][d["page"].s()];
                if !p.is_object()
                    || d["trash"].yes()
                    || hidden(doc, p)
                    || a.get("page_id").is_some_and(|k| k != &p["id"])
                {
                    continue;
                }
                let views = p["blocks"]
                    .items()
                    .iter()
                    .filter(|b| b["db"] == d["id"] && !b["linked"].yes())
                    .flat_map(|b| b["views"].items())
                    .map(|v| {
                        if a["include_settings"].yes() {
                            v.clone()
                        } else {
                            json!({"id":v["id"],"name":v["name"],"layout":v["layout"]})
                        }
                    })
                    .collect::<Vec<_>>();
                rows.push(json!({"id":d["id"],"title":d["title"],"page_id":p["id"],"columns":d["columns"],"views":views,"locked":d["locked"].yes(),"subitems":d["subitems"].yes(),"rows":map_strings(&d["order"]).filter(|k|!hidden(doc,&doc["pages"][*k])).count()}));
            }
        }
        "query_database" => {
            let d = table(doc, a["database_id"].s(), false)?;
            let mut filters = vec![];
            for (k, v) in a["where"].entries() {
                let c = col(d, k)?;
                require(
                    !matches!(c["type"].s(), "formula" | "rollup"),
                    "Computed columns are evaluated in the browser",
                )?;
                filters.push((c["name"].s(), v));
            }
            for id in map_strings(&d["order"]) {
                let p = &doc["pages"][id];
                if !p.is_object() || p["template"].yes() || hidden(doc, p) {
                    continue;
                }
                let props = record_props(d, p);
                if filters.iter().any(|(k, v)| {
                    let val = &props[*k];
                    if val.is_array() && !v.is_array() {
                        !val.items().contains(v)
                    } else {
                        val != *v
                    }
                }) {
                    continue;
                }
                if !query.is_empty() && !searchable(doc, p).to_lowercase().contains(&query) {
                    continue;
                }
                let mut out = meta_page(p);
                out["properties"] = props;
                rows.push(out);
            }
        }
        _ => return Err(missing()),
    }
    Ok(slice(rows, a))
}
