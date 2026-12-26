//! Existing ACL contracts: explicit users, spaces, inherited access and
//! anonymous links. Preview always uses the real projection.
use crate::{
    admin::membership,
    auth::account,
    common::*,
    projection::{assets, project_db, project_page},
    scope::Scope,
};
fn describe(s: &Scope, pid: &str) -> Result<J> {
    let mut why = vec![];
    let row = s.cat.pages.get(pid).ok_or_else(denied)?;
    if row.owner == s.u.id && s.u.member() {
        why.push(json!(["页面所有者", FULL]));
    }
    if row.inherit && s.role(&row.parent) > 0 {
        why.push(json!(["继承父页面", s.role(&row.parent)]));
    }
    if row.parent.is_empty() {
        if let Some(role) = s.spaces.get(&row.space) {
            why.push(json!(["所属团队空间", role]));
        }
    }
    for r in all(s.db, "SELECT subject,role FROM acl WHERE pid=?", [pid])? {
        let target = r["subject"].s();
        if target == s.u.id {
            why.push(json!(["直接授权", r["role"]]));
        }
        if target == "members" && s.u.member() {
            why.push(json!(["工作区全体成员", r["role"]]));
        }
        if s.spaces.contains_key(target) {
            why.push(json!(["群组或团队授权", r["role"]]));
        }
    }
    if !row.dbid.is_empty() && s.role(pid) > 0 && s.assigned(pid) {
        if let Some(rule) = s.cat.rules.get(&row.dbid) {
            why.push(json!(["记录分配", rule["assigned"]]));
        }
    }
    Ok(J::Array(why))
}
fn preview(s: &Scope, pid: &str, target: &str) -> Result<J> {
    let u = account(s.db, target)?;
    need(
        !u.public()
            && (u.member()
                || found(
                    s.db,
                    "SELECT 1 FROM acl WHERE pid=? AND subject=?",
                    [pid, target],
                )?),
    )?;
    let view = s.for_user(u)?;
    let role = view.role(pid);
    let mut out = json!({"role":role,"name":view.u.name,"why":if role>0{describe(&view,pid)?}else{json!([])},"tables":[],"childCount":0});
    if role == 0 {
        return Ok(out);
    }
    let page = project_page(&view, raw(s.db, "pages", pid)?)?;
    out["childCount"] = page["blocks"]
        .items()
        .iter()
        .filter(|b| b["type"] == "page" && s.role(b["page"].s()) > 0)
        .count()
        .into();
    for b in page["blocks"].items() {
        let did = b["db"].s();
        if b["type"] != "database" || s.db_role(did) != FULL {
            continue;
        }
        let d = project_db(&view, raw(s.db, "dbs", did)?)?;
        let rows = map_strings(&d["order"])
            .filter(|i| s.role(i) > 0 && !view.hidden(i))
            .collect::<Vec<_>>();
        let cols = d["columns"]
            .items()
            .iter()
            .map(|c| json!({"name":c["name"],"edit":view.column(did,c["id"].s())>=CONTENT}))
            .collect::<Vec<_>>();
        let mut samples = vec![];
        for i in rows.iter().take(4) {
            samples.push(raw(s.db, "pages", i)?["title"].clone());
        }
        out["tables"]
            .list_mut()?
            .push(json!({"title":d["title"],"rows":rows.len(),"columns":cols,"samples":samples}));
    }
    Ok(out)
}
fn move_preview(s: &Scope, pid: &str, dest: &str) -> Result<J> {
    let row = &s.cat.pages[pid];
    need(
        row.owner == s.u.id
            && row.parent.is_empty()
            && (dest.is_empty() || s.spaces.get(dest).is_some_and(|v| *v >= EDIT)),
    )?;
    let before = membership(s.db, &row.space)?;
    let after = membership(s.db, dest)?;
    let mut changes = vec![];
    for id in before
        .entries()
        .keys()
        .chain(after.entries().keys())
        .collect::<std::collections::BTreeSet<_>>()
    {
        if id == &s.u.id
            || !found(
                s.db,
                "SELECT 1 FROM users WHERE id=? AND disabled=0 AND kind!='guest'",
                [id],
            )?
        {
            continue;
        }
        let t = s.for_user(account(s.db, id)?)?;
        let old = t.role(pid);
        let role = after[id].n().max(t.grants.get(pid).copied().unwrap_or(0));
        if old != role {
            changes.push(json!({"name":t.u.name,"old":old,"role":role}));
        }
    }
    Ok(json!({"changes":changes,"access":s.cat.epoch}))
}
fn public_preview(s: &Scope, pid: &str, m: &J) -> Result<J> {
    need(s.cat.pages[pid].owner == s.u.id && !s.hidden(pid))?;
    let role = level(&m["role"], EDIT)?;
    need(matches!(role, VIEW | COMMENT | EDIT))?;
    let link = json!({"pid":pid,"role":role,"children":m["children"].yes(),"records":m["records"].yes(),"uploads":role==EDIT&&m["uploads"].yes()});
    let t = s.preview(link.clone())?;
    ensure(
        t.role(pid) > 0,
        409,
        "当前记录的权限限制了匿名访问，请核对数据库权限",
    )?;
    let mut pages = 0;
    let mut rows = 0;
    let mut files = HashSet::new();
    let mut dbs = HashSet::new();
    let mut state = vec![];
    let has_files = all(s.db, "SELECT DISTINCT pid FROM refs", [])?
        .into_iter()
        .map(|r| r["pid"].s().to_owned())
        .collect::<HashSet<_>>();
    for (id, p) in t.cat.pages.iter() {
        if t.role(id) == 0 {
            continue;
        }
        state.push(json!([id, t.cat.page_rev(id)]));
        if id != pid {
            if p.dbid.is_empty() {
                pages += 1;
            } else {
                rows += 1;
            }
        }
        if has_files.contains(id) {
            files.extend(
                assets(&project_page(&t, raw(s.db, "pages", id)?)?)
                    .into_iter()
                    .map(str::to_owned),
            );
        }
    }
    for (id, d) in &t.cat.dbs {
        if t.db_role(id) > 0 {
            dbs.insert(id.as_str());
            state.push(json!([id, d.rev]));
        }
    }
    let source = raw(s.db, "pages", pid)?;
    let missing = source["blocks"]
        .items()
        .iter()
        .filter(|b| b["type"] == "database" && !dbs.contains(b["db"].s()))
        .count();
    let fingerprint = digest(dump(&json!([s.cat.epoch, link, state])));
    Ok(
        json!({"children":pages,"records":rows,"files":files.len(),"databases":dbs.len(),"missing":missing,"total":1+pages+rows,"scopeHash":fingerprint}),
    )
}
fn code(s: &Scope, pid: &str) -> Result<J> {
    s.site.decrypt(&scalar::<Vec<u8>>(
        s.db,
        "SELECT url FROM links WHERE pid=?",
        [pid],
    )?)
}
pub fn links(s: &Scope) -> Result<J> {
    need(!s.u.public())?;
    let mut items = vec![];
    for row in all(s.db,"SELECT l.pid,l.role,l.expires,l.children,l.records,l.uploads,p.data AS body,p.owner AS owner,u.name AS ownerName FROM links l JOIN pages p ON p.id=l.pid LEFT JOIN users u ON u.id=p.owner WHERE p.trash=0 ORDER BY l.created DESC",[])?{
 let id=row["pid"].s();let can=row["owner"]==s.u.id||s.u.admin()&&s.role(id)==FULL;
 if !can&&s.role(id)!=FULL{continue;}
 let p=parse(row["body"].s())?;
 items.push(json!({"page":id,"title":if p["title"].yes(){p["title"].s()}else{"未命名"},"icon":p["icon"].s(),"code":code(s,id)?,
 "role":row["role"],"expires":row["expires"],"live":row["expires"].n()>now(),"children":row["children"].yes(),"records":row["records"].yes(),"uploads":row["uploads"].yes(),"ownerName":row["ownerName"].s(),"canManage":can}));
 }
    items.sort_by_key(|i| std::cmp::Reverse(i["expires"].n()));
    Ok(json!({"links":items}))
}
fn settings(s: &Scope, pid: &str) -> Result<J> {
    let row = &s.cat.pages[pid];
    let db = s.db;
    let mut public = J::Null;
    if row.owner == s.u.id {
        if let Some(v) = one(
            db,
            "SELECT role,uploads,children,records,expires FROM links WHERE pid=?",
            [pid],
        )? {
            public = v;
            public["code"] = code(s, pid)?;
        }
    }
    let mut grants = json!({});
    for g in all(db,"SELECT a.subject,a.role FROM acl a WHERE a.pid=? AND (a.subject='members' OR EXISTS(SELECT 1 FROM users u WHERE u.id=a.subject AND u.disabled=0 AND u.kind!='anonymous') OR EXISTS(SELECT 1 FROM spaces t WHERE t.id=a.subject))",[pid])?{grants[g["subject"].s()]=g["role"].clone();}
    let requests=all(db,"SELECT r.user FROM requests r JOIN users u ON u.id=r.user WHERE r.pid=? AND u.disabled=0 AND u.kind!='anonymous'",[pid])?.into_iter().map(|v|v["user"].s().to_string()).collect::<Vec<_>>();
    let mut people = vec![];
    let mut edits = vec![];
    for p in all(db,"SELECT id,name,kind,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE disabled=0 AND kind!='anonymous'",[])?{
 let id=p["id"].s();let pending=requests.iter().any(|r|r==id);
 if pending&&s.for_user(account(db,id)?)?.role(pid)>0{edits.push(id.to_owned());}
 if grants.get(id).is_some()||pending||id==row.owner||p["kind"]!="guest"{people.push(p);}
 }
    Ok(
        json!({"grants":grants,"hasInvites":found(db,"SELECT 1 FROM invites WHERE pid=? AND expires>?",params![pid,now()])?,
 "access":s.cat.epoch,"aiPrivate":s.cat.ai_private.contains(pid),"owner":row.owner,"public":public,"inherit":row.inherit,"space":if row.space.is_empty(){J::Null}else{J::from(row.space.as_str())},"people":people,"requests":requests,"editRequests":edits}),
    )
}
fn publish(s: &Scope, pid: &str, m: &J) -> Result<()> {
    let u = &s.u;
    let db = s.db;
    ensure(
        s.cat.pages[pid].owner == u.id,
        403,
        "仅页面所有者可以发布公开链接",
    )?;
    let role = level(&m["role"], EDIT)?;
    ensure(matches!(role, 0 | 1 | 2 | 4), 403, "请选择有效的公开权限")?;
    if role > 0 {
        let check = public_preview(s, pid, m)?;
        ensure(
            m.get("scopeHash").is_none_or(|x| x == &check["scopeHash"]),
            409,
            "分享范围或内容已经变化，请重新核对",
        )?;
    }
    let mut old = one(db, "SELECT id,expires FROM links WHERE pid=?", [pid])?;
    let stamp = now();
    let keep = role > 0 && m["keepExpiry"].yes();
    let prev = old.as_ref().map_or(0, |v| v["expires"].n());
    ensure(!keep || prev > stamp, 409, "链接已过期，请重新设置有效期")?;
    if role == 0 || m["rotate"].yes() || prev <= stamp {
        if let Some(o) = old.take() {
            db.execute("DELETE FROM sessions WHERE share=?", [o["id"].s()])?;
        }
        db.execute("DELETE FROM links WHERE pid=?", [pid])?;
    }
    if role > 0 {
        need(!s.hidden(pid))?;
        let days = m
            .get("days")
            .map_or(Some(0), J::as_i64)
            .ok_or_else(denied)?;
        need((0..=3650).contains(&days))?;
        let (id, key) = if let Some(o) = old {
            (o["id"].s().to_owned(), code(s, pid)?)
        } else {
            (uid(), J::String(token(32)))
        };
        let expiry = if keep {
            prev
        } else if days != 0 {
            stamp + days * DAY
        } else {
            253402300799000
        };
        db.execute(
            "INSERT OR REPLACE INTO links VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            params![
                id,
                digest(key.s()),
                u.id,
                pid,
                role,
                m["children"].yes(),
                m["records"].yes(),
                role >= EDIT && m["uploads"].yes(),
                expiry,
                stamp,
                s.site.seal(&key)?
            ],
        )?;
    }
    Ok(())
}
fn set_rules(s: &Scope, pid: &str, m: &J) -> Result<()> {
    let did = m["db"].s();
    need(s.cat.dbs.get(did).is_some_and(|d| d.page == pid))?;
    let cols = s.columns(did)?;
    let r = &m["rules"];
    need(r.is_object() && r.get("columns").is_none_or(J::is_object))?;
    let field = r["person"].s();
    if r["person"].yes() {
        need(
            field == "@creator"
                || ident(field) && cols.get(field).is_some_and(|c| c["type"] == "person"),
        )?;
    }
    let mut clean = json!({"person":if field.is_empty(){J::Null}else{J::from(field)},"onlyAssigned":r["onlyAssigned"].yes(),"assigned":level(r.get("assigned").unwrap_or(&J::from(CONTENT)),EDIT)?,"columns":{}});
    for (k, spec) in r["columns"].entries() {
        need(
            cols.get(k).is_some_and(|c| c["type"] != "title")
                && spec.is_object()
                && spec.get("grants").is_none_or(J::is_object)
                && spec.get("default").is_some(),
        )?;
        let mut grants = json!({});
        for (t, v) in spec["grants"].entries() {
            if ident(t) {
                grants[t] = level(v, EDIT)?.into();
            }
        }
        clean["columns"][k] = json!({"default":level(&spec["default"],EDIT)?,"grants":grants});
    }
    s.db.execute(
        "INSERT OR REPLACE INTO rules VALUES(?,?)",
        params![did, dump(&clean)],
    )?;
    Ok(())
}

