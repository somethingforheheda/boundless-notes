//! MCP operations use the same data model as the browser editor. A batch
//! mutates a private document and publishes only after validating every step.
use crate::{
    common::*,
    markdown::{self, block, escape, new_page},
    reach::{Graph, Node},
    rich::text_of,
    tool_api::{self, col, meta_page, page, require, table},
    tool_db,
    tool_scope::View,
};
pub fn add(p: &mut J, blocks: Vec<J>, after: &str) -> Result<()> {
    let items = p["blocks"].list_mut()?;
    let at = if after.is_empty() {
        if items
            .last()
            .is_some_and(|b| b["type"] == "text" && !b["html"].yes() && !b["columns"].yes())
        {
            items.pop();
        }
        items.len()
    } else {
        items
            .iter()
            .position(|b| b["id"] == after)
            .ok_or_else(|| err(404, "Block not found"))?
            + 1
    };
    items.splice(at..at, blocks);
    p["updated"] = now().into();
    Ok(())
}
fn move_to(doc: &mut J, id: &str, parent: &str) -> Result<()> {
    require(
        !doc["pages"][id]["db"].yes(),
        "A record belongs to its database",
    )?;
    if !parent.is_empty() {
        let mut dest = page(doc, parent, true, false)?;
        require(!dest["database"].yes(), "Use create_record for a database")?;
        let mut n = 0;
        while dest.is_object() {
            require(
                dest["id"] != id && n <= 140,
                "A page cannot be its own ancestor",
            )?;
            n += 1;
            dest = &doc["pages"][dest["parent"].s()];
        }
    }
    let old = doc["pages"][id]["parent"].s().to_owned();
    if let Some(p) = doc["pages"].get_mut(&old) {
        ensure(!p["locked"].yes(), 423, "Parent page is locked")?;
        let list = p["blocks"].list_mut()?;
        list.retain(|b| b["type"] != "page" || b["page"] != id);
        if list.is_empty() {
            list.push(block("text", ""));
        }
        p["updated"] = now().into();
    }
    if !parent.is_empty() {
        let mut link = block("page", "");
        link["page"] = id.into();
        add(&mut doc["pages"][parent], vec![link], "")?;
    }
    doc["pages"][id]["parent"] = if parent.is_empty() {
        J::Null
    } else {
        id_value(parent)
    };
    Ok(())
}
fn id_value(id: &str) -> J {
    J::from(id)
}
fn remove_tree(doc: &mut J, pid: &str, idx: usize, stamp: i64) -> Result<J> {
    let entries = doc["pages"][pid]["blocks"].list_mut()?;
    let depth = entries[idx]["depth"].n();
    require(
        !matches!(entries[idx]["type"].s(), "page" | "database"),
        "Cannot remove a page or database block",
    )?;
    let mut end = idx + 1;
    while end < entries.len() && entries[end]["depth"].n() > depth {
        end += 1;
    }
    let run = entries.drain(idx..end).collect::<Vec<_>>();
    if entries.is_empty() {
        entries.push(block("text", ""));
    }
    let remaining = entries
        .iter()
        .filter(|b| b["type"] == "page")
        .map(|b| b["page"].s().to_string())
        .collect::<HashSet<_>>();
    let children = run
        .iter()
        .filter(|b| {
            b["type"] == "page"
                && !b["linked"].yes()
                && doc["pages"][b["page"].s()]["parent"] == pid
        })
        .map(|b| b["page"].s().to_owned())
        .collect::<HashSet<_>>();
    let sources = run
        .iter()
        .filter(|b| {
            b["type"] == "database" && !b["linked"].yes() && doc["dbs"][b["db"].s()]["page"] == pid
        })
        .map(|b| (b["db"].s().to_owned(), b))
        .collect::<HashMap<_, _>>();
    if !children.is_empty() || !sources.is_empty() {
        let mut graph = Graph::new(children.clone(), sources.keys().cloned().collect());
        for (k, p) in doc["pages"].entries() {
            graph.page(k, p);
        }
        for (k, d) in doc["dbs"].entries() {
            graph.table(k, d.clone());
        }
        graph.pin(doc["home"].s());
        for k in map_strings(&doc["favorites"]) {
            graph.pin(k);
        }
        for (k, p) in doc["pages"].entries() {
            graph.scan(k, p);
        }
        let kept = graph.live();
        for id in children {
            if doc["pages"][&id]["trash"].yes() {
                continue;
            }
            if kept.contains(&Node::Page(id.clone())) {
                if !remaining.contains(&id) {
                    page(doc, &id, true, false)?;
                    doc["pages"][id]["parent"] = J::Null;
                }
            } else {
                page(doc, &id, true, false)?;
                doc["pages"][id].merge(json!({"trash":stamp,"removedAt":idx}));
            }
        }
        for (id, b) in sources {
            if kept.contains(&Node::Db(id.clone())) {
                continue;
            }
            let db = table(doc, &id, true)?;
            let rows = map_strings(&db["order"])
                .chain(map_strings(&db["templates"]))
                .filter(|k| doc["pages"][*k].is_object() && !doc["pages"][*k]["trash"].yes())
                .map(str::to_owned)
                .collect::<Vec<_>>();
            doc["dbs"][id]
                .merge(json!({"trash":stamp,"removed":{"index":idx,"block":b,"rows":rows}}));
            for k in rows {
                doc["pages"][k]["trash"] = stamp.into();
            }
        }
    }
    Ok(json!({"removed_block_id":run[0]["id"],"removed_blocks":run.len()}))
}
fn reorder(p: &mut J, ids: &J) -> Result<J> {
    let pos = map_strings(ids)
        .enumerate()
        .map(|(i, k)| (k, i))
        .collect::<HashMap<_, _>>();
    let entries = p["blocks"].list_mut()?;
    require(
        entries.len() == pos.len()
            && ids.items().len() == pos.len()
            && entries.iter().all(|b| pos.contains_key(b["id"].s())),
        "Supply each block ID exactly once",
    )?;
    for pair in entries.windows(2) {
        if pair[1]["depth"].n() > 0
            || pair[1]["columns"].yes() && pair[1]["columns"] == pair[0]["columns"]
        {
            require(
                pos[pair[1]["id"].s()] == pos[pair[0]["id"].s()] + 1,
                "Keep indented and side-by-side groups together in their original order",
            )?;
        }
    }
    entries.sort_by_key(|b| pos[b["id"].s()]);
    Ok(json!({"block_ids":ids}))
}
fn textual(b: &J) -> bool {
    matches!(
        b["type"].s(),
        "text"
            | "h1"
            | "h2"
            | "h3"
            | "todo"
            | "bullet"
            | "number"
            | "toggle"
            | "quote"
            | "callout"
            | "code"
    )
}
fn replace(p: &mut J, a: &J) -> Result<J> {
    static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new("<[^>]*>").unwrap());
    let from = a["old"].s();
    let to = a["new"].s();
    require(!from.is_empty(), "Expected nonempty text")?;
    let mut n = 0;
    let mut changed = vec![];
    let mut budget = 32usize << 20;
    for b in p["blocks"].list_mut()? {
        if !textual(b) || a.get("block_id").is_some_and(|key| key != &b["id"]) {
            continue;
        }
        let source = b["html"].s();
        let mut out = String::new();
        let mut start = 0;
        let prior = n;
        for (end, stop) in TAG
            .find_iter(source)
            .map(|m| (m.start(), m.end()))
            .chain(std::iter::once((source.len(), source.len())))
        {
            let part = &source[start..end];
            let decoded = html_escape::decode_html_entities(part);
            let count = decoded.matches(from).count();
            if count > 0 {
                n += count;
                budget = budget
                    .checked_sub(count.saturating_mul(to.len()))
                    .ok_or_else(|| err(413, "内容过大"))?;
                out += &escape(&decoded.replace(from, to));
            } else {
                out += part;
            }
            out += &source[end..stop];
            start = stop;
        }
        if n > prior {
            changed.push(b["id"].clone());
            b["html"] = out.into();
        }
    }
    ensure(
        n > 0,
        404,
        "Exact text not found inside a single formatting span",
    )?;
    ensure(
        n == 1 || a["all"].yes(),
        409,
        "Multiple matches. Specify block_id or all=true.",
    )?;
    Ok(json!({"replacements":n,"block_ids":changed}))
}
fn update_table(b: &mut J, a: &J) -> Result<J> {
    require(
        b["type"] == "table",
        "The target must be a simple table, not a database",
    )?;
    require(
        a["cells"].yes()
            || a["append_rows"].yes()
            || ["header", "first_column", "merges"]
                .iter()
                .any(|k| a.get(*k).is_some()),
        "No cell changes",
    )?;
    let cells = b["cells"].list_mut()?;
    let width = cells.first().ok_or_else(invalid)?.items().len();
    for item in a["cells"].items() {
        let (x, y) = (item["column"].n() as usize, item["row"].n() as usize);
        require(x < width && y < cells.len(), "Cell is outside the table")?;
        cells[y][x] = escape(item["text"].s()).into();
    }
    ensure(
        width.saturating_mul(cells.len() + a["append_rows"].items().len()) <= 1_000_000,
        413,
        "表格过大",
    )?;
    for line in a["append_rows"].items() {
        require(
            line.items().len() <= width,
            "Row has more values than columns",
        )?;
        let mut row = map_strings(line).map(escape).collect::<Vec<_>>();
        row.resize(width, String::new());
        cells.push(json!(row));
    }
    let rows = cells.len();
    for (src, dst) in [
        ("header", "header"),
        ("first_column", "first"),
        ("merges", "merges"),
    ] {
        if let Some(v) = a.get(src) {
            b[dst] = v.clone();
        }
    }
    let mut covered = HashSet::new();
    for rect in b["merges"].items() {
        let [t, l, d, r] = ["top", "left", "bottom", "right"].map(|k| rect[k].n() as usize);
        require(
            t <= d && d < rows && l <= r && r < width && (t != d || l != r),
            "Invalid merged range",
        )?;
        for y in t..=d {
            for x in l..=r {
                require(covered.insert((y, x)), "Merged ranges overlap")?;
                require(
                    (y, x) == (t, l) || text_of(b["cells"][y][x].s()).is_empty(),
                    "Clear covered cells explicitly, or unmerge first.",
                )?;
            }
        }
    }
    Ok(json!({"rows":rows,"columns":width,"block_id":b["id"]}))
}
fn attach(doc: &mut J, pid: &str, a: &J, view: &View, p: &J) -> Result<J> {
    let key = a["asset_id"].s();
    require(hex64(key), "Invalid asset ID")?;
    ensure(view.asset(p, key)?, 404, "Upload asset first")?;
    let (mime, n, _) = crate::files::entry(view.scope.site, key)?;
    let name = a["filename"]
        .s()
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or_default();
    require(
        !name.is_empty() && name.chars().count() <= 255,
        "Invalid filename",
    )?;
    let media = json!({"asset":key,"name":name,"mime":mime,"size":n});
    if a["property"].yes() {
        let c = col(
            table(doc, doc["pages"][pid]["db"].s(), false)?,
            a["property"].s(),
        )?;
        require(c["type"] == "file", "Property must be Files & media")?;
        let k = c["id"].s().to_owned();
        let prop = &mut doc["pages"][pid]["props"][k];
        if prop.is_null() {
            *prop = json!([]);
        }
        prop.list_mut()?.push(media);
        Ok(json!({}))
    } else {
        require(
            !doc["pages"][pid]["database"].yes(),
            "Attach files to a record, not a database",
        )?;
        let kind = mime
            .split('/')
            .next()
            .filter(|kind| matches!(*kind, "image" | "audio" | "video"))
            .unwrap_or("file");
        let mut b = block(kind, "");
        b.merge(json!({"media":media,"caption":a["caption"].s()}));
        let id = b["id"].clone();
        add(&mut doc["pages"][pid], vec![b], "")?;
        Ok(json!({"block_id":id}))
    }
}
fn resolve(v: &mut J, prior: &[J]) -> Result<()> {
    if v.entries().len() == 1 && v.get("$from").is_some() {
        let key = v["$from"].s();
        let (i, k) = key
            .split_once('.')
            .ok_or_else(|| err(422, "Use $from in the form 0.id or 0.database_id"))?;
        require(
            i.len() <= 3
                && i.bytes().all(|b| b.is_ascii_digit())
                && matches!(k, "id" | "database_id" | "block_id" | "page_id" | "view_id"),
            "Invalid result reference",
        )?;
        *v = prior
            .get(i.parse::<usize>().map_err(|_| invalid())?)
            .and_then(|row| row.get(k))
            .filter(|r| r.yes())
            .ok_or_else(|| err(422, "Unknown result reference"))?
            .clone();
    } else if let Some(o) = v.as_object_mut() {
        for item in o.values_mut() {
            resolve(item, prior)?;
        }
    } else if let Some(a) = v.as_array_mut() {
        for x in a {
            resolve(x, prior)?;
        }
    }
    Ok(())
}
pub fn write(doc: &mut J, name: &str, a: &J, view: &View, p: &J) -> Result<J> {
    let stamp = now();
    if name == "batch" {
        let mut prev = vec![];
        for item in a["operations"].items() {
            let sub = item["tool"].s();
            let mut args = item["arguments"].clone();
            resolve(&mut args, &prev)?;
            tool_api::check(p, sub, &args, true)?;
            prev.push(write(doc, sub, &args, view, p)?);
        }
        return Ok(json!({"results":prev}));
    }
    if name == "create_page" {
        let new = new_page(a["title"].s(), a["icon"].s(), a["markdown"].s())?;
        let id = new["id"].s().to_owned();
        doc["pages"][&id] = new;
        if a["parent_id"].yes() {
            move_to(doc, &id, a["parent_id"].s())?;
        }
        if !doc["home"].yes() {
            doc["home"] = id.as_str().into();
        }
        return Ok(meta_page(&doc["pages"][&id]));
    }
    match name {
        "create_database" => return tool_db::create(doc, a),
        "create_view" | "update_view" => return tool_db::view(doc, a, name == "create_view"),
        "add_property" => return tool_db::property(doc, a),
        "create_record" | "update_record" => {
            return tool_db::record(doc, a, name == "create_record")
        }
        _ => (),
    }
    let id = a["page_id"].s();
    page(doc, id, true, name == "restore_page")?;
    let mut result = json!({});
    match name {
        "update_page" => {
            require(
                ["title", "icon", "parent_id"]
                    .iter()
                    .any(|k| a.get(*k).is_some()),
                "Specify title, icon, or parent_id",
            )?;
            if let Some(title) = a.get("title") {
                let p = &doc["pages"][id];
                if p["database"].yes() {
                    let did = p["blocks"][0]["db"].s().to_owned();
                    table(doc, &did, true)?;
                    doc["dbs"][did]["title"] = title.clone();
                }
                doc["pages"][id]["title"] = title.clone();
            }
            if let Some(icon) = a.get("icon") {
                doc["pages"][id]["icon"] = icon.clone();
            }
            if a.get("parent_id").is_some() {
                move_to(doc, id, a["parent_id"].s())?;
            }
        }
        "trash_page" => doc["pages"][id]["trash"] = stamp.into(),
        "restore_page" => {
            require(
                !doc["dbs"][doc["pages"][id]["db"].s()]["trash"].yes(),
                "Restore the database from Trash in the web app first.",
            )?;
            let mut parent = id.to_string();
            let mut count = 0;
            while let Some(obj) = doc["pages"].get_mut(&parent) {
                require(count < 140, "Invalid parent")?;
                count += 1;
                if obj["trash"].yes() {
                    ensure(!obj["locked"].yes(), 423, "Ancestor is locked")?;
                    obj.drop_key("trash");
                }
                parent = obj["parent"].s().to_string();
            }
        }
        "append_markdown" => {
            require(
                !doc["pages"][id]["database"].yes(),
                "Use create_record for a database",
            )?;
            let items = markdown::blocks(a["markdown"].s())?;
            require(!items.is_empty(), "Markdown is empty")?;
            result["block_ids"] = J::Array(items.iter().map(|b| b["id"].clone()).collect());
            add(&mut doc["pages"][id], items, a["after_block_id"].s())?;
        }
        "reorder_blocks" => result = reorder(&mut doc["pages"][id], &a["block_ids"])?,
        "update_table" | "edit_block" | "remove_block" => {
            let idx = doc["pages"][id]["blocks"]
                .items()
                .iter()
                .position(|b| b["id"] == a["block_id"])
                .ok_or_else(|| err(404, "Block not found"))?;
            let b = &mut doc["pages"][id]["blocks"][idx];
            if name == "remove_block" {
                result = remove_tree(doc, id, idx, stamp)?;
            } else if name == "update_table" {
                result = update_table(b, a)?;
            } else {
                require(
                    textual(b),
                    "Only textual blocks can be edited with edit_block",
                )?;
                require(
                    ["type", "text", "checked"]
                        .iter()
                        .any(|k| a.get(*k).is_some()),
                    "Specify text, type or checked",
                )?;
                if let Some(typ) = a.get("type") {
                    b["type"] = typ.clone();
                }
                if let Some(t) = a.get("text") {
                    b["html"] = escape(t.s()).into();
                }
                if let Some(checked) = a.get("checked") {
                    require(b["type"] == "todo", "Only a task can be checked")?;
                    b["checked"] = checked.clone();
                }
                result["block"] = markdown::block_meta(doc, &doc["pages"][id]["blocks"][idx]);
            }
        }
        "replace_text" => result = replace(&mut doc["pages"][id], a)?,
        "attach_asset" => result = attach(doc, id, a, view, p)?,
        _ => return Err(missing()),
    }
    doc["pages"][id]["updated"] = stamp.into();
    let mut out = meta_page(&doc["pages"][id]);
    out.merge(result);
    Ok(out)
}
