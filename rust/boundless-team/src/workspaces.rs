//! Registry metadata lives in the primary database. Each workspace has its
//! own sessions, page ACLs, attachments and encrypted credentials.
use crate::{
    auth::{actor_by_id, Actor, Credentials},
    common::*,
    scope::Scope,
    site::*,
};
pub fn info(db: &Db, id: &str) -> Result<J> {
    let count: i64 = scalar(
        db,
        "SELECT count(*) FROM users WHERE disabled=0 AND kind!='anonymous'",
        [],
    )?;
    let name = meta(db, "name")?;
    Ok(
        json!({"id":id,"name":if name.is_empty(){"无界笔记"}else{&name},"icon":meta(db,"icon")?,"isPrimary":id.is_empty(),"members":count,"url":if id.is_empty(){"/".to_string()}else{format!("/w/{id}/")}}),
    )
}
fn ids(reg: &Registry) -> Result<Vec<String>> {
    let p = reg.primary.db()?;
    let mut st = p.prepare_cached("SELECT id FROM workspaces ORDER BY created")?;
    let mut ids = vec![String::new()];
    for k in st.query_map([], |r| r.get(0))? {
        ids.push(k?);
    }
    Ok(ids)
}
pub fn list(reg: &Registry, s: &Scope) -> Result<J> {
    let mut items = vec![];
    for w in ids(reg)? {
        let db;
        let c = if w == s.site.id {
            s.db
        } else {
            let site = match reg.resolve(&w) {
                Err(Problem(404, _)) => continue,
                other => other?,
            };
            db = site.db()?;
            &db
        };
        if let Some(actor) = actor_by_id(c, &s.u.id)? {
            let mut item = info(c, &w)?;
            item["kind"] = actor["kind"].clone();
            item["current"] = J::from(w == s.site.id);
            items.push(item);
        }
    }
    Ok(J::Array(items))
}
fn photo(db: &Db, id: &str) -> Result<Option<(String, Vec<u8>)>> {
    Ok(db
        .query_row(
            "SELECT version,png FROM portrait_images WHERE user=?",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?)
}
fn copy_photo(from: &Db, to: &Db, id: &str, other: &str) -> Result<()> {
    if let Some((version, png)) = photo(from, id)? {
        to.execute(
            "INSERT OR REPLACE INTO portrait_images VALUES(?,?,?)",
            params![other, version, png],
        )?;
    } else {
        to.execute("DELETE FROM portrait_images WHERE user=?", [other])?;
    }
    Ok(())
}
pub fn sync_account(
    reg: &Registry,
    site: &Site,
    db: &Db,
    u: &Actor,
    kind: &str,
    creds: Option<&Credentials>,
) -> Result<()> {
    need(!u.public())?;
    let source = prefs(db, &u.id)?;
    let name = scalar::<String>(db, "SELECT name FROM users WHERE id=?", [&u.id])?;
    for wid in ids(reg)? {
        if wid == site.id {
            continue;
        }
        let mut other = reg.resolve(&wid)?.db()?;
        tx(&mut other, true, |d| {
            let Some(row) = actor_by_id(d, &u.id)? else {
                return Ok(());
            };
            let id = row["id"].s();
            match kind {
                "profile" => {
                    d.execute("UPDATE users SET name=? WHERE id=?", params![name, id])?;
                    bump(d)?;
                }
                "password" => {
                    let c = creds.ok_or_else(invalid)?;
                    d.execute(
                        "UPDATE users SET salt=?,verifier=?,scheme=? WHERE id=?",
                        params![c.0, c.1, c.2, id],
                    )?;
                    d.execute("DELETE FROM sessions WHERE user=?", [id])?;
                }
                "portrait-save" | "notify-prefs" => {
                    let mut target = prefs(d, id)?;
                    if kind == "portrait-save" {
                        if source["portrait"].yes() {
                            target["portrait"] = source["portrait"].clone();
                        } else {
                            target.drop_key("portrait");
                        }
                        copy_photo(db, d, &u.id, id)?;
                    } else {
                        target["notify"] = source["notify"].clone();
                    }
                    set_prefs(d, id, &target)?;
                }
                _ => return Err(invalid()),
            }
            Ok(())
        })?;
    }
    Ok(())
}
fn in_primary<T>(reg: &Registry, s: &Scope, f: impl FnOnce(&Db) -> Result<T>) -> Result<T> {
    if s.site.id.is_empty() {
        f(s.db)
    } else {
        tx(&mut *reg.primary.db()?, true, f)
    }
}
pub fn sync_name(reg: &Registry, s: &Scope, name: &str) -> Result<()> {
    if !s.site.id.is_empty() {
        in_primary(reg, s, |db| {
            db.execute(
                "UPDATE workspaces SET name=? WHERE id=?",
                params![name, s.site.id],
            )?;
            bump(db)
        })?;
    }
    Ok(())
}
pub fn create(reg: &Registry, s: &Scope, m: &J) -> Result<J> {
    ensure(s.u.member(), 403, "仅工作区成员可以新建工作空间")?;
    let name = text(&m["name"], 65, false)?.trim();
    ensure(!name.contains(['\r', '\n']), 422, "工作空间名称格式无效")?;
    let icon = if m["icon"].yes() {
        text(&m["icon"], 16, true)?.trim()
    } else {
        ""
    };
    ensure(
        ids(reg)?.len() <= 20,
        422,
        "已达到工作空间数量上限（20 个）",
    )?;
    let wid = hex::encode(rand::random::<[u8; 6]>());
    let base = reg.primary.root.join("workspaces");
    mkdir(&base)?;
    let path = base.join(&wid);
    need(!path.exists() && !path.is_symlink())?;
    let u = &s.u;
    let (user,salt,ver,scheme):(String,Vec<u8>,Vec<u8>,String)=s.db.query_row("SELECT username,salt,verifier,scheme FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",[&u.id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?)))?;
    let mut portable = prefs(s.db, &u.id)?;
    portable
        .map_mut()?
        .retain(|k, _| matches!(k.as_str(), "portrait" | "notify"));
    let child = Site::open(path.clone(), wid.clone(), true)?;
    let created=tx(&mut *child.db()?,true,|db|{
 db.execute("INSERT INTO users(id,username,name,kind,salt,verifier,scheme,disabled,prefs) VALUES(?,?,?,'owner',?,?,?,0,?)",params![u.id,user,u.name,salt,ver,scheme,dump(&portable)])?;
 copy_photo(s.db,db,&u.id,&u.id)?;
 db.execute("INSERT OR REPLACE INTO meta VALUES('name',?),('icon',?)",params![name,icon])?;
 crate::store::seed(db,&u.id)
 }).and_then(|_|in_primary(reg,s,|db|{
 db.execute("INSERT INTO workspaces(id,name,icon,owner,created) VALUES(?,?,?,?,?)",params![wid,name,icon,u.id,now()])?;
 audit(db,&u.id,"workspace-create",&wid)
 }));
    if let Err(e) = created {
        drop(child);
        let _ = std::fs::remove_dir_all(path);
        return Err(e);
    }
    Ok(json!({"id":wid,"name":name,"icon":icon,"url":format!("/w/{wid}/")}))
}
pub fn update(reg: &Registry, s: &Scope, m: &J) -> Result<J> {
    ensure(s.u.admin(), 403, "仅管理员可修改工作空间设置")?;
    let name = if m["name"].is_null() {
        meta(s.db, "name")?
    } else {
        text(&m["name"], 65, false)?.trim().into()
    };
    ensure(!name.contains(['\r', '\n']), 422, "工作空间名称格式无效")?;
    let icon = if m["icon"].is_null() {
        meta(s.db, "icon")?
    } else {
        text(&m["icon"], 16, true)?.trim().into()
    };
    s.db.execute(
        "INSERT OR REPLACE INTO meta VALUES('name',?),('icon',?)",
        params![name, icon],
    )?;
    bump(s.db)?;
    let wid = &s.site.id;
    audit(
        s.db,
        &s.u.id,
        "workspace-update",
        if wid.is_empty() { "default" } else { wid },
    )?;
    if !wid.is_empty() {
        in_primary(reg, s, |db| {
            db.execute(
                "UPDATE workspaces SET name=?,icon=? WHERE id=?",
                params![name, icon, wid],
            )?;
            bump(db)
        })?;
    }
    Ok(json!({"id":wid,"name":name,"icon":icon}))
}
pub fn remove(reg: &Registry, s: &Scope, m: &J) -> Result<J> {
    let wid = &s.site.id;
    ensure(!wid.is_empty(), 400, "默认工作空间不可删除")?;
    ensure(s.u.kind == "owner", 403, "仅工作空间所有者可删除工作空间")?;
    ensure(
        m["confirm"].is_string() && m["confirm"].s().trim() == meta(s.db, "name")?.trim(),
        422,
        "输入的工作空间名称不匹配",
    )?;
    let root = reg.primary.root.join("workspaces");
    let path = root.join(wid);
    need(!root.is_symlink() && !path.is_symlink() && path == s.site.root && ident(wid))?;
    in_primary(reg, s, |p| {
        need(p.execute("DELETE FROM workspaces WHERE id=?", [wid])? == 1)?;
        bump(p)?;
        audit(p, &s.u.id, "workspace-delete", wid)
    })?;
    reg.remove(wid)?;
    // Drop only a registered, explicitly confirmed child. The main workspace
    // and an unrelated path can never enter this branch.
    std::fs::remove_dir_all(path)?;
    Ok(json!({"ok":true,"redirect":"/"}))
}