pub fn handle(s: &Scope, cmd: &str, m: &J) -> Result<J> {
    let db = s.db;
    let u = &s.u;
    let pid = m["page"].s();
    let target = m["target"].s();
    need(!u.public() && ident(pid))?;
    if cmd == "request" {
        let role = s.role(pid);
        if m["edit"].yes() {
            need((VIEW..EDIT).contains(&role) && !s.hidden(pid))?;
        } else if !s.cat.pages.contains_key(pid) || !u.member() || role > 0 || s.hidden(pid) {
            return Ok(json!({}));
        }
        if db.execute(
            "INSERT OR IGNORE INTO requests VALUES(?,?,?)",
            params![pid, u.id, now()],
        )? != 0
        {
            crate::social::notify(s, pid, &s.cat.pages[pid].owner, "request", None, "", 0)?;
        }
        return Ok(json!({}));
    }
    if cmd == "my-access" {
        need(s.role(pid) > 0 && !s.hidden(pid))?;
        return Ok(
            json!({"role":s.role(pid),"why":describe(s,pid)?,"pending":found(db,"SELECT 1 FROM requests WHERE pid=? AND user=?",[pid,&u.id])?}),
        );
    }
    need(u.member() && s.role(pid) == FULL)?;
    let row = &s.cat.pages[pid];
    match cmd {
        "sharing" => return settings(s, pid),
        "preview" => return preview(s, pid, target),
        "public-preview" => return public_preview(s, pid, m),
        "move-preview" => return move_preview(s, pid, m["space"].s()),
        "dismiss-request" => {
            db.execute("DELETE FROM requests WHERE pid=? AND user=?", [pid, target])?;
        }
        "make-private" => {
            need(row.owner == u.id && row.dbid.is_empty() && row.space.is_empty())?;
            ensure(m["access"] == s.cat.epoch, 409, "权限已变化，请重新核对")?;
            for sql in [
                "DELETE FROM acl WHERE pid=?",
                "DELETE FROM invites WHERE pid=?",
                "DELETE FROM requests WHERE pid=?",
                "DELETE FROM sessions WHERE share IN (SELECT id FROM links WHERE pid=?)",
                "DELETE FROM links WHERE pid=?",
            ] {
                db.execute(sql, [pid])?;
            }
            if !row.parent.is_empty() {
                db.execute("UPDATE pages SET inherit=0 WHERE id=?", [pid])?;
            }
        }
        "grant" => {
            ensure(target != row.owner, 422, "无法移除页面所有者")?;
            let role = level(&m["role"], FULL)?;
            if target != "members" && !s.spaces.contains_key(target) {
                let a = account(db, target)?;
                need(!a.public() && (a.member() || role < FULL))?;
            }
            if role > 0 {
                db.execute(
                    "INSERT OR REPLACE INTO acl VALUES(?,?,?)",
                    params![pid, target, role],
                )?;
            } else {
                db.execute("DELETE FROM acl WHERE pid=? AND subject=?", [pid, target])?;
            }
            db.execute("DELETE FROM requests WHERE pid=? AND user=?", [pid, target])?;
            if role > 0 {
                crate::social::notify(s, pid, target, "shared", None, "", 0)?;
            }
        }
        "ai-policy" => {
            need(row.owner == u.id)?;
            db.execute(
                if m["deny"].yes() {
                    "INSERT OR IGNORE INTO ai_private VALUES(?)"
                } else {
                    "DELETE FROM ai_private WHERE pid=?"
                },
                [pid],
            )?;
        }
        "inherit" => {
            need(row.owner == u.id && !row.parent.is_empty() && row.dbid.is_empty())?;
            db.execute(
                "UPDATE pages SET inherit=? WHERE id=?",
                params![m["on"].yes(), pid],
            )?;
        }
        "move-space" => {
            ensure(
                m.get("access").is_none_or(|x| *x == s.cat.epoch),
                409,
                "权限已变化，请重新核对",
            )?;
            let dest = m["space"].as_str().filter(|v| !v.is_empty());
            need(
                row.owner == u.id
                    && row.parent.is_empty()
                    && dest.is_none_or(|v| s.spaces.get(v).is_some_and(|role| *role >= EDIT)),
            )?;
            if let Some(id) = dest {
                need(found(
                    db,
                    "SELECT 1 FROM spaces WHERE id=? AND kind='space'",
                    [id],
                )?)?;
            }
            db.execute("UPDATE pages SET space=? WHERE id=?", params![dest, pid])?;
        }
        "link" => publish(s, pid, m)?,
        "transfer" => {
            need(row.owner == u.id && target != u.id && account(db, target)?.member())?;
            db.execute("UPDATE pages SET owner=? WHERE id=?", [target, pid])?;
            db.execute(
                "INSERT OR REPLACE INTO acl VALUES(?,?,?)",
                params![pid, u.id, EDIT],
            )?;
            db.execute("DELETE FROM links WHERE pid=?", [pid])?;
        }
        "rules" => set_rules(s, pid, m)?,
        _ => return Err(missing()),
    }
    bump(db)?;
    audit(db, &u.id, cmd, pid)?;
    Ok(json!({}))
}
