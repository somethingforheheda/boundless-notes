use crate::{
    auth::{account, manage_space},
    common::*,
    scope::Scope,
    site::Registry,
    workspaces,
};
pub fn directory(s: &Scope) -> Result<J> {
    if s.u.public() {
        return Ok(json!([]));
    }
    if !s.u.member() {
        return Ok(json!([s.u.info()]));
    }
    let cols = if s.u.admin() { ",username" } else { "" };
    let mut rows=all(s.db,&format!("SELECT id,name,kind,disabled,json_extract(prefs,'$.portrait') AS portrait{cols} FROM users WHERE kind!='anonymous'"),[])?;
    if !s.u.admin() {
        rows.retain(|r| !r["disabled"].yes() && r["kind"] != "guest");
    }
    Ok(J::Array(rows))
}
pub fn membership(db: &Db, space: &str) -> Result<J> {
    let mut data = json!({});
    for r in all(
        db,
        "SELECT user,role FROM membership WHERE space=?",
        [space],
    )? {
        data[r["user"].s()] = r["role"].clone();
    }
    Ok(data)
}
pub fn groups(s: &Scope) -> Result<J> {
    let u = &s.u;
    let db = s.db;
    let mut items = vec![];
    if !u.member() {
        return Ok(json!([]));
    }
    for mut group in all(db, "SELECT * FROM spaces ORDER BY rowid", [])? {
        let id = group["id"].s();
        let users = membership(db, id)?;
        let can = manage_space(db, u, id)?;
        if !can && !users[&u.id].yes() && group["visibility"] == "private" {
            continue;
        }
        let pending = all(
            db,
            "SELECT user FROM space_requests WHERE space=? ORDER BY created",
            [id],
        )?
        .into_iter()
        .map(|r| r["user"].clone())
        .collect::<Vec<_>>();
        group.merge(json!({"admin":can,"role":users[&u.id].n(),"users":if can{users}else{json!({})},"requested":pending.iter().any(|x|x==&u.id),"requests":if can{pending}else{vec![]}}));
        items.push(group);
    }
    Ok(J::Array(items))
}
pub fn members(s: &Scope) -> Result<J> {
    let u = &s.u;
    let db = s.db;
    let mut sessions = all(
        db,
        "SELECT sid AS id,agent,issued FROM sessions WHERE user=? AND expires>?",
        params![u.id, now()],
    )?;
    for sess in &mut sessions {
        sess["current"] = J::Bool(sess["id"] == u.sid);
    }
    Ok(json!({"people":directory(s)?,"spaces":groups(s)?,
 "invites":all(db,"SELECT hash AS id,kind,role,created,expires FROM invites WHERE (creator=? OR ?) AND expires>?",params![u.id,u.admin(),now()])?,
 "sessions":sessions}))
}
pub fn manage(reg: &Registry, s: &Scope, cmd: &str, m: &J) -> Result<J> {
    let u = &s.u;
    let db = s.db;
    need(!u.public())?;
    let mut target = m["user"].s();
    let id = m["id"].s();
    match cmd {
        "profile" => {
            let name = text(&m["name"], 36, false)?.trim();
            need(!name.contains(['\n', '\r', '@']))?;
            db.execute("UPDATE users SET name=? WHERE id=?", params![name, u.id])?;
            workspaces::sync_account(reg, s.site, db, u, "profile", None)?;
        }
        "disable" | "role" => {
            need(u.admin() && u.id != target)?;
            let user = maybe::<String>(db, "SELECT kind FROM users WHERE id=?", [target])?
                .ok_or_else(denied)?;
            need(!matches!(user.as_str(), "anonymous" | "owner"))?;
            if cmd == "disable" {
                need(user != "admin" || u.kind == "owner")?;
                let off = m["disabled"].yes();
                db.execute(
                    "UPDATE users SET disabled=? WHERE id=?",
                    params![off, target],
                )?;
                for sql in [
                    "DELETE FROM sessions WHERE user=?",
                    "DELETE FROM invites WHERE creator=?",
                    "DELETE FROM links WHERE creator=?",
                ] {
                    db.execute(sql, [target])?;
                }
                if off {
                    db.execute("DELETE FROM acl WHERE subject=?", [target])?;
                    db.execute("DELETE FROM requests WHERE user=?", [target])?;
                }
            } else {
                let kind = m["kind"].s();
                need(u.kind == "owner" && matches!(kind, "admin" | "member" | "guest"))?;
                db.execute("UPDATE users SET kind=? WHERE id=?", params![kind, target])?;
                if kind == "guest" {
                    for sql in [
                        "DELETE FROM membership WHERE user=?",
                        "DELETE FROM links WHERE creator=?",
                        "DELETE FROM invites WHERE creator=?",
                    ] {
                        db.execute(sql, [target])?;
                    }
                }
            }
            if cmd == "disable" || m["kind"] == "guest" {
                for table in ["oauth_codes", "oauth_tokens", "mcp_grants", "apikeys"] {
                    db.execute(&format!("DELETE FROM {table} WHERE user=?"), [target])?;
                }
            }
        }
        "space" => {
            need(u.member())?;
            let kind = opt(m, "kind", "space");
            let mode = opt(m, "visibility", "private");
            let title = text(&m["name"], 70, false)?.trim();
            need(
                matches!(kind, "group" | "space") && matches!(mode, "private" | "open" | "closed"),
            )?;
            let role = level(m.get("role").unwrap_or(&J::from(EDIT)), EDIT)?;
            need(role >= 1)?;
            let key = if !id.is_empty() {
                need(manage_space(db, u, id)?)?;
                db.execute(
                    "UPDATE spaces SET name=?,visibility=?,default_role=? WHERE id=?",
                    params![title, mode, role, id],
                )?;
                id.to_owned()
            } else {
                let key = uid();
                db.execute(
                    "INSERT INTO spaces VALUES(?,?,?,?,?,?)",
                    params![key, title, u.id, mode, kind, role],
                )?;
                db.execute(
                    "INSERT INTO membership VALUES(?,?,?)",
                    params![key, u.id, FULL],
                )?;
                key
            };
            bump(db)?;
            return Ok(json!({"id":key}));
        }
        "request-space" | "dismiss-space" | "transfer-space" | "remove-space" | "membership"
        | "join-space" | "leave" => {
            let sp = one(db, "SELECT * FROM spaces WHERE id=?", [id])?.ok_or_else(denied)?;
            need(u.member())?;
            match cmd {
                "request-space" => {
                    need(sp["visibility"] == "closed" && !s.spaces.contains_key(id))?;
                    db.execute(
                        "INSERT OR IGNORE INTO space_requests VALUES(?,?,?)",
                        params![id, u.id, now()],
                    )?;
                }
                "dismiss-space" => {
                    need(manage_space(db, u, id)? || u.id == target)?;
                    db.execute(
                        "DELETE FROM space_requests WHERE space=? AND user=?",
                        [id, target],
                    )?;
                }
                "transfer-space" => {
                    need(
                        sp["owner"] == u.id
                            && target != u.id
                            && account(db, target)?.member()
                            && found(
                                db,
                                "SELECT 1 FROM membership WHERE space=? AND user=?",
                                [id, target],
                            )?,
                    )?;
                    db.execute("UPDATE spaces SET owner=? WHERE id=?", [target, id])?;
                    db.execute(
                        "UPDATE membership SET role=? WHERE space=? AND user=?",
                        params![FULL, id, target],
                    )?;
                    db.execute(
                        "UPDATE membership SET role=? WHERE space=? AND user=?",
                        params![EDIT, id, u.id],
                    )?;
                }
                "remove-space" => {
                    need(sp["owner"] == u.id)?;
                    for sql in [
                        "UPDATE pages SET space=NULL WHERE space=?",
                        "DELETE FROM invites WHERE team=?",
                        "DELETE FROM acl WHERE subject=?",
                        "DELETE FROM membership WHERE space=?",
                        "DELETE FROM space_requests WHERE space=?",
                        "DELETE FROM spaces WHERE id=?",
                    ] {
                        db.execute(sql, [id])?;
                    }
                }
                _ => {
                    let role = if cmd == "membership" {
                        need(manage_space(db, u, id)? && account(db, target)?.member())?;
                        level(&m["role"], EDIT)?
                    } else {
                        target = &u.id;
                        if cmd == "join-space" {
                            need(sp["visibility"] == "open")?;
                            sp["default_role"].n()
                        } else {
                            0
                        }
                    };
                    ensure(sp["owner"] != target, 422, "不能移除空间创建人")?;
                    db.execute(
                        "DELETE FROM space_requests WHERE space=? AND user=?",
                        [id, target],
                    )?;
                    if role > 0 {
                        db.execute(
                            "INSERT OR REPLACE INTO membership VALUES(?,?,?)",
                            params![id, target, role],
                        )?;
                    } else {
                        db.execute(
                            "DELETE FROM membership WHERE user=? AND space=?",
                            [target, id],
                        )?;
                    }
                }
            }
        }
        "revoke-invite" => {
            db.execute(
                "DELETE FROM invites WHERE hash=? AND (creator=? OR ?)",
                params![id, u.id, u.admin()],
            )?;
        }
        "revoke-session" => {
            db.execute(
                "DELETE FROM sessions WHERE user=? AND sid=?",
                params![u.id, id],
            )?;
        }
        _ => return Err(missing()),
    }
    bump(db)?;
    audit(
        db,
        &u.id,
        if cmd == "join-space" { "join" } else { cmd },
        target,
    )?;
    Ok(json!({}))
}
