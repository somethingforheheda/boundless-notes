//! Persist only sealed MCP proposals and receipts. Applying or undoing a
//! proposal rechecks the owner, live grants, versions and current collaborators.
use crate::{
    common::*,
    grants,
    live::{self, Hub},
    projection::{project, project_db, project_page},
    rich::text_of,
    scope::Scope,
    store, tool_api,
    tool_scope::View,
};
pub const TTL: i64 = 30 * 60000;
fn exposure(s: &Scope, delta: &J) -> Result<&'static str> {
    let mut out = "private";
    let mut todo = delta["pages"].entries().keys().collect::<Vec<_>>();
    for id in delta["dbs"].entries().keys() {
        if let Some(d) = s.cat.dbs.get(id) {
            todo.push(&d.page);
        }
    }
    let mut visited = HashSet::new();
    while let Some(pid) = todo.pop() {
        if !visited.insert(pid) {
            continue;
        }
        if let Some(r) = s.cat.pages.get(pid) {
            if found(
                s.db,
                "SELECT 1 FROM links WHERE pid=? AND expires>?",
                params![pid, now()],
            )? {
                return Ok("public");
            }
            if !r.space.is_empty()||r.owner!=s.u.id||s.cat.rules.contains_key(&r.dbid)
 ||found(s.db,"SELECT 1 FROM invites WHERE pid=? AND expires>? UNION ALL SELECT 1 FROM acl WHERE pid=?",params![pid,now(),pid])?{out="shared";}
            if r.inherit {
                todo.push(&r.parent);
            }
        } else {
            let parent = delta["pages"][pid]["parent"].s();
            if let Some((id, _)) = s.cat.pages.get_key_value(parent) {
                todo.push(id);
            }
        }
    }
    Ok(out)
}
pub fn required(p: &J, tool: &str, a: &J, delta: &J, info: &J) -> bool {
    info["audience"] != "private"
        || p["approval"] == "ask"
        || matches!(
            tool,
            "batch"
                | "remove_block"
                | "trash_page"
                | "restore_page"
                | "update_view"
                | "add_property"
        )
        || tool == "update_page" && a.get("parent_id").is_some()
        || tool == "update_record" && a.get("parent_record_id").is_some()
        || tool == "replace_text" && a["all"].yes()
        || dump(a).chars().count() > 10000
        || tool == "update_table"
            && (a["cells"].items().len() > 1
                || a["append_rows"].items().len() > 1
                || a.get("merges").is_some())
        || delta["pages"].entries().len() > 2
        || delta["dbs"].entries().len() > 1
}
pub fn describe(
    s: &Scope,
    initial: &J,
    delta: &J,
    tool: &str,
    args: &J,
    stubs: &HashSet<String>,
) -> Result<J> {
    let mut targets = Vec::new();
    let mut edits = Vec::new();
    for k in ["pages", "dbs"] {
        for (id, p) in delta[k].entries() {
            if k == "pages" && stubs.contains(id) {
                continue;
            }
            let title = if p["title"].yes() {
                p["title"].s()
            } else {
                "无标题"
            };
            targets.push(json!({"id":id,"title":short(title,160)}));
            if k != "pages" {
                continue;
            }
            let old = &initial[k][id];
            if old.yes() && old["title"] != p["title"] {
                edits.push(format!("改名：{} → {}", old["title"].s(), p["title"].s()));
            }
            if p["trash"].yes() {
                edits.push(format!("移入回收站：{title}"));
            }
            let before = old["blocks"]
                .items()
                .iter()
                .map(|b| (b["id"].s(), b))
                .collect::<indexmap::IndexMap<_, _>>();
            let after = p["blocks"]
                .items()
                .iter()
                .map(|b| (b["id"].s(), b))
                .collect::<indexmap::IndexMap<_, _>>();
            for (bid, b) in &after {
                if before.get(bid) == Some(b) {
                    continue;
                }
                let text = text_of(b["html"].s());
                let text = text.trim();
                if text.is_empty() {
                    continue;
                }
                let prior = before
                    .get(bid)
                    .map(|v| text_of(v["html"].s()))
                    .unwrap_or_default();
                let prior = prior.trim();
                if prior != text {
                    edits.push(if prior.is_empty() {
                        format!("新增：{}", short(text, 2500))
                    } else {
                        format!("修改：{} → {}", short(prior, 240), short(text, 2500))
                    });
                }
            }
            for (bid, b) in before {
                if after.contains_key(bid) {
                    continue;
                }
                let text = text_of(b["html"].s());
                let text = text.trim();
                if text.is_empty() && b["type"] == "text" {
                    continue;
                }
                edits.push(format!(
                    "删除：{}",
                    short(if text.is_empty() { b["type"].s() } else { text }, 180)
                ));
            }
        }
    }
    if targets.is_empty() {
        for (id, d) in initial["dbs"].entries() {
            let pid = d["page"].s();
            if !stubs.contains(pid) || delta["pages"].get(pid).is_none() {
                continue;
            }
            let changed = !initial["pages"][pid]["blocks"]
                .items()
                .iter()
                .filter(|x| x["db"] == id.as_str())
                .eq(delta["pages"][pid]["blocks"]
                    .items()
                    .iter()
                    .filter(|x| x["db"] == id.as_str()));
            if changed {
                targets.push(json!({"id":id,"title":short(d["title"].s(),160)}));
            }
        }
    }
    let audience = exposure(s, delta)?;
    let label = match audience {
        "private" => "个人页面",
        "shared" => "共享页面",
        _ => "公开页面",
    };
    let mut title = tool_api::label(tool).to_string();
    if tool == "batch" {
        title += &format!(" · {} 项", args["operations"].items().len());
    }
    let summary = format!("{title} · {} 个对象 · {label}", targets.len());
    if edits.is_empty() {
        edits.push(format!(
            "{title} · {}",
            targets
                .iter()
                .map(|t| t["title"].s())
                .collect::<Vec<_>>()
                .join("、")
        ));
    }
    let mut detail = args.clone();
    for k in ["request_id", "dry_run", "if_revision"] {
        detail.drop_key(k);
    }
    let mut rendered = format!(
        "{}\n\n操作参数\n{}",
        edits.join("\n"),
        serde_json::to_string_pretty(&detail)?
    );
    if rendered.chars().count() > 12000 {
        rendered = short(&rendered, 12000) + "…（预览已截断）";
    }
    Ok(json!({"targets":targets,"summary":summary,"details":rendered,"audience":audience}))
}
pub fn register(s: &Scope, p: &J, tool: &str, status: &str, id: &str, mut data: J) -> Result<()> {
    let stamp = now();
    let db = s.db;
    data.merge(json!({"connection":p["name"],"key":p["id"],"scope":grants::fingerprint(p),"access":meta(db,"access")?.parse::<i64>().map_err(|_|internal())?}));
    if status == "pending" {
        ensure(
            scalar::<i64>(
                db,
                "SELECT COUNT(*) FROM mcp_actions WHERE user=? AND status='pending' AND created>?",
                params![s.u.id, stamp - TTL],
            )? < 30,
            429,
            "请先处理已有的 MCP 审批申请",
        )?;
    }
    db.execute(
        "INSERT INTO mcp_actions VALUES(?,?,?,?,?,?,?)",
        params![id, s.u.id, tool, status, stamp, stamp, s.site.seal(&data)?],
    )?;
    db.execute("DELETE FROM mcp_actions WHERE user=? AND created<? AND id NOT IN (SELECT id FROM mcp_actions WHERE user=? ORDER BY created DESC LIMIT 400)",params![s.u.id,stamp-TTL,s.u.id])?;
    audit(db, &s.u.id, &format!("mcp-{status}"), id)
}
fn check_user(s: &Scope) -> Result<()> {
    need(
        s.u.member()
            && !s.u.sid.is_empty()
            && !s.u.sid.starts_with("api:")
            && !s.u.sid.starts_with("oauth:"),
    )
}
pub fn activity(s: &Scope) -> Result<J> {
    check_user(s)?;
    let mut q=s.db.prepare_cached("SELECT id,created,tool,status,updated,data FROM mcp_actions WHERE user=? ORDER BY (status='pending' AND created>?) DESC, created DESC,rowid DESC LIMIT 100")?;
    let mut rows = q.query(params![s.u.id, now() - TTL])?;
    let mut items = vec![];
    while let Some(row) = rows.next()? {
        let created: i64 = row.get(1)?;
        let mut status: String = row.get(3)?;
        let data = s.site.decrypt(&row.get::<_, Vec<u8>>(5)?)?;
        let valid = data["access"] == s.cat.epoch;
        if status == "pending"
            && (created + TTL <= now()
                || !valid
                || grants::policy(s.db, &s.u, data["key"].s(), false)?
                    .is_none_or(|p| grants::fingerprint(&p) != data["scope"].s()))
        {
            status = "expired".into();
        }
        items.push(json!({"id":row.get::<_,String>(0)?,"created":created,"tool":row.get::<_,String>(2)?,"status":status,
 "connection":data["connection"],"targets":if valid{data["targets"].clone()}else{json!([])},"summary":data["summary"],
 "details":if valid&&status=="pending"{data["details"].s()}else{""},"expires":created+TTL,"undoUntil":if valid&&status=="applied"{row.get::<_,i64>(4)?+TTL}else{0}}));
    }
    Ok(J::Array(items))
}
fn unreferenced(s: &Scope, pid: &str, ids: &HashSet<&str>) -> Result<()> {
    for r in all(
        s.db,
        "SELECT bid FROM discussion WHERE pid=? UNION ALL SELECT bid FROM anchors WHERE pid=?",
        [pid, pid],
    )? {
        ensure(
            !ids.contains(r["bid"].s()),
            409,
            "区块已有评论，已保留原内容",
        )?;
    }
    Ok(())
}
pub fn revision(s: &Scope, kind: &str, id: &str) -> Option<i64> {
    if kind == "pages" {
        s.cat.page_rev(id)
    } else {
        s.cat.dbs.get(id).map(|r| r.rev)
    }
}
pub fn apply(hub: &Hub, s: &Scope, key: &str, msg: &J, append: &J) -> Result<i64> {
    if let Some(opts) = maybe::<String>(s.db, "SELECT data FROM ai_prefs WHERE user=?", [&s.u.id])?
    {
        ensure(
            parse(&opts)?["approval"] != "readonly",
            403,
            "当前账号的 AI 策略为只读",
        )?;
    }
    for kind in ["pages", "dbs"] {
        for (id, v) in msg["versions"][kind].entries() {
            ensure(
                revision(s, kind, id) == v.as_i64(),
                409,
                "内容已更新，需重新预览",
            )?;
        }
    }
    live::guard(hub, s, &msg["delta"])?;
    let mut before = json!({"pages":{},"dbs":{}});
    for kind in ["pages", "dbs"] {
        for (k, new) in msg["delta"][kind].entries() {
            let old = if revision(s, kind, k).is_some() {
                project(s, kind, raw(s.db, kind, k)?)?
            } else {
                J::Null
            };
            if kind == "pages" && old.yes() {
                let keep = new["blocks"]
                    .items()
                    .iter()
                    .map(|b| b["id"].s())
                    .collect::<HashSet<_>>();
                let removed = old["blocks"]
                    .items()
                    .iter()
                    .map(|b| b["id"].s())
                    .filter(|k| !keep.contains(k))
                    .collect::<HashSet<_>>();
                if !removed.is_empty() {
                    unreferenced(s, k, &removed)?;
                }
            }
            before[kind][k] = old;
        }
    }
    let rev = store::save(s, msg, true)?.rev;
    let stamp = now();
    s.db.execute("DELETE FROM ai_undo WHERE created<?", [stamp - TTL])?;
    let data = json!({"before":before,"rev":rev,"access":meta(s.db,"access")?.parse::<i64>().map_err(|_|internal())?,"appendStarts":append});
    s.db.execute(
        "INSERT INTO ai_undo VALUES(?,?,?,?)",
        params![key, s.u.id, stamp, s.site.seal(&data)?],
    )?;
    Ok(rev)
}

