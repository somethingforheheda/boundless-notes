//! Mutations here run on a private projection. Only store::save can publish
//! the resulting delta, after a second, independent ACL and schema check.
use crate::{
    common::*,
    markdown::{block, id, new_page},
    tool_api::{col, meta_page, page, record_props, require, table},
    tool_write::add,
};
const COLORS: [&str; 9] = [
    "green", "blue", "purple", "yellow", "orange", "pink", "gray", "red", "brown",
];
fn unique(values: &J) -> J {
    let mut seen = HashSet::new();
    J::Array(
        values
            .items()
            .iter()
            .filter(|v| seen.insert(v.s()))
            .cloned()
            .collect(),
    )
}
fn build_col(doc: &mut J, did: &str, def: &J) -> Result<J> {
    let name = def["name"].s().trim();
    let typ = def["type"].s();
    let d = &doc["dbs"][did];
    require(
        !name.is_empty()
            && !reserved(name)
            && !d["columns"].items().iter().any(|c| c["name"] == name),
        "Property name already used or empty",
    )?;
    let width = match typ {
        "text" => 210,
        "url" => 245,
        "date" => 180,
        "check" => 110,
        _ => 150,
    };
    let mut c = json!({"id":id(),"name":name,"type":typ,"width":width,"options":[]});
    match typ {
        "relation" => c["target"] = table(doc, def["target"].s(), false)?["id"].clone(),
        "formula" => {
            let expr = def["formula"].s().trim();
            require(
                !expr.is_empty(),
                "A formula column needs a formula expression",
            )?;
            c["formula"] = expr.into();
        }
        "rollup" => {
            let rel = col(d, def["relation"].s())?;
            require(
                rel["type"] == "relation",
                "The rollup needs a relation property",
            )?;
            let prop = col(table(doc, rel["target"].s(), false)?, def["property"].s())?;
            c.merge(json!({"rel":rel["id"],"prop":prop["id"],"aggregation":opt(def,"aggregation","count")}));
        }
        "select" | "status" | "multi" => {
            let choices = if typ == "status" && !def["options"].yes() {
                json!(["未开始", "进行中", "已完成"])
            } else {
                unique(&def["options"])
            };
            for (i, v) in map_strings(&choices).enumerate() {
                if !v.is_empty() {
                    c["options"].list_mut()?.push(json!({"name":v,"color":if typ=="status"{["gray","blue","green"][i%3]}else{COLORS[i%COLORS.len()]}}));
                }
            }
        }
        _ => (),
    }
    doc["dbs"][did]["columns"].list_mut()?.push(c.clone());
    Ok(c)
}
fn date(s: &str) -> Result<()> {
    static FORM: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9]{2}:[0-9]{2})?$").unwrap()
    });
    require(FORM.is_match(s), "Use YYYY-MM-DD or YYYY-MM-DDTHH:mm")?;
    require(
        !s.starts_with("0000") && boundless_formula::date::parse_date_str(s, 0).is_ok(),
        "Invalid date",
    )
}
fn value(doc: &mut J, did: &str, c: &J, v: &J) -> Result<J> {
    let t = c["type"].s();
    let name = c["name"].s();
    require(
        !matches!(t, "created" | "updated" | "formula" | "rollup" | "id"),
        &format!("Property {name} is read-only"),
    )?;
    if v.is_null() {
        return Ok(J::Null);
    }
    match t {
        "number" => require(
            v.as_f64().is_some_and(|n| n.abs() < 1e308),
            "Expected a finite number",
        )?,
        "check" => require(v.is_boolean(), "Expected true or false")?,
        "date" if v.is_object() => {
            require(
                v.entries().len() == 2 && v.get("start").is_some() && v.get("end").is_some(),
                "Use a date string or {start,end}",
            )?;
            date(v["start"].s())?;
            date(v["end"].s())?;
            require(
                v["start"].s() <= v["end"].s(),
                "End date must not precede start",
            )?;
        }
        "date" => date(v.s())?,
        "select" | "status" | "multi" => {
            let choices = if t == "multi" { v.clone() } else { json!([v]) };
            require(
                choices.is_array() && map_strings(&choices).all(|x| !x.is_empty()),
                "Invalid option(s)",
            )?;
            let d = &mut doc["dbs"][did];
            let locked = d["locked"].yes();
            let field = d["columns"]
                .list_mut()?
                .iter_mut()
                .find(|x| x["id"] == c["id"])
                .ok_or_else(denied)?;
            let options = field["options"].list_mut()?;
            let mut names = options
                .iter()
                .map(|x| x["name"].s().to_owned())
                .collect::<HashSet<_>>();
            for choice in map_strings(&choices) {
                if names.insert(choice.to_owned()) {
                    ensure(!locked, 423, "Cannot add options to a locked database")?;
                    options.push(json!({"name":choice,"color":COLORS[options.len()%9]}));
                }
            }
            if t == "multi" {
                return Ok(unique(&choices));
            }
        }
        "relation" => {
            require(
                v.is_array() && v.items().iter().all(J::is_string),
                "Use an array of page IDs for a relation",
            )?;
            let list = unique(v);
            require(
                !c["single"].yes() || list.items().len() <= 1,
                "Only one related page is allowed",
            )?;
            for id in map_strings(&list) {
                require(
                    page(doc, id, false, false)?["db"] == c["target"],
                    "Related record belongs to the wrong database",
                )?;
            }
            return Ok(list);
        }
        "file" => require(*v == json!([]), "Use attach_asset for files")?,
        _ => {
            require(v.is_string(), &format!("Expected text for {name}"))?;
            if t == "url" && v.yes() {
                let lower = v.s().to_ascii_lowercase();
                require(
                    ["http://", "https://"].into_iter().any(|schema| {
                        lower.strip_prefix(schema).is_some_and(|rest| {
                            !rest
                                .split(['?', '#', '/'])
                                .next()
                                .unwrap_or_default()
                                .is_empty()
                        })
                    }),
                    "Use an HTTP(S) URL",
                )?;
            }
        }
    }
    Ok(v.clone())
}
fn write_props(doc: &mut J, p: &mut J, props: &J) -> Result<()> {
    let did = p["db"].s().to_owned();
    for (k, raw) in props.entries() {
        let c = col(&doc["dbs"][&did], k)?.clone();
        let key = c["id"].s();
        let v = value(doc, &did, &c, raw)?;
        if c["type"] == "title" {
            p["title"] = v.as_str().unwrap_or("").into();
            continue;
        }
        if c["type"] == "relation" && c["mirror"].yes() {
            let mirror = c["mirror"].s();
            let added = string_set(&v);
            for id in map_strings(&p["props"][key])
                .chain(map_strings(&v))
                .collect::<HashSet<_>>()
            {
                if let Some(other) = doc["pages"].get_mut(id) {
                    ensure(!other["locked"].yes(), 423, "Related page is locked")?;
                    let mut list = other["props"][mirror]
                        .items()
                        .iter()
                        .filter(|x| **x != p["id"])
                        .cloned()
                        .collect::<Vec<_>>();
                    if added.contains(id) {
                        list.push(p["id"].clone());
                    }
                    other["props"][mirror] = J::Array(list);
                    other["updated"] = now().into();
                }
            }
        }
        if v.is_null() || v == "" || v == json!([]) {
            p["props"].drop_key(key);
        } else {
            p["props"][key] = v;
        }
    }
    Ok(())
}
fn parent_record(doc: &mut J, p: &mut J, did: &str, parent: &str) -> Result<()> {
    let d = &doc["dbs"][did];
    ensure(!d["locked"].yes(), 423, "Database is locked")?;
    if parent.is_empty() {
        p["parent"] = d["page"].clone();
        return Ok(());
    }
    let candidate = page(doc, parent, true, false)?;
    require(
        candidate["db"] == did && !candidate["template"].yes(),
        "Parent must be a row in the same database",
    )?;
    let mut cur = candidate;
    let mut seen = HashSet::new();
    while cur.is_object() {
        require(
            cur["id"] != p["id"] && seen.insert(cur["id"].s()),
            "Circular record hierarchy",
        )?;
        cur = &doc["pages"][cur["parent"].s()];
    }
    p["parent"] = parent.into();
    doc["dbs"][did]["subitems"] = true.into();
    Ok(())
}
pub fn record(doc: &mut J, a: &J, create: bool) -> Result<J> {
    let did = if create {
        a["database_id"].s()
    } else {
        page(doc, a["page_id"].s(), true, false)?["db"].s()
    }
    .to_owned();
    let d = table(doc, &did, false)?;
    let container = d["page"].s().to_owned();
    let mut p = if create {
        page(doc, &container, true, false)?;
        let mut p = new_page(a["title"].s(), "", a["markdown"].s())?;
        p.merge(json!({"parent":container,"db":did,"num":d["seq"].n()+1}));
        for c in d["columns"].items() {
            if c["type"] == "status" && c["options"].yes() {
                p["props"][c["id"].s()] = c["options"][0]["name"].clone();
            }
        }
        doc["dbs"][&did]["seq"] = p["num"].clone();
        doc["dbs"][&did]["order"].list_mut()?.push(p["id"].clone());
        doc["pages"][&container]["updated"] = now().into();
        p
    } else {
        require(
            a.get("title").is_some()
                || a["properties"].yes()
                || a.get("parent_record_id").is_some(),
            "Specify title, properties or parent_record_id",
        )?;
        let mut p = doc["pages"][a["page_id"].s()].clone();
        if let Some(v) = a.get("title") {
            p["title"] = v.clone();
        }
        p
    };
    if let Some(v) = a.get("parent_record_id") {
        parent_record(doc, &mut p, &did, v.s())?;
    }
    write_props(doc, &mut p, &a["properties"])?;
    if !create {
        p["updated"] = now().into();
    }
    let key = p["id"].s().to_owned();
    let mut result = meta_page(&p);
    result["properties"] = record_props(&doc["dbs"][&did], &p);
    doc["pages"][&key] = p;
    Ok(result)
}
fn empty_view() -> J {
    json!({"id":id(),"name":"表格","layout":"table","filters":[],"sorts":[],"hidden":[],"widths":{},"wrap":{},"calc":{}})
}
pub fn create(doc: &mut J, a: &J) -> Result<J> {
    let pid = if a["page_id"].yes() {
        let p = page(doc, a["page_id"].s(), true, false)?;
        require(!p["database"].yes(), "Select a note for an inline database")?;
        a["page_id"].s().to_string()
    } else {
        let mut p = new_page(a["title"].s(), "", "")?;
        p["database"] = true.into();
        p["full"] = true.into();
        let k = p["id"].s().to_owned();
        doc["pages"][&k] = p;
        if !doc["home"].yes() {
            doc["home"] = k.clone().into();
        }
        k
    };
    let did = id();
    let title = if a["title_column"].yes() {
        a["title_column"].s()
    } else {
        "名称"
    };
    doc["dbs"][&did] = json!({"id":did,"page":pid,"title":a["title"],"order":[],"seq":0,"templates":[],"columns":[{"id":"title","type":"title","name":title,"width":280,"options":[]}]});
    for def in a["columns"].items() {
        build_col(doc, &did, def)?;
    }
    let v = empty_view();
    let mut b = block("database", "");
    b.merge(json!({"db":did,"views":[v]}));
    let out = json!({"database_id":did,"page_id":pid,"block_id":b["id"],"view_id":v["id"],"columns":doc["dbs"][&did]["columns"]});
    add(&mut doc["pages"][pid], vec![b], "")?;
    Ok(out)
}
pub fn property(doc: &mut J, a: &J) -> Result<J> {
    let did = a["database_id"].s();
    let pid = table(doc, did, true)?["page"].s().to_string();
    let c = build_col(doc, did, &a["column"])?;
    doc["pages"][pid]["updated"] = now().into();
    Ok(json!({"database_id":did,"column":c}))
}
fn filters(doc: &J, d: &J, rules: &J) -> Result<J> {
    let mut list = vec![];
    for rule in rules.items() {
        let c = col(d, rule["property"].s())?;
        let kind = c["type"].s();
        let op = rule["op"].s();
        let mut value = rule["value"].s();
        let none = matches!(
            op,
            "checked"
                | "unchecked"
                | "empty"
                | "notEmpty"
                | "thisWeek"
                | "thisMonth"
                | "lastMonth"
                | "last7"
                | "next7"
        );
        require(none || !value.is_empty(), "Expected a filter value")?;
        if matches!(op, "checked" | "unchecked") {
            require(kind == "check", "Select a checkbox for checked/unchecked")?;
        }
        if matches!(
            op,
            "thisWeek" | "thisMonth" | "lastMonth" | "last7" | "next7"
        ) {
            require(
                matches!(kind, "date" | "created" | "updated"),
                "Select a date property for relative dates",
            )?;
        }
        if none {
            value = "";
        } else {
            match kind {
                "number" => require(
                    value.trim().parse::<f64>().is_ok_and(|f| f.is_finite()),
                    "Expected a finite filter value",
                )?,
                "relation" => require(
                    page(doc, value, false, false)?["db"] == c["target"],
                    "Expected a related page ID",
                )?,
                "date" | "created" | "updated"
                    if !matches!(value, "today" | "tomorrow" | "yesterday") =>
                {
                    date(value)?;
                    value = &value[..10];
                }
                _ => (),
            }
        }
        list.push(json!({"col":c["id"],"op":op,"value":value}));
    }
    Ok(J::Array(list))
}
pub fn view(doc: &mut J, a: &J, create: bool) -> Result<J> {
    let did = a["database_id"].s();
    let d = table(doc, did, true)?;
    let pid = d["page"].s().to_owned();
    let (index, b) = doc["pages"][&pid]["blocks"]
        .items()
        .iter()
        .enumerate()
        .find(|(_, b)| b["db"] == did && !b["linked"].yes())
        .ok_or_else(|| err(404, "Source database view not found"))?;
    let views = b["views"].items();
    let mut v = if create {
        empty_view()
    } else {
        require(
            a.entries().keys().any(|k| {
                !matches!(
                    k.as_str(),
                    "view_id" | "database_id" | "if_revision" | "dry_run" | "request_id"
                )
            }),
            "No view changes supplied",
        )?;
        views
            .iter()
            .find(|v| v["id"] == a["view_id"])
            .cloned()
            .ok_or_else(|| err(404, "Source view not found"))?
    };
    if let Some(n) = a.get("name") {
        let name = n.s().trim();
        require(
            !name.is_empty()
                && !views
                    .iter()
                    .any(|x| x["id"] != v["id"] && x["name"] == name),
            "View name is empty or in use",
        )?;
        v["name"] = name.into();
    }
    for k in ["layout", "peek", "logic", "chart", "subitems"] {
        if let Some(value) = a.get(k) {
            v[k] = value.clone();
        }
    }
    if let Some(wrap) = a.get("wrap_all") {
        v["wrapAll"] = wrap.clone();
        v["wrap"] = json!({});
    }
    if let Some(k) = a.get("group_by") {
        if k.yes() {
            let c = col(d, k.s())?;
            require(c["type"] != "file", "Cannot group by files")?;
            v["group"] = c["id"].clone();
        } else {
            v.drop_key("group");
        }
    } else if matches!(v["layout"].s(), "board" | "chart") && !v["group"].yes() {
        let cols = d["columns"].items();
        if let Some(c) = cols
            .iter()
            .find(|c| {
                matches!(
                    c["type"].s(),
                    "status" | "select" | "multi" | "check" | "person"
                )
            })
            .or_else(|| {
                if v["layout"] == "chart" {
                    cols.first()
                } else {
                    None
                }
            })
        {
            v["group"] = c["id"].clone();
        }
    }
    if let Some(k) = a.get("date_column") {
        let date = col(d, k.s())?;
        require(date["type"] == "date", "Expected a date property")?;
        v["date"] = date["id"].clone();
    }
    if matches!(v["layout"].s(), "calendar" | "timeline") && !v["date"].yes() {
        v["date"] = d["columns"]
            .items()
            .iter()
            .find(|c| c["type"] == "date")
            .ok_or_else(|| err(422, "Calendar and timeline need a date property"))?["id"]
            .clone();
    }
    if let Some(key) = a.get("chart_value") {
        if key.yes() {
            let c = col(d, key.s())?;
            require(
                matches!(c["type"].s(), "number" | "rollup" | "formula"),
                "Expected a numeric property",
            )?;
            v["chartValue"] = c["id"].clone();
        } else {
            v.drop_key("chartValue");
        }
    }
    if let Some(keys) = a.get("hidden") {
        let mut hidden = vec![];
        for k in map_strings(keys) {
            let c = col(d, k)?;
            require(c["id"] != "title", "Cannot hide the title column")?;
            hidden.push(c["id"].clone());
        }
        v["hidden"] = unique(&J::Array(hidden));
    }
    if let Some(rules) = a.get("sorts") {
        let mut sorts = vec![];
        for rule in rules.items() {
            sorts.push(json!({"col":col(d,rule["property"].s())?["id"],"desc":rule["desc"].yes()}));
        }
        v["sorts"] = J::Array(sorts);
    }
    if let Some(rules) = a.get("filters") {
        v["filters"] = filters(doc, d, rules)?;
    }
    let out = json!({"database_id":did,"page_id":pid,"block_id":b["id"],"view_id":v["id"],"path":format!("#/{pid}?block={}&view={}",b["id"].s(),v["id"].s()),"view":v});
    if a.get("subitems").is_some() {
        doc["dbs"][did]["subitems"] = true.into();
    }
    let p = &mut doc["pages"][&pid];
    p["updated"] = now().into();
    let views = p["blocks"][index]["views"].list_mut()?;
    if create {
        views.push(v);
    } else {
        let original = views
            .iter_mut()
            .find(|x| x["id"] == v["id"])
            .ok_or_else(missing)?;
        *original = v;
    }
    Ok(out)
}
