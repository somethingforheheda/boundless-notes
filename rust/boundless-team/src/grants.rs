//! OAuth connections and local CLI API keys. A policy can only be narrowed.
use crate::{auth::Actor, common::*, scope::Scope, site::Config};
pub const RIGHTS: [&str; 6] = ["read", "search", "create", "update", "delete", "upload"];
pub fn has(policy: &J, right: &str) -> bool {
    map_strings(&policy["rights"]).any(|x| x == right)
}
pub fn writes(policy: &J) -> bool {
    RIGHTS[2..].iter().any(|r| has(policy, r))
}
pub fn normalize(s: &Scope, spec: &J) -> Result<J> {
    ensure(spec.is_object(), 422, "授权范围无效")?;
    let rights = string_set(&spec["rights"]);
    ensure(
        rights.contains("read") && rights.iter().all(|r| RIGHTS.contains(r)),
        422,
        "请选择读取权限及需要的操作",
    )?;
    let approval = opt(spec, "approval", "review");
    ensure(matches!(approval, "ask" | "review"), 422, "请选择审批方式")?;
    let mut grant = json!({"rights":RIGHTS.iter().filter(|i|rights.contains(**i)).collect::<Vec<_>>(),"all":spec["all"]==true,"children":spec["children"]==true,"approval":approval});
    for k in ["pages", "dbs"] {
        let ids = &spec[k];
        ensure(
            spec.get(k).is_none_or(J::is_array)
                && ids.items().len() <= 500
                && map_strings(ids).all(ident),
            422,
            "授权目标无效",
        )?;
        let mut seen = HashSet::new();
        grant[k] = if spec["all"] == true {
            json!([])
        } else {
            json!(map_strings(ids)
                .filter(|i| seen.insert(*i))
                .collect::<Vec<_>>())
        };
    }
    ensure(
        grant["all"].yes() || grant["pages"].yes() || grant["dbs"].yes(),
        422,
        "请至少选择一个页面或数据库",
    )?;
    for p in map_strings(&grant["pages"]) {
        ensure(s.ai_ok(p), 403, "页面不可授权")?;
    }
    for d in map_strings(&grant["dbs"]) {
        ensure(
            s.db_role(d) > 0 && s.ai_ok(&s.cat.dbs[d].page),
            403,
            "数据库不可授权",
        )?;
    }
    Ok(grant)
}
pub fn create(s: &Scope, name: &str, spec: &J, client: &str, hash: Option<&str>) -> Result<String> {
    need(s.u.member())?;
    let key = uid();
    let grant = normalize(s, spec)?;
    s.db.execute("INSERT INTO mcp_grants(id,user,name,client,token_hash,grant_json,created) VALUES(?,?,?,?,?,?,?)",params![key,s.u.id,short(name,120),client,hash,dump(&grant),now()])?;
    audit(s.db, &s.u.id, "mcp-connect", &key)?;
    Ok(key)
}
pub fn disconnect(db: &Db, key: &str) -> Result<()> {
    db.execute("DELETE FROM oauth_codes WHERE connection=?", [key])?;
    db.execute("DELETE FROM oauth_tokens WHERE connection=?", [key])?;
    db.execute(
        "DELETE FROM mcp_grants WHERE id=? AND token_hash IS NULL",
        [key],
    )?;
    Ok(())
}
pub fn policy(db: &Db, u: &Actor, key: &str, touch: bool) -> Result<Option<J>> {
    if !u.member() {
        return Ok(None);
    }
    let mut key = key.to_owned();
    if let Some(hash) = key.strip_prefix("pat:") {
        let Some(r) = one(
            db,
            "SELECT name,scope FROM apikeys WHERE hash=? AND user=? AND expires>?",
            params![hash, u.id, now()],
        )?
        else {
            return Ok(None);
        };
        if let Some(id) = maybe::<String>(
            db,
            "SELECT id FROM mcp_grants WHERE token_hash=? AND user=?",
            params![hash, u.id],
        )? {
            key = id;
        } else {
            return Ok(Some(
                json!({"id":key,"name":r["name"],"all":true,"children":true,"pages":[],"dbs":[],"approval":"review","rights":if r["scope"].yes(){&RIGHTS[..]}else{&RIGHTS[..2]}}),
            ));
        }
    }
    let Some(g)=one(db,"SELECT g.id,g.grant_json,g.used,g.name FROM mcp_grants g LEFT JOIN apikeys k ON k.hash=g.token_hash AND k.user=g.user WHERE g.id=? AND g.user=? AND ((g.token_hash IS NULL AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.connection=g.id AND t.user=g.user AND t.deadline>? AND t.used=0)) OR k.expires>?)",params![key,u.id,now(),now()])?else{return Ok(None)};
    if touch && g["used"].n() < now() - 60000 {
        db.execute(
            "UPDATE mcp_grants SET used=? WHERE id=?",
            params![now(), key],
        )?;
    }
    let mut p = parse(g["grant_json"].s())?;
    p.merge(json!({"id":key,"name":g["name"]}));
    Ok(Some(p))
}
pub fn personal(s: &Scope, touch: bool) -> Result<J> {
    need(s.u.sid.starts_with("api:") && s.u.member())?;
    let hash = s.u.sid.rsplit(':').next().ok_or_else(denied)?;
    policy(s.db, &s.u, &format!("pat:{hash}"), touch)?.ok_or_else(|| err(401, "授权已撤销"))
}
// Compatibility with the existing json.dumps(sort_keys=True,ensure_ascii=False)
// fingerprints. Whitespace between entries is part of the stored digest.
pub fn canonical(v: &J) -> String {
    match v {
        J::Object(obj) => {
            let mut keys = obj.keys().collect::<Vec<_>>();
            keys.sort_unstable();
            format!(
                "{{{}}}",
                keys.into_iter()
                    .map(|k| format!("{}: {}", json!(k), canonical(&obj[k])))
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        }
        J::Array(a) => format!(
            "[{}]",
            a.iter().map(canonical).collect::<Vec<_>>().join(", ")
        ),
        _ => dump(v),
    }
}
pub fn fingerprint(policy: &J) -> String {
    digest(canonical(policy))
}
pub fn upload(s: &Scope, p: &J, key: &str) -> Result<()> {
    need(s.u.member() && has(p, "upload"))?;
    s.db.execute("DELETE FROM mcp_uploads WHERE created<?", [now() - DAY])?;
    s.db.execute(
        "INSERT OR REPLACE INTO mcp_uploads VALUES(?,?,?,?)",
        params![s.u.id, fingerprint(p), key, now()],
    )?;
    Ok(())
}
pub fn api_keys(s: &Scope, cmd: &str, m: &J) -> Result<J> {
    let db = s.db;
    let u = &s.u;
    need(u.member())?;
    let mut out = json!({});
    if cmd == "api-create" {
        let grant = m.get("grant").map(|j| normalize(s, j)).transpose()?;
        let write = grant.as_ref().map_or(m["write"] == true, writes);
        let plain = format!("bl_{}", token(32));
        let hash = digest(&plain);
        let name = text(&m["name"], 50, false)?;
        db.execute(
            "INSERT INTO apikeys VALUES(?,?,?,?,?,?)",
            params![hash, u.id, name, write, now(), now() + DAY * 90],
        )?;
        if let Some(spec) = grant {
            out["connection"] = create(s, name, &spec, "local", Some(&hash))?.into();
        }
        out["token"] = plain.into();
        audit(db, &u.id, "api-create", "")?;
    } else if cmd == "api-delete" {
        db.execute(
            "DELETE FROM apikeys WHERE user=? AND hash=?",
            params![u.id, m["id"].s()],
        )?;
    }
    out["keys"] = J::Array(all(
        db,
        "SELECT hash AS id,name,scope,expires FROM apikeys WHERE user=?",
        [&u.id],
    )?);
    Ok(out)
}
pub fn manage(cfg: &Config, s: &Scope, cmd: &str, m: &J) -> Result<J> {
    let db = s.db;
    let u = &s.u;
    need(u.member() && !u.sid.starts_with("api:"))?;
    let key = m["id"].s();
    match cmd {
        "mcp-options" => {
            let mut items = vec![];
            for k in ["pages", "dbs"] {
                for r in all(db,&format!("SELECT id,json_extract(data,'$.title') AS title FROM {k} WHERE COALESCE(json_extract(data,'$.trash'),0)=0"),[])?{
 let id=r["id"].s();
 if if k=="pages"{s.ai_ok(id)}else{s.db_role(id)>0&&s.ai_ok(&s.cat.dbs[id].page)}{
 items.push(json!({"id":id,"kind":k,"title":if r["title"].yes(){short(r["title"].s(),150)}else{"未命名".to_string()}}));
 }
 }
            }
            Ok(json!({"items":items}))
        }
        "mcp-disconnect" => {
            let r = one(
                db,
                "SELECT token_hash FROM mcp_grants WHERE id=? AND user=?",
                params![key, u.id],
            )?
            .ok_or_else(|| err(404, "连接不存在"))?;
            if r["token_hash"].yes() {
                db.execute(
                    "DELETE FROM apikeys WHERE user=? AND hash=?",
                    params![u.id, r["token_hash"].s()],
                )?;
            } else {
                disconnect(db, key)?;
            }
            db.execute(
                "DELETE FROM mcp_grants WHERE id=? AND user=?",
                params![key, u.id],
            )?;
            audit(db, &u.id, "mcp-disconnect", key)?;
            Ok(json!({"ok":true}))
        }
        "mcp-restrict" => {
            let old = policy(db, u, key, false)?
                .filter(|p| p["id"] == key && !key.starts_with("pat:"))
                .ok_or_else(denied)?;
            let new = normalize(s, &m["grant"])?;
            let sub = |k: &str| string_set(&new[k]).is_subset(&string_set(&old[k]));
            ensure(
                sub("rights")
                    && (old["all"].yes()
                        || !new["all"].yes()
                            && (!new["children"].yes() || old["children"].yes())
                            && sub("pages")
                            && sub("dbs"))
                    && (old["approval"] == "review" || new["approval"] == "ask"),
                403,
                "扩大授权请重新连接",
            )?;
            db.execute(
                "UPDATE mcp_grants SET grant_json=? WHERE id=? AND user=?",
                params![dump(&new), key, u.id],
            )?;
            audit(db, &u.id, "mcp-restrict", key)?;
            Ok(json!({"ok":true}))
        }
        "mcp-connections" => {
            let mut grants=all(db,"SELECT g.id,g.name,g.grant_json,g.used,g.created,CASE WHEN g.token_hash IS NULL THEN 'oauth' ELSE 'pat' END AS kind,coalesce(k.expires,(SELECT max(deadline) FROM oauth_tokens t WHERE t.connection=g.id AND t.used=0),(SELECT max(expires) FROM oauth_codes c WHERE c.connection=g.id AND c.used=0)) AS expires FROM mcp_grants g LEFT JOIN apikeys k ON k.hash=g.token_hash WHERE g.user=? ORDER BY g.created DESC",[&u.id])?;
            for g in &mut grants {
                g["grant"] = parse(g["grant_json"].s())?;
                g.drop_key("grant_json");
            }
            let mut keys=all(db,"SELECT hash AS id,name,expires,scope FROM apikeys WHERE user=? AND NOT EXISTS(SELECT 1 FROM mcp_grants WHERE token_hash=apikeys.hash)",[&u.id])?;
            for k in &mut keys {
                k["write"] = k["scope"].yes().into();
                k.drop_key("scope");
            }
            Ok(
                json!({"connections":grants,"legacy":keys,"endpoint":if cfg.remote_mcp{format!("{}/mcp",cfg.origin)}else{String::new()}}),
            )
        }
        _ => Err(missing()),
    }
}
