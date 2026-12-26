//! One data projection for sync, the editor, history, downloads and tools.
use crate::{common::*, refs, scope::Scope, site::Registry};
pub fn assets(v: &J) -> HashSet<&str> {
    fn walk<'a>(v: &'a J, set: &mut HashSet<&'a str>) {
        match v {
            J::Object(o) => {
                if let Some(asset) = v["asset"].as_str() {
                    set.insert(asset);
                }
                for c in o.values() {
                    walk(c, set)
                }
            }
            J::Array(a) => {
                for c in a {
                    walk(c, set)
                }
            }
            _ => (),
        }
    }
    let mut ids = HashSet::new();
    walk(v, &mut ids);
    ids
}
fn safe_filters(v: &mut J, blocked: &HashSet<&str>) {
    if let Some(items) = v.as_array_mut() {
        items.retain(|c| !blocked.contains(c["col"].s()));
        for item in items {
            if let Some(n) = item.get_mut("filters") {
                safe_filters(n, blocked);
            }
        }
    }
}
pub fn safe_view(v: &mut J, blocked: &HashSet<&str>) {
    for k in ["filters", "sorts", "colors"] {
        if let Some(a) = v.get_mut(k) {
            safe_filters(a, blocked)
        }
    }
    for k in ["widths", "wrap", "calc"] {
        if let Some(map) = v.get_mut(k).and_then(J::as_object_mut) {
            map.retain(|i, _| !blocked.contains(i.as_str()));
        }
    }
    for k in ["hidden", "columnOrder"] {
        if let Some(a) = v.get_mut(k).and_then(J::as_array_mut) {
            a.retain(|i| !blocked.contains(i.s()));
        }
    }
    for k in [
        "group",
        "subGroup",
        "date",
        "freeze",
        "preview",
        "chartValue",
    ] {
        if blocked.contains(v[k].s()) {
            v.drop_key(k);
            if k == "chartValue" {
                v.drop_key("chartAgg");
            }
        }
    }
}
pub fn project_db(s: &Scope, mut d: J) -> Result<J> {
    let did = d["id"].s().to_string();
    let role = s.db_role(&did);
    need(role > 0)?;
    if role < FULL {
        d.drop_key("removed");
    }
    d["columns"]
        .list_mut()?
        .retain(|c| s.column(&did, c["id"].s()) > 0);
    for k in ["order", "templates"] {
        d[k].list_mut()?.retain(|x| s.role(x.s()) > 0);
    }
    if d["default"].yes() && s.role(d["default"].s()) == 0 {
        d.drop_key("default");
    }
    for c in d["columns"].list_mut()? {
        if c["target"].yes() && s.db_role(c["target"].s()) == 0 {
            c.drop_key("target");
            c.drop_key("mirror");
        }
        if s.u.public() && c["type"] == "person" {
            c["options"] = json!([]);
        }
    }
    Ok(d)
}
pub fn project_page(s: &Scope, mut p: J) -> Result<J> {
    let role = s.role(p["id"].s());
    need(role > 0)?;
    if s.role(p["parent"].s()) == 0 {
        p["parent"] = J::Null;
    }
    if !s.can_write(p["id"].s()) {
        p["locked"] = true.into();
    }
    if role < FULL || s.u.public() {
        p.drop_key("comments");
    }
    if p["db"].yes() {
        let did = p["db"].s().to_owned();
        if s.db_role(&did) == 0 {
            p["props"] = json!({});
            p.drop_key("db");
            p.drop_key("num");
        } else {
            let cols = s.columns(&did)?;
            p["props"].map_mut()?.retain(|k, v| {
                let Some(c) = cols.get(k) else {
                    return false;
                };
                if s.column(&did, k) == 0 || c["type"] == "person" && s.u.public() {
                    return false;
                }
                if c["type"] == "relation" {
                    if let Some(arr) = v.as_array_mut() {
                        arr.retain(|i| s.role(i.s()) > 0);
                    } else {
                        return false;
                    }
                }
                true
            });
        }
    }
    let blocks = p["blocks"].list_mut()?;
    blocks.retain(|b| match b["type"].s() {
        "database" => s.db_role(b["db"].s()) > 0,
        "page" | "link" => s.role(b["page"].s()) > 0,
        _ => true,
    });
    for b in blocks {
        refs::project(b, &|p| s.role(p) > 0, s.u.public())?;
        if b["type"] == "database" && s.cat.rules.contains_key(b["db"].s()) {
            let did = b["db"].s();
            let cols = s.columns(did)?;
            let blocked = cols
                .keys()
                .filter(|k| s.column(did, k) == 0)
                .map(String::as_str)
                .collect::<HashSet<_>>();
            if !blocked.is_empty() {
                for v in b["views"].list_mut()? {
                    safe_view(v, &blocked);
                }
            }
        }
    }
    Ok(p)
}
pub fn project(s: &Scope, kind: &str, v: J) -> Result<J> {
    if kind == "pages" {
        project_page(s, v)
    } else {
        project_db(s, v)
    }
}
pub fn can_download(s: &Scope, asset: &str) -> Result<bool> {
    if !hex64(asset) {
        return Ok(false);
    }
    let mut q = s.db.prepare_cached("SELECT pid FROM refs WHERE asset=?")?;
    for pid in q.query_map([asset], |r| r.get::<_, String>(0))? {
        let pid = pid?;
        if s.role(&pid) > 0 && assets(&project_page(s, raw(s.db, "pages", &pid)?)?).contains(asset)
        {
            return Ok(true);
        }
    }
    if !s.u.public() {
        let mut q =
            s.db.prepare_cached("SELECT DISTINCT pid FROM version_refs WHERE asset=?")?;
        for pid in q.query_map([asset], |r| r.get::<_, String>(0))? {
            let pid = pid?;
            if s.role(&pid) == FULL && s.cat.pages[&pid].owner == s.u.id {
                return Ok(true);
            }
        }
    }
    found(
        s.db,
        "SELECT 1 FROM media WHERE user=? AND asset=? AND stamp>?",
        params![s.u.id, asset, now() - DAY],
    )
}
pub fn visible_layout(s: &Scope, mut layout: J) -> Result<J> {
    if !layout.yes() {
        return Ok(J::Null);
    }
    for tab in layout["tabs"].list_mut()? {
        for group in ["shortcuts", "sections"] {
            tab[group].list_mut()?.retain(|k| {
                if k.s().starts_with("page:") || k.s().starts_with("view:") {
                    let pid = k.s().split(':').nth(1).unwrap_or("");
                    s.role(pid) > 0 && !s.hidden(pid)
                } else {
                    true
                }
            });
        }
        let keys = tab["sections"].clone();
        tab["options"]
            .map_mut()?
            .retain(|k, _| keys.items().iter().any(|v| v == k.as_str()));
    }
    Ok(layout)
}
pub fn details(s: &Scope, reg: &Registry) -> Result<J> {
    let mut data = json!({
    "user":s.u.info(),"people":crate::admin::directory(s)?,"spaces":crate::admin::groups(s)?,
    "inbox":crate::social::inbox(s)?,"upcoming":crate::social::upcoming(s)?,
    "upload":s.can_upload(),"public":s.u.public(),"canCreate":s.u.member(),
    "share":if s.u.public(){json!({"records":s.link["records"].yes(),"children":s.link["children"].yes()})}else{J::Null},
    "workspace":crate::workspaces::info(s.db,&s.site.id)?
    });
    if !s.u.public() {
        data["notifyPrefs"] = crate::social::notify_prefs(&prefs(s.db, &s.u.id)?);
        data["workspaces"] = crate::workspaces::list(reg, s)?;
    }
    Ok(data)
}
pub fn snapshot(s: &Scope, reg: &Registry, m: &J, mut extra: J) -> Result<Response> {
    let rev = s.cat.rev;
    let since = m["since"].n();
    let full = since <= 0 || m["access"] != s.cat.epoch || since > rev;
    let since = if full { 0 } else { since };
    let settings = prefs(s.db, &s.u.id)?;
    let home = if s.role(settings["home"].s()) > 0 && !s.hidden(settings["home"].s()) {
        settings["home"].clone()
    } else {
        s.cat
            .pages
            .keys()
            .find(|k| s.role(k) > 0 && !s.hidden(k))
            .map_or(J::Null, |p| J::String(p.clone()))
    };
    let favorites = settings["favorites"]
        .items()
        .iter()
        .filter(|p| s.role(p.s()) > 0)
        .collect::<Vec<_>>();
    let name = if s.u.member() {
        meta(s.db, "name")?
    } else {
        "无界笔记".into()
    };
    // Serialize each visible record while the read transaction is pinned. Never
    // materialize a second full document when a workspace has many rows.
    let mut doc = b"{\"doc\":".to_vec();
    serde_json::to_writer(
        &mut doc,
        &json!({"schema":1,"name":name,"home":home,"favorites":favorites}),
    )?;
    doc.pop();
    let mut versions = json!({"pages":{},"dbs":{}});
    let mut metadata = json!({"aiBlocked":{},"records":{},"roles":{},"areas":{},"owners":{},"dbRoles":{},"rules":{},"schemaLocked":{},"readOnly":{}});
    if full {
        extra.merge(details(s, reg)?);
        if !s.u.public() {
            extra.merge(json!({"sidebar":visible_layout(s,settings["sidebar"].clone())?,"outgoing":{},"published":{}}));
        }
    }
    let mut any = false;
    for (kind, sql) in [
        ("pages", "SELECT data FROM pages WHERE id=?"),
        ("dbs", "SELECT data FROM dbs WHERE id=?"),
    ] {
        doc.extend_from_slice(format!(",\"{kind}\":{{").as_bytes());
        let mut first = true;
        let mut st = s.db.prepare_cached(sql)?;
        let page = kind == "pages";
        let iter: Box<dyn Iterator<Item = (&String, i64)> + '_> = if page {
            Box::new(s.cat.pages.keys().zip(s.cat.page_revs.iter().copied()))
        } else {
            Box::new(s.cat.dbs.iter().map(|(k, r)| (k, r.rev)))
        };
        for (key, last) in iter {
            if last <= since {
                continue;
            }
            let role = if page { s.role(key) } else { s.db_role(key) };
            if role == 0 {
                continue;
            }
            let body = st.query_row([key], |row| row.get::<_, String>(0))?;
            let item = project(s, kind, parse(&body)?)?;
            if !first {
                doc.push(b',');
            }
            first = false;
            any = true;
            serde_json::to_writer(&mut doc, key)?;
            doc.push(b':');
            serde_json::to_writer(&mut doc, &item)?;
            versions[kind][key] = J::from(last);
            if page {
                let row = &s.cat.pages[key];
                if full && !s.u.public() {
                    if s.outgoing.contains(key) {
                        extra["outgoing"][key] = true.into();
                    }
                    if let Some(t) = s.published.get(key) {
                        extra["published"][key] = J::from(*t);
                    }
                }
                if !s.u.public() && !s.cat.ai_private.is_empty() && !s.ai_ok(key) {
                    metadata["aiBlocked"][key] = true.into();
                }
                if !row.dbid.is_empty() {
                    metadata["records"][key] = true.into();
                }
                metadata["roles"][key] = J::from(role);
                metadata["areas"][key] = J::from(s.area(key));
                metadata["owners"][key] = J::from(row.owner == s.u.id);
            } else {
                metadata["dbRoles"][key] = J::from(role);
                if let Some(r) = s.cat.rules.get(key).filter(|_| role == FULL) {
                    metadata["rules"][key] = r.clone();
                }
                if s.u.public() || role < EDIT || role < FULL && s.cat.rules.contains_key(key) {
                    metadata["schemaLocked"][key] = true.into();
                }
                metadata["readOnly"][key] = J::Array(
                    item["columns"]
                        .items()
                        .iter()
                        .filter(|c| {
                            s.column(key, c["id"].s()) < CONTENT
                                || c["type"] == "person" && s.u.public()
                        })
                        .map(|c| c["id"].clone())
                        .collect(),
                );
            }
        }
        doc.push(b'}');
    }
    doc.push(b'}');
    if full || any {
        extra.merge(metadata);
    }
    extra.merge(json!({"rev":rev,"access":s.cat.epoch,"full":full}));
    extra["versions"] = versions;
    // Write the metadata after the large document to avoid copying the
    // full workspace at peak memory usage.
    doc.push(b',');
    let tail = serde_json::to_vec(&extra)?;
    doc.extend_from_slice(&tail[1..]);
    Ok(([(header::CONTENT_TYPE, "application/json")], doc).into_response())
}
