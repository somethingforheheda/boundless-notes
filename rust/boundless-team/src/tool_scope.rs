//! Restrict a tool to the intersection of the live user's permissions, AI
//! policy and the selected OAuth resources. A database-only grant uses a
//! private container stub which cannot become a search result or a deep link.
use crate::{
    common::*,
    grants, overlay,
    projection::{assets, can_download, project, project_db, project_page},
    scope::{Scope, Visibility},
};
pub struct View<'a> {
    pub scope: Scope<'a>,
    pub stubs: HashSet<String>,
}
impl<'a> View<'a> {
    pub fn new(s: &Scope<'a>, policy: &J) -> Result<Self> {
        let roots = string_set(&policy["pages"]);
        let tables = map_strings(&policy["dbs"])
            .filter(|d| s.db_role(d) > 0 && s.ai_ok(&s.cat.dbs[*d].page))
            .collect::<HashSet<_>>();
        let mut vis = Visibility::default();
        let mut stubs = HashSet::new();
        for (pid, r) in s.cat.pages.iter() {
            if s.role(pid) == 0 {
                continue;
            }
            if !s.ai_ok(pid)
                && (!r.trash
                    || s.cat.ai_private.contains(pid)
                    || !r.parent.is_empty() && !s.ai_ok(&r.parent))
            {
                continue;
            }
            if policy["all"].yes()
                || roots.contains(pid.as_str())
                || tables.contains(r.dbid.as_str())
            {
                vis.pages.insert(pid.clone());
                continue;
            }
            if policy["children"].yes() {
                let mut parent = r.parent.as_str();
                while let Some(node) = s.cat.pages.get(parent) {
                    if !s.ai_ok(parent) {
                        break;
                    }
                    if roots.contains(parent) || tables.contains(node.dbid.as_str()) {
                        vis.pages.insert(pid.clone());
                        break;
                    }
                    parent = &node.parent;
                }
            }
        }
        for (did, r) in &s.cat.dbs {
            if s.db_role(did) == 0 || !s.ai_ok(&r.page) {
                continue;
            }
            if policy["all"].yes()
                || tables.contains(did.as_str())
                || policy["children"].yes() && vis.pages.contains(&r.page)
            {
                vis.dbs.insert(did.clone());
                if !vis.pages.contains(&r.page) {
                    stubs.insert(r.page.clone());
                }
            }
        }
        for (pid, r) in s.cat.pages.iter() {
            if vis.dbs.contains(&r.dbid) && s.ai_ok(pid) {
                vis.pages.insert(pid.clone());
            }
        }
        let mut scope = s.for_user(s.u.clone())?;
        scope.visible = Some(vis);
        Ok(Self { scope, stubs })
    }
    // A page operation must not materialize every other note. Resolve the
    // ACL first and load only titles of links *after* inline redaction.
    fn single_page(&self, id: &str, titles: bool) -> Result<J> {
        let s = &self.scope;
        ensure(s.role(id) > 0 && !s.hidden(id), 404, "Page not found")?;
        let mut page = project_page(s, raw(s.db, "pages", id)?)?;
        if page["database"].yes() && !page["blocks"].yes() {
            page["locked"] = true.into();
        }
        let mut doc = json!({"schema":1,"pages":{},"dbs":{}});
        if titles {
            if let Some(did) = page["db"].as_str().filter(|did| s.db_role(did) > 0) {
                doc["dbs"][did] = project_db(s, raw(s.db, "dbs", did)?)?;
            }
            let mut links =
                s.db.prepare_cached("SELECT json_extract(data,'$.title') FROM pages WHERE id=?")?;
            let mut tables =
                s.db.prepare_cached("SELECT json_extract(data,'$.title') FROM dbs WHERE id=?")?;
            for block in page["blocks"].items() {
                match block["type"].s() {
                    "page" | "link" => {
                        let pid = block["page"].s();
                        if s.role(pid) > 0 && doc["pages"].get(pid).is_none() {
                            let title: String = links.query_row([pid], |r| r.get(0))?;
                            doc["pages"][pid] = json!({"title":title});
                        }
                    }
                    "database" => {
                        let did = block["db"].s();
                        if s.db_role(did) > 0 && doc["dbs"].get(did).is_none() {
                            let title: String = tables.query_row([did], |r| r.get(0))?;
                            doc["dbs"][did] = json!({"title":title});
                        }
                    }
                    _ => (),
                }
            }
        }
        doc["pages"][id] = page;
        Ok(doc)
    }
    pub fn doc(&self, base: &Scope, name: &str, args: &J) -> Result<J> {
        let s = &self.scope;
        let target = args["page_id"].s();
        if name == "get_page" {
            return self.single_page(target, true);
        }
        if matches!(
            name,
            "edit_block" | "update_table" | "reorder_blocks" | "replace_text" | "append_markdown"
        ) && s.cat.pages.get(target).is_some_and(|p| p.dbid.is_empty())
        {
            return self.single_page(target, false);
        }
        let prefs = prefs(s.db, &s.u.id)?;
        let home = if s.role(prefs["home"].s()) > 0 && !s.hidden(prefs["home"].s()) {
            prefs["home"].clone()
        } else {
            json!(s.cat.pages.keys().find(|k| s.role(k) > 0 && !s.hidden(k)))
        };
        let favorites = map_strings(&prefs["favorites"])
            .filter(|k| s.role(k) > 0)
            .collect::<Vec<_>>();
        let mut doc = json!({"schema":1,"pages":{},"dbs":{},"home":home,"favorites":favorites,"name":meta(s.db,"name")?});
        for id in s.cat.pages.keys() {
            if s.role(id) == 0 {
                continue;
            }
            let mut p = project_page(s, raw(s.db, "pages", id)?)?;
            if p["database"].yes() && !p["blocks"].yes() {
                p["locked"] = true.into();
            }
            doc["pages"][id] = p;
        }
        for id in s.cat.dbs.keys() {
            if s.db_role(id) > 0 {
                doc["dbs"][id] = project_db(s, raw(s.db, "dbs", id)?)?;
            }
        }
        if !crate::tool_api::read(name) || matches!(name, "list_databases" | "query_database") {
            for pid in &self.stubs {
                if name == "list_databases" && args["page_id"] == pid.as_str() {
                    continue;
                }
                let parent = project_page(base, raw(s.db, "pages", pid)?)?;
                let mut stub = crate::markdown::new_page("", "", "")?;
                stub["id"] = pid.as_str().into();
                stub["locked"] = parent["locked"].yes().into();
                stub["blocks"] = J::Array(
                    parent["blocks"]
                        .items()
                        .iter()
                        .filter(|b| {
                            b["type"] == "database"
                                && s.db_role(b["db"].s()) > 0
                                && !b["linked"].yes()
                        })
                        .cloned()
                        .collect(),
                );
                doc["pages"][pid] = stub;
            }
        }
        Ok(doc)
    }
    fn sanitize_view(&self, did: &str, view: &mut J) -> Result<()> {
        let cols = self.scope.columns(did)?;
        let relations = cols
            .iter()
            .filter(|(_, col)| col["type"] == "relation")
            .map(|(id, _)| id.as_str())
            .collect::<HashSet<_>>();
        fn visible(s: &Scope, rel: &HashSet<&str>, v: &mut J) {
            if let Some(a) = v.as_array_mut() {
                a.retain_mut(|f| {
                    if let Some(filters) = f.get_mut("filters") {
                        visible(s, rel, filters);
                    }
                    if rel.contains(f["col"].s()) {
                        let val = &f["value"];
                        let ok = |v: &J| !v.yes() || s.role(v.s()) > 0;
                        if val.is_array() {
                            return val.items().iter().all(ok);
                        }
                        return ok(val);
                    }
                    true
                });
            }
        }
        for k in ["filters", "colors"] {
            if let Some(v) = view.get_mut(k) {
                visible(&self.scope, &relations, v);
            }
        }
        Ok(())
    }
    pub fn sanitize(&self, item: &mut J) -> Result<()> {
        if let Some(rows) = item.get_mut("results").and_then(J::as_array_mut) {
            for r in rows {
                self.sanitize(r)?;
            }
            return Ok(());
        }
        if self.stubs.contains(item["parent_id"].s()) {
            item["parent_id"] = J::Null;
        }
        if self.stubs.contains(item["page_id"].s()) {
            item["page_id"] = J::Null;
            item.drop_key("path");
        }
        let id = item["id"].s().to_string();
        if let Some(views) = item.get_mut("views").and_then(J::as_array_mut) {
            for view in views {
                self.sanitize_view(&id, view)?;
            }
        }
        let did = item["database_id"].s().to_owned();
        if self.scope.db_role(&did) > 0 {
            if let Some(view) = item.get_mut("view") {
                self.sanitize_view(&did, view)?;
            }
        }
        Ok(())
    }
    pub fn asset(&self, policy: &J, id: &str) -> Result<bool> {
        let s = &self.scope;
        if !can_download(s, id)? {
            return Ok(false);
        }
        if found(
            s.db,
            "SELECT 1 FROM mcp_uploads WHERE user=? AND client=? AND asset=? AND created>?",
            params![s.u.id, grants::fingerprint(policy), id, now() - DAY],
        )? {
            return Ok(true);
        }
        for v in all(s.db, "SELECT pid FROM refs WHERE asset=?", [id])? {
            let pid = v["pid"].s();
            if s.role(pid) > 0 && assets(&project_page(s, raw(s.db, "pages", pid)?)?).contains(id) {
                return Ok(true);
            }
        }
        Ok(false)
    }
    fn subtree(&self, base: &Scope, policy: &J, k: &str, removing: bool) -> Result<()> {
        let mut nodes = HashSet::from([k]);
        let mut children = HashMap::<&str, Vec<&str>>::new();
        for (id, p) in base.cat.pages.iter() {
            children.entry(&p.parent).or_default().push(id);
        }
        let mut queue = vec![k];
        while let Some(pid) = queue.pop() {
            if let Some(ids) = children.get(pid) {
                for child in ids {
                    if nodes.insert(child) {
                        queue.push(child);
                    }
                }
            }
        }
        let databases = base
            .cat
            .dbs
            .iter()
            .filter(|(_, d)| nodes.contains(d.page.as_str()))
            .map(|(did, _)| did.as_str());
        let mut databases = databases;
        let covered = if removing {
            nodes.iter().all(|id| self.scope.role(id) > 0)
                && databases.all(|id| self.scope.db_role(id) > 0)
        } else {
            let subtree = policy["all"].yes() || policy["children"].yes();
            let selected = string_set(&policy["pages"]);
            let granted = string_set(&policy["dbs"]);
            databases.all(|id| base.db_role(id) > 0 && (subtree || granted.contains(id)))
                && nodes.iter().all(|pid| {
                    base.role(pid) > 0
                        && !base.cat.ai_private.contains(*pid)
                        && (subtree
                            || selected.contains(*pid)
                            || granted.contains(base.cat.pages[*pid].dbid.as_str()))
                })
        };
        ensure(covered, 403, "所选页面包含未授权的子页面或数据库")
    }
    pub fn protect(&self, base: &Scope, policy: &J, initial: &J, delta: &mut J) -> Result<()> {
        let s = &self.scope;
        let mut created = json!({"pages":{},"dbs":{}});
        for k in delta["pages"].entries().keys() {
            if !base.cat.pages.contains_key(k) {
                created["pages"][k] = true.into();
            }
        }
        for k in delta["dbs"].entries().keys() {
            if !base.cat.dbs.contains_key(k) {
                created["dbs"][k] = true.into();
            }
        }
        for kind in ["pages", "dbs"] {
            if !delta[kind].is_object() {
                continue;
            }
            let mut unchanged = Vec::new();
            for (k, new) in delta[kind].map_mut()? {
                need(!new.is_null())?;
                if created[kind][k].yes() {
                    if kind == "pages" {
                        let did = new["db"].s();
                        let parent = new["parent"].s();
                        if !did.is_empty() {
                            need(s.db_role(did) > 0 || created["dbs"][did].yes())?;
                        } else {
                            ensure(
                                policy["all"].yes()
                                    || s.role(parent) > 0
                                    || created["pages"][parent].yes(),
                                403,
                                "仅可在授权页面下新建内容",
                            )?;
                        }
                    } else {
                        let pid = new["page"].s();
                        need(s.role(pid) > 0 || created["pages"][pid].yes())?;
                    }
                    continue;
                }
                let before = &initial[kind][k.as_str()];
                ensure(before.is_object(), 403, "目标超出此连接范围")?;
                let mut user = project(base, kind, raw(s.db, kind, k)?)?;
                if kind == "pages" && self.stubs.contains(k) {
                    need(
                        changed_keys(before, new)
                            .into_iter()
                            .all(|x| matches!(x, "updated" | "blocks")),
                    )?;
                    need(
                        before["blocks"]
                            .items()
                            .iter()
                            .map(|b| &b["id"])
                            .eq(new["blocks"].items().iter().map(|b| &b["id"])),
                    )?;
                    if before["blocks"] == new["blocks"] {
                        unchanged.push(k.clone());
                        continue;
                    }
                    for b in user["blocks"].list_mut()? {
                        if let Some(entry) =
                            new["blocks"].items().iter().find(|e| e["id"] == b["id"])
                        {
                            *b = entry.clone();
                        }
                    }
                    user["updated"] = new["updated"].clone();
                    *new = user;
                    continue;
                }
                if kind == "pages" {
                    if before["parent"] != new["parent"] {
                        let parent = new["parent"].s();
                        ensure(
                            policy["all"].yes()
                                || s.role(parent) > 0
                                || created["pages"][parent].yes(),
                            403,
                            "不能移出授权范围",
                        )?;
                    }
                    if before["trash"] != new["trash"] {
                        self.subtree(base, policy, k, new["trash"].yes())?;
                    }
                } else if new["trash"] != before["trash"] {
                    ensure(
                        map_strings(&user["order"])
                            .chain(map_strings(&user["templates"]))
                            .all(|p| s.role(p) > 0),
                        403,
                        "数据库包含未授权记录",
                    )?;
                } else if new["columns"] != before["columns"] {
                    for c in new["columns"].list_mut()? {
                        if before["columns"].items().contains(c) {
                            *c = user["columns"]
                                .items()
                                .iter()
                                .find(|col| col["id"] == c["id"])
                                .ok_or_else(denied)?
                                .clone();
                        }
                    }
                }
                *new = overlay::overlay(s, kind, &user, before, new.take(), &created)?;
            }
            for k in unchanged {
                delta[kind].drop_key(&k);
            }
        }
        Ok(())
    }
}
