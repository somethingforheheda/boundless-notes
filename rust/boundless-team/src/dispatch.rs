use crate::{
    admin,
    auth::{self, who},
    common::*,
    grants,
    http::App,
    live, oauth, preferences, projection,
    scope::Scope,
    sharing,
    site::*,
    social, store, workspaces,
};
pub fn mode(app: &App, r: &Route, h: &HeaderMap, target: &str) -> Result<Response> {
    let site = app.reg.resolve(&r.ws)?;
    let cfg = &app.cfg;
    tx(&mut *site.db()?, false, |db| {
        let u = match who(cfg, &app.reg, r, h, db) {
            Ok(user) => user,
            Err(Problem(401 | 403, _)) if r.link.is_empty() => {
                let pending=maybe::<bool>(db,"SELECT verifier IS NOT NULL FROM users WHERE id=(SELECT v FROM meta WHERE k='claim')",[])?;
                return Ok(Json(json!({"ready":!auth::eligible(db)?,"team":true,"lab":cfg.lab,"claim":pending.is_some(),"hasPassword":pending.unwrap_or(false)})).into_response());
            }
            Err(e) => return Err(e),
        };
        let mut result = json!({"app":"boundless-notes","mode":"private","authenticated":true,"team":true,"version":"2.0.0-local","partBytes":PART,"maxFile":cfg.max_file,"delta":true,"actor":u.info(),"public":u.public(),"lab":cfg.lab});
        if !r.link.is_empty() {
            let normal = Route {
                ws: r.ws.clone(),
                ..Default::default()
            };
            let mut headers = h.clone();
            headers.remove("x-actor");
            if let Ok(acc) = who(cfg, &app.reg, &normal, &headers, db) {
                let public = Scope::new(&site, db, u)?;
                let pid = if target.is_empty() {
                    public.link["pid"].s()
                } else {
                    target
                };
                if ident(pid) && public.role(pid) > 0 {
                    let personal = public.for_user(acc)?;
                    if !personal.hidden(pid) && personal.role(pid) > 0 {
                        result["accountPage"] = pid.into();
                    }
                }
            }
        } else if ident(target) {
            let scope = Scope::new(&site, db, u)?;
            result["pageAccess"] = J::Bool(!scope.hidden(target) && scope.role(target) > 0);
        }
        Ok(Json(result).into_response())
    })
}
pub fn read(cmd: &str) -> bool {
    matches!(
        cmd,
        "portrait-photo"
            | "sync"
            | "preview"
            | "public-preview"
            | "move-preview"
            | "sharing"
            | "my-access"
            | "members"
            | "history"
            | "discussion"
            | "status"
            | "directory"
            | "feed"
            | "me"
            | "activity"
            | "api-list"
            | "public-links"
            | "oauth-info"
            | "mcp-options"
            | "mcp-connections"
    )
}
pub fn auth_cmd(cmd: &str) -> bool {
    matches!(cmd, "login" | "setup" | "claim" | "join" | "password")
}
fn social_cmd(cmd: &str) -> bool {
    matches!(
        cmd,
        "discussion"
            | "comment"
            | "reaction"
            | "edit-comment"
            | "delete-comment"
            | "resolve"
            | "review"
            | "watch"
            | "reminder"
            | "inbox"
    )
}
fn public_cmd(cmd: &str) -> bool {
    matches!(
        cmd,
        "sync"
            | "discussion"
            | "comment"
            | "reaction"
            | "edit-comment"
            | "delete-comment"
            | "resolve"
            | "nickname"
            | "commit"
            | "status"
            | "me"
    )
}
fn commit(app: &App, s: &Scope, mut m: J) -> Result<(Response, bool)> {
    let ai = m["aiWrite"] == true
        || matches!(
            m["label"].s(),
            "AI · 替换选区"
                | "AI · 插入内容"
                | "AI 自动填充"
                | "插入 AI 回复"
                | "更新 AI 区块"
                | "完成会议速记"
        );
    if ai {
        need(
            !s.u.public()
                && m["delta"].is_object()
                && ["pages", "dbs"]
                    .iter()
                    .all(|k| m["delta"].get(*k).is_none_or(J::is_object)),
        )?;
        live::rebase(s, &mut m)?;
        live::guard(&app.live, s, &m["delta"])?;
    }
    let saved = store::save(s, &m, false)?;
    let mut extra = json!({"commit":saved.rev});
    if saved.duplicate {
        extra["duplicate"] = true.into();
        return Ok((projection::snapshot(s, &app.reg, &m, extra)?, false));
    }
    if let Some(name) = m["delta"].get("name") {
        workspaces::sync_name(&app.reg, s, name.s())?;
    }
    preferences::fire(s, "commit", &m)?;
    let updated = Scope::new(s.site, s.db, s.u.clone())?;
    Ok((projection::snapshot(&updated, &app.reg, &m, extra)?, true))
}
pub fn api(app: &App, r: &Route, h: &HeaderMap, m: J) -> Result<Response> {
    let site = app.reg.resolve(&r.ws)?;
    let reg = &app.reg;
    let cfg = &app.cfg;
    let cmd = m["action"].s().to_owned();
    let cmd = cmd.as_str();
    if auth_cmd(cmd) {
        let answer = auth::authenticate(cfg, reg, &site, r, h, &m)?;
        app.live
            .broadcast(if cmd == "password" { None } else { Some(&r.ws) }, "sync");
        return Ok(answer);
    }
    let mut changed = !read(cmd) && cmd != "sidebar-save";
    let accept = cmd == "review" && m["accept"].yes();
    let mut db = site.db()?;
    let mut res = tx(&mut db, !read(cmd) && cmd != "workspace-delete", |db| {
        let u = who(cfg, reg, r, h, db)?;
        need(!u.sid.starts_with("api:") && (!u.public() || public_cmd(cmd)))?;
        let s = Scope::new(&site, db, u)?;
        let u = &s.u;
        let data = match cmd {
            "sync" => return projection::snapshot(&s, reg, &m, json!({})),
            "me" => projection::details(&s, reg)?,
            "commit" => {
                let (response, wrote) = commit(app, &s, m)?;
                changed = wrote;
                return Ok(response);
            }
            "history" => store::history(&s, &m)?,
            "workspace-create" => workspaces::create(reg, &s, &m)?,
            "workspace-update" => workspaces::update(reg, &s, &m)?,
            "workspace-delete" => workspaces::remove(reg, &s, &m)?,
            "portrait-save" | "portrait-photo" => preferences::portrait(reg, &s, cmd, &m)?,
            "notify-prefs" => {
                let out = social::update_prefs(&s, &m)?;
                workspaces::sync_account(reg, &site, db, u, cmd, None)?;
                out
            }
            "feed" => json!({"inbox":social::inbox(&s)?,"upcoming":social::upcoming(&s)?}),
            "sidebar-save" => preferences::sidebar(&s, &m)?,
            "nickname" => {
                need(u.public())?;
                db.execute(
                    "UPDATE users SET name=? WHERE id=?",
                    params![format!("访客·{}", text(&m["name"], 24, false)?), u.id],
                )?;
                json!({})
            }
            "invite" => auth::invite(&s, &m)?,
            "accept" => auth::accept(&s, &m)?,
            "public-links" => sharing::links(&s)?,
            "sharing" | "my-access" | "ai-policy" | "link" | "grant" | "inherit" | "move-space"
            | "transfer" | "rules" | "request" | "dismiss-request" | "make-private" | "preview"
            | "public-preview" | "move-preview" => sharing::handle(&s, cmd, &m)?,
            "members" => admin::members(&s)?,
            "activity" => {
                need(u.admin())?;
                json!({"entries":all(db,"SELECT log.action,log.stamp,users.name FROM log JOIN users ON users.id=log.user ORDER BY log.id DESC LIMIT 120",[])?})
            }
            "profile" | "disable" | "role" | "space" | "membership" | "request-space"
            | "dismiss-space" | "transfer-space" | "remove-space" | "join-space" | "leave"
            | "revoke-invite" | "revoke-session" => admin::manage(reg, &s, cmd, &m)?,
            "logout" => {
                db.execute("DELETE FROM sessions WHERE sid=?", [&u.sid])?;
                if !r.ws.is_empty() {
                    reg.primary
                        .db()?
                        .execute("DELETE FROM sessions WHERE sid=?", [&u.sid])?;
                }
                json!({})
            }
            "oauth-info" | "oauth-decide" => oauth::consent(cfg, &s, h, &m)?,
            "api-create" | "api-list" | "api-delete" => grants::api_keys(&s, cmd, &m)?,
            "mcp-review" => crate::review::resolve(&app.live, &s, &m)?,
            "mcp-connections" => {
                let mut out = grants::manage(cfg, &s, cmd, &m)?;
                out["activity"] = crate::review::activity(&s)?;
                out
            }
            "mcp-restrict" | "mcp-disconnect" | "mcp-options" => grants::manage(cfg, &s, cmd, &m)?,
            _ if social_cmd(cmd) => {
                let data = social::comments(&s, cmd, &m)?;
                if cmd == "comment" {
                    preferences::fire(&s, cmd, &m)?;
                }
                data
            }
            _ => return Err(err(404, "操作不存在")),
        };
        Ok(Json(data).into_response())
    })?;
    if cmd == "logout" {
        set_session(&mut res, cfg, &Route::default(), (String::new(), 0))?;
    }
    if !r.ws.is_empty() && matches!(cmd, "logout" | "workspace-delete") {
        set_session(&mut res, cfg, r, (String::new(), 0))?;
    }
    if changed {
        let workspace = if matches!(
            cmd,
            "portrait-save"
                | "profile"
                | "workspace-create"
                | "workspace-update"
                | "workspace-delete"
        ) {
            None
        } else {
            Some(r.ws.as_str())
        };
        if matches!(cmd, "portrait-save" | "profile") {
            app.live.broadcast(workspace, "portraits");
            app.live.broadcast(workspace, "presence");
        }
        if social_cmd(cmd) {
            app.live.broadcast(workspace, "discussion");
        }
        if !social_cmd(cmd) || accept {
            app.live.broadcast(workspace, "sync");
        }
    }
    Ok(res)
}