const STALE: &str = "内容或权限已有变化，已保留最新版本";
fn undo_append(s: &Scope, pid: &str, before: &J, ids: &J, rev: i64) -> Result<J> {
    ensure(
        before.yes()
            && s.can_write(pid)
            && !before["db"].yes()
            && !before["database"].yes()
            && ids.yes(),
        409,
        STALE,
    )?;
    let applied = project_page(s, store::historical(s.db, "pages", pid, rev, 64 << 20)?)?;
    let mut live = project_page(s, raw(s.db, "pages", pid)?)?;
    ensure(
        !live["locked"].yes()
            && !live["trash"].yes()
            && equal_keys(&live, &applied, &["title", "parent", "db", "database"]),
        409,
        STALE,
    )?;
    let first = |v: &J| {
        v["blocks"]
            .items()
            .iter()
            .position(|b| b["id"] == ids[0])
            .ok_or_else(|| err(409, STALE))
    };
    let split = first(&applied)?;
    let at = first(&live)?;
    let old = before["blocks"].items();
    let saved = applied["blocks"].items();
    ensure(old.get(..split) == saved.get(..split), 409, STALE)?;
    let placeholder = &old[split..];
    ensure(
        placeholder.is_empty()
            || placeholder.len() == 1
                && placeholder[0]["type"] == "text"
                && !placeholder[0]["html"].yes()
                && !placeholder[0]["columns"].yes(),
        409,
        STALE,
    )?;
    let inserted = &saved[split..];
    let set = inserted.iter().map(|b| b["id"].s()).collect::<HashSet<_>>();
    ensure(
        !set.is_empty()
            && old.iter().all(|b| !set.contains(b["id"].s()))
            && string_set(ids).is_subset(&set),
        409,
        STALE,
    )?;
    unreferenced(s, pid, &set)?;
    let stop = at + inserted.len();
    let blocks = live["blocks"].list_mut()?;
    ensure(
        blocks.get(at..stop) == Some(inserted),
        409,
        "新增的区块已有改动，已保留最新内容",
    )?;
    ensure(
        blocks.get(stop).is_none_or(|b| !b["depth"].yes()),
        409,
        "新增区块下已有子内容，未撤销",
    )?;
    let skip = blocks
        .get(stop)
        .is_some_and(|b| b["type"] == "text" && !b["html"].yes());
    blocks.splice(at..stop, placeholder.iter().filter(|_| !skip).cloned());
    ensure(!blocks.is_empty(), 409, STALE)?;
    Ok(live)
}
fn undo(hub: &Hub, s: &Scope, id: &str) -> Result<i64> {
    let (created, blob): (i64, Vec<u8>) =
        s.db.query_row(
            "SELECT created,data FROM ai_undo WHERE id=? AND user=? AND created>?",
            params![id, s.u.id, now() - TTL],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| err(409, "撤销已完成或过期"))?;
    let mut data = s.site.decrypt(&blob)?;
    ensure(s.cat.epoch == data["access"].n(), 409, STALE)?;
    let mut v = json!({"pages":{},"dbs":{}});
    let mut delta = data["before"].take();
    let created_pages = delta["pages"]
        .entries()
        .iter()
        .filter(|(_, p)| p.is_null())
        .map(|(k, _)| k.to_owned())
        .collect::<HashSet<_>>();
    for kind in ["pages", "dbs"] {
        let single = kind == "pages" && delta["pages"].entries().len() == 1 && !delta["dbs"].yes();
        for (k, old) in delta[kind].map_mut()? {
            let rev = revision(s, kind, k).ok_or_else(|| err(409, STALE))?;
            if kind == "pages" && data["appendStarts"].yes() {
                unreferenced(s, k, &string_set(&data["appendStarts"]))?;
            }
            if data["rev"] != rev {
                ensure(single, 409, STALE)?;
                *old = undo_append(s, k, old, &data["appendStarts"], data["rev"].n())?;
            }
            v[kind][k.as_str()] = rev.into();
        }
    }
    let stamp = now();
    for k in &created_pages {
        ensure(
            !found(
                s.db,
                "SELECT 1 FROM discussion WHERE pid=? AND created>?",
                params![k, created],
            )? && s
                .cat
                .pages
                .iter()
                .all(|(id, p)| p.parent != *k || created_pages.contains(id)),
            409,
            STALE,
        )?;
        let mut p = project_page(s, raw(s.db, "pages", k)?)?;
        p["trash"] = stamp.into();
        delta["pages"][k] = p;
    }
    for (did, mut old) in delta["dbs"].take().entries().clone() {
        let mut db_now = project_db(s, raw(s.db, "dbs", &did)?)?;
        if old.is_null() {
            let parent = raw(s.db, "pages", db_now["page"].s())?;
            let (idx, b) = parent["blocks"]
                .items()
                .iter()
                .enumerate()
                .find(|(_, b)| b["db"] == did && !b["linked"].yes())
                .ok_or_else(|| err(409, STALE))?;
            let rows = map_strings(&db_now["order"])
                .chain(map_strings(&db_now["templates"]))
                .map(str::to_owned)
                .collect::<Vec<_>>();
            if created_pages.contains(db_now["page"].s()) {
                for k in rows {
                    if created_pages.contains(&k) {
                        delta["pages"][k].drop_key("trash");
                    }
                }
                v["dbs"].drop_key(&did);
                continue;
            }
            db_now.merge(json!({"trash":stamp,"removed":{"block":b,"index":idx,"rows":rows}}));
            old = db_now;
        } else {
            old["seq"] = old["seq"].n().max(db_now["seq"].n()).into();
            for key in ["order", "templates"] {
                for id in map_strings(&db_now[key]) {
                    if created_pages.contains(id) && !map_strings(&old[key]).any(|k| k == id) {
                        old[key].list_mut()?.push(id.into());
                    }
                }
            }
        }
        delta["dbs"][did] = old;
    }
    if delta["dbs"].is_null() {
        delta["dbs"] = json!({});
    }
    live::guard(hub, s, &delta)?;
    let saved = store::save(
        s,
        &json!({"delta":delta,"versions":v,"label":"撤销 AI 修改"}),
        true,
    )?;
    s.db.execute("DELETE FROM ai_undo WHERE id=?", [id])?;
    audit(s.db, &s.u.id, "ai-undo", id)?;
    Ok(saved.rev)
}
pub fn resolve(hub: &Hub, s: &Scope, m: &J) -> Result<J> {
    check_user(s)?;
    let id = m["id"].s();
    let action = m["decision"].s();
    ensure(
        m["id"].is_string() && matches!(action, "approve" | "reject" | "undo"),
        422,
        "无效的审批请求",
    )?;
    let (status, created, blob): (String, i64, Vec<u8>) =
        s.db.query_row(
            "SELECT status,created,data FROM mcp_actions WHERE id=? AND user=?",
            params![id, s.u.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
        .ok_or_else(|| err(404, "找不到修改记录"))?;
    let mut data = s.site.decrypt(&blob)?;
    let mut reply = json!({"id":id});
    let next = if action == "undo" {
        ensure(status == "applied", 409, "该修改不可撤销")?;
        reply["revision"] = undo(hub, s, id)?.into();
        "undone"
    } else {
        ensure(status == "pending", 409, "申请已处理")?;
        if action == "approve" {
            ensure(
                created + TTL > now() && data["access"] == s.cat.epoch,
                409,
                "审批已过期或权限已变化",
            )?;
            let p = grants::policy(s.db, &s.u, data["key"].s(), false)?
                .filter(|v| grants::fingerprint(v) == data["scope"].s())
                .ok_or_else(|| err(403, "原连接已撤销或授权已变化"))?;
            let view = View::new(s, &p)?;
            let versions = &data["message"]["versions"];
            ensure(
                versions["pages"]
                    .entries()
                    .keys()
                    .all(|k| view.scope.role(k) > 0 || view.stubs.contains(k))
                    && versions["dbs"]
                        .entries()
                        .keys()
                        .all(|k| view.scope.db_role(k) > 0),
                403,
                "修改目标已超出当前授权范围",
            )?;
            if !data["explicit_revision"].is_null() {
                ensure(
                    data["explicit_revision"] == current(s.db)?,
                    409,
                    "内容已更新，需重新预览",
                )?;
            } else {
                live::rebase(s, &mut data["message"])?;
            }
            reply["revision"] = apply(hub, s, id, &data["message"], &data["appendStarts"])?.into();
            "applied"
        } else {
            "rejected"
        }
    };
    if data["access"] != s.cat.epoch {
        data["targets"] = json!([]);
    }
    data.drop_key("message");
    data["details"] = "".into();
    data["access"] = meta(s.db, "access")?
        .parse::<i64>()
        .map_err(|_| internal())?
        .into();
    s.db.execute(
        "UPDATE mcp_actions SET status=?,updated=?,data=? WHERE id=? AND user=?",
        params![next, now(), s.site.seal(&data)?, id, s.u.id],
    )?;
    audit(s.db, &s.u.id, &format!("mcp-{next}"), id)?;
    reply["status"] = next.into();
    Ok(reply)
}
