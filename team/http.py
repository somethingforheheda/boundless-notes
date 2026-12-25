"""ASGI transport for Boundless Team, separate from the single-owner site."""

from __future__ import annotations

import asyncio
import collections
import contextlib
import hashlib
import json
import os
import secrets
import time
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

from anyio import CancelScope
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, Response
from starlette.routing import Route, WebSocketRoute
from starlette.websockets import WebSocketDisconnect

import notebook_api as notes
from server import MAX_FILE, PART, WEB

from .access import (
    DAY,
    Scope,
    accept,
    account,
    credentials,
    directory,
    eligible,
    groups,
    identify,
    identify_federated,
    invite,
    issue,
    manage,
    public_links,
    public_visit,
    register,
    sharing,
    username,
    verify,
)
from .workspaces import WorkspaceManager
from . import connections, oauth
from .core import Problem, audit, digest, ident, need, now, text
from .files import download, upload
from .permissions import move_preview, preview, public_preview
from .portraits import read_photo, save_portrait
from .social import comments, get_notify_prefs, inbox, set_notify_prefs
from .sidebar import save_layout, upcoming
from .tools import call_tool
from .workspace import block_last_edit, history, save, seed, snapshot

STATIC = Path(__file__).resolve().parent / "static"
ENTRY = (
    (WEB / "index.html")
    .read_text()
    .replace("./", "/")
    .replace('src="/app.js"', 'src="/team.js"')
    .replace("</head>", '<link rel="stylesheet" href="/team.css"></head>')
)
AUTH = {"login", "join", "setup", "claim"}
ADMIN = {
    "profile",
    "disable",
    "role",
    "space",
    "membership",
    "request-space",
    "dismiss-space",
    "transfer-space",
    "remove-space",
    "join-space",
    "leave",
    "revoke-invite",
    "revoke-session",
}
SHARE = {
    "sharing", "my-access", "ai-policy", "link", "grant", "inherit", "move-space", "transfer",
    "rules", "request", "dismiss-request", "make-private",
}
SOCIAL = {
    "discussion",
    "comment",
    "reaction",
    "edit-comment",
    "delete-comment",
    "resolve",
    "review",
    "watch",
    "reminder",
    "inbox",
}
READ = {
    "portrait-photo",
    "sync",
    "preview",
    "public-preview",
    "move-preview",
    "sharing",
    "my-access",
    "members",
    "history",
    "discussion",
    "status",
    "directory",
    "feed",
    "me",
    "activity",
    "api-list",
    "public-links",
}
PUBLIC = {
    "sync",
    "discussion",
    "comment",
    "reaction",
    "edit-comment",
    "delete-comment",
    "resolve",
    "nickname",
    "commit",
    "status",
    "me",
}


def root(request):
    return request.path_params.get("link", "")


def workspace_id(request):
    return request.path_params.get("ws", "")


def resolve_site(request):
    primary = request.app.state.site
    ws = workspace_id(request)
    if not ws:
        return primary
    manager = getattr(primary, "manager", None)
    need(manager is not None, "工作空间不存在", 404)
    return manager.resolve(ws)


def cookie_scope(ws, link):
    if ws and link:
        return f"w:{ws}:{link}"
    if ws:
        return f"w:{ws}"
    return link


def cookie_path(ws, link):
    if ws and link:
        return f"/w/{ws}/s/{link}/"
    if ws:
        return f"/w/{ws}/"
    return f"/s/{link}/" if link else "/"


def cookie(site, link):
    return ("__Secure-" if site.secure else "") + "bl_" + digest(site.origin + "|" + link)[:18]


def set_session(res, site, link, session, ws=""):
    val, ttl = session
    scope = cookie_scope(ws, link)
    res.set_cookie(
        cookie(site, scope),
        val,
        max_age=ttl // 1000,
        httponly=True,
        secure=site.secure,
        samesite="lax",
        path=cookie_path(ws, link),
    )


def _federated_actor(site, db, r):
    primary = site.primary
    root_token = r.cookies.get(cookie(primary, ""))
    if not root_token:
        return None
    try:
        with primary.db() as pdb:
            pu = identify(pdb, root_token, "")
            prow = pdb.execute("SELECT username FROM users WHERE id=?", (pu.id,)).fetchone()
            puname = prow["username"] if prow else ""
        return identify_federated(db, pu, puname)
    except Problem:
        return None


def who(db, r):
    site = resolve_site(r)
    link = root(r)
    ws = workspace_id(r)
    bearer = r.headers.get("authorization", "")
    if bearer:
        need(not link and not ws and bearer.startswith("Bearer ") and not r.headers.get("origin"))
        return identify(db, bearer[7:], service=True)
    if ws and not link:
        ws_token = r.cookies.get(cookie(site, cookie_scope(ws, "")))
        u = None
        if ws_token:
            try:
                u = identify(db, ws_token, "")
            except Problem:
                u = None
        if u is None:
            u = _federated_actor(site, db, r)
        need(u is not None, "请先登录", 401)
    else:
        token = r.cookies.get(cookie(site, cookie_scope(ws, link)))
        u = identify(db, token, link)
    actor = r.headers.get("X-Actor")
    if actor:
        need(actor == u.id, "登录账号已切换，请重新加载", 401)
    return u


def check(site, r, change=False):
    host = r.headers.get("host")
    origin = r.headers.get("origin")
    if host != urlsplit(site.origin).netloc:
        # The local CLI may use the original loopback port after HTTPS is enabled.
        # It cannot use browser cookies, open a session or access personal AI settings.
        local = (
            host
            and host == getattr(site, "cli_host", None)
            and r.client
            and r.client.host == "127.0.0.1"
            and not origin
            and not r.headers.get("cookie")
            and r.headers.get("X-Boundless") == "1"
        )
        path = r.url.path
        need(
            local
            and (
                path == "/mode.json"
                or (path.startswith(("/api/v1/", "/api/uploads/")) or path == "/api/assets")
                and r.headers.get("authorization", "").startswith("Bearer ")
            ),
            "站点地址不匹配",
        )
    need(not origin or origin == site.origin, "仅允许同源操作")
    if change:
        need(origin == site.origin or r.headers.get("authorization", "").startswith("Bearer "))
        need(r.headers.get("X-Boundless") == "1")
    need(r.headers.get("sec-fetch-site") not in ("cross-site", "same-site") or not change)


class Limits:
    def __init__(self):
        self.log = {}

    def rate(self, key, max_n, window=60):
        stamp = time.monotonic()
        q = self.log.setdefault(key, collections.deque())
        while q and stamp - q[0] > window:
            q.popleft()
        need(len(q) < max_n, "操作过于频繁，请稍后重试", 429)
        q.append(stamp)
        if len(self.log) > 4096:
            self.log = {k: q for k, q in self.log.items() if q and stamp - q[-1] < window}


class Live:
    """Signal changes only. Editors pull authorized deltas, never a shared full document."""

    def __init__(self, site):
        self.site = site
        self.peers = {}

    def broadcast(self, event="sync", page=None, exclude=None):
        for ws, p in list(self.peers.items()):
            if ws is not exclude and (not page or p["page"] == page):
                p["pending"].add(event)
                p["ready"].set()

    def refresh_portrait(self, account_id, portrait):
        # Update every tab before queuing presence events. Other peers may
        # otherwise paint the previous picture until the next heartbeat.
        for p in self.peers.values():
            if p["u"].id == account_id:
                p["u"] = replace(p["u"], portrait=portrait)
        self.broadcast("portraits")
        self.broadcast("presence")

    def presence(self, pid, viewer):
        peers = []
        for p in self.peers.values():
            if not pid or p["page"] != pid:
                continue
            person = p["u"]
            key, label, picture = person.id, person.name, person.portrait
            if viewer.public and not person.public:
                key = digest(viewer.share + "|" + key)[:24]
                label = "协作者·" + key[:3]
                picture = "collaborator"
            if viewer.public and person.public and viewer.share != person.share:
                continue
            peers.append(dict(id=key, name=label, portrait=picture, **p["pos"]))
        return peers

    def valid(self, ws, p):
        with self.site.db() as db:
            u = who(db, ws)
            need(u.id == p["u"].id)
            p["u"] = u
            if p["page"] and not Scope(db, u).role(p["page"]):
                p["page"] = ""
                p["editing_row"] = None
                p["pos"] = {}
                return False
            return True

    async def send(self, ws, p):
        while True:
            try:
                await asyncio.wait_for(p["ready"].wait(), 15)
            except asyncio.TimeoutError:
                p["pending"].add("ping")
            # Batch invalidations within one frame. A bare invalidation contains no page
            # or user data. Attaching any presence metadata always rechecks access.
            await asyncio.sleep(0.016 if "presence" in p["pending"] else 0.009)
            pending = p["pending"].copy()
            p["pending"].clear()
            p["ready"].clear()
            if pending.intersection({"ping", "presence"}):
                async with self.site.read_lanes:
                    if not await run_in_threadpool(self.valid, ws, p):
                        pending = {"sync"}
            body = dict(events=sorted(pending))
            if "presence" in pending or "ping" in pending:
                body.update(page=p["page"], presence=self.presence(p["page"], p["u"]))
            await ws.send_json(body)

    async def connect(self, ws):
        p = dict(u=None, page="", pos={}, ready=asyncio.Event(), pending=set())
        try:
            check(self.site, ws)
            need(ws.headers.get("origin") == self.site.origin and not ws.headers.get("authorization"))
            with self.site.db() as db:
                p["u"] = who(db, ws)
            await ws.accept()
            self.peers[ws] = p
            send = asyncio.create_task(self.send(ws, p))
            task = None
            try:
                while True:
                    task = asyncio.create_task(ws.receive_text())
                    await asyncio.wait([send, task], return_when=asyncio.FIRST_COMPLETED)
                    if send.done():
                        send.result()
                        return
                    raw = task.result()
                    need(len(raw) < 1800)
                    msg = json.loads(raw)
                    need(isinstance(msg, dict) and msg.get("user") == p["u"].id)
                    self.site.limits.rate(("cursor", p["u"].id), 300, 5)
                    target = msg.get("page") or ""
                    before = p["page"]
                    if target != before:
                        need(not target or ident(target))
                        p["page"] = target
                        if target and not await run_in_threadpool(self.valid, ws, p):
                            p["page"] = ""
                        if before:
                            self.broadcast("presence", before)
                    # The cell focus is used only for conflict checks. Never broadcast hidden row ids.
                    row = msg.get("row") if p["page"] and ident(msg.get("row")) else None
                    if row and row != p.get("editing_row"):
                        def accessible_row():
                            with self.site.db() as db:
                                s = Scope(db, p["u"])
                                return bool(s.role(row) and s.pages[row]["dbid"])
                        if not await run_in_threadpool(accessible_row):
                            row = None
                    p["editing_row"] = row
                    p["pos"] = {
                        k: v
                        for k, v in msg.items()
                        if k == "block"
                        and ident(v)
                        or k in ("start", "end")
                        and type(v) == int
                        and 0 <= v < 5000000
                    }
                    if p["page"]:
                        self.broadcast("presence", p["page"])
            finally:
                for t in (task, send):
                    if t:
                        t.cancel()
                with CancelScope(shield=True):
                    await asyncio.gather(*[t for t in (task, send) if t], return_exceptions=True)
        except WebSocketDisconnect:
            pass
        except (Problem, ValueError, RuntimeError, TypeError, KeyError):
            with contextlib.suppress(Exception):
                await ws.close(code=4403)
        finally:
            self.peers.pop(ws, None)
            if p["page"]:
                self.broadcast("presence", p["page"])


def details(s, site=None):
    u, db = s.u, s.db
    out = dict(
        user=u.info(),
        spaces=groups(db, u),
        people=directory(db, u),
        inbox=inbox(s),
        upcoming=upcoming(s),
        upload=bool(s.can_upload()),
        public=u.public,
        canCreate=u.member,
        share=dict(records=bool(s.link["records"]), children=bool(s.link["children"])) if s.link else None,
    )
    if not u.public:
        out["notifyPrefs"] = get_notify_prefs(db, u.id)
    if site is not None and site.manager is not None:
        out["workspace"] = site.manager.current_info(site, db)
        if not u.public:
            out["workspaces"] = site.manager.list_for(site, u, db)
    return out


def dispatch(site, r, m):
    cmd = m.get("action")
    need(isinstance(cmd, str), "无效操作", 422)
    if cmd == "workspace-delete":
        need(site.manager is not None)
        with site.db() as db:
            u = who(db, r)
            need(not u.sid.startswith("api:") and not u.public)
            wid, folder = site.manager.prepare_delete(site, db, u, m.get("confirm", ""))
        return site.manager.finalize_delete(u, wid, folder)
    with site.db(cmd not in READ) as db:
        u = who(db, r)
        need(not u.sid.startswith("api:"))
        need(not u.public or cmd in PUBLIC)
        s = Scope(db, u)
        if cmd in ("oauth-info","oauth-decide"):
            need(site.remote_mcp and u.member)
            return oauth.consent(site,db,u,m,r)
        if cmd in ("mcp-review","mcp-connections","mcp-restrict","mcp-disconnect","mcp-options"):
            return connections.manage(site,s,cmd,m)
        if cmd == "sync":
            result = snapshot(s, int(m.get("since", 0)), m.get("access", 0))
            if result["full"]:
                result.update(details(s, site))
            return result
        if cmd == "me":
            return details(s, site)
        if cmd == "public-links":
            return public_links(site, s)
        if cmd == "workspace-create":
            need(site.manager is not None)
            return site.manager.create(site, db, u, m.get("name"), m.get("icon", ""))
        if cmd == "workspace-update":
            need(site.manager is not None)
            return site.manager.update(site, db, u, m.get("name"), m.get("icon"))
        if cmd == "workspace-delete":
            need(site.manager is not None)
            return site.manager.delete(site, db, u, m.get("confirm", ""))
        if cmd == "portrait-save":
            res = save_portrait(db, u, m)
            synced = site.manager.sync_user_account(site, db, u, portrait_sync=True) if site.manager is not None else []
            return dict(res, _profile=u.id, _synced=synced)
        if cmd == "portrait-photo":
            return read_photo(s, m)
        if cmd == "notify-prefs":
            need(not u.public)
            updated_prefs = set_notify_prefs(db, u.id, m.get("prefs"))
            if site.manager is not None:
                site.manager.sync_user_account(site, db, u, notify_prefs=updated_prefs)
            return {"notifyPrefs": updated_prefs}

        if cmd == "feed":
            return dict(inbox=inbox(s), upcoming=upcoming(s))
        if cmd == "sidebar-save":
            return save_layout(s, m)
        if cmd == "commit":
            if m.get("aiWrite") is True or m.get("label") in (
                "AI · 替换选区",
                "AI · 插入内容",
                "AI 自动填充",
                "插入 AI 回复",
                "更新 AI 区块",
                "完成会议速记",
            ):
                from .ai_review import guard_write

                delta = m.get("delta")
                need(
                    isinstance(delta, dict)
                    and all(isinstance(delta.get(k, {}), dict) for k in ("pages", "dbs"))
                )
                from .conflicts import rebase_writes
                rebase_writes(s,m)
                guard_write(site, s, delta)
            result = save(s, m)
            if result.get("duplicate"):
                snap = snapshot(s, m.get("since", 0), m.get("access", 0)) | {
                    "commit": result["rev"],
                    "duplicate": True,
                }
                if snap["full"]:
                    snap.update(details(s, site))
                return snap
            if site.workspace_id and site.manager and "name" in m.get("delta", {}):
                site.manager.sync_name(site, text(m["delta"]["name"], 100))
            site.trigger(db, u, cmd, m)
            updated = Scope(db, u)
            result = snapshot(updated, m.get("since", 0), m.get("access", 0)) | {"commit": result["rev"]}
            if result["full"]:
                result.update(details(updated, site))
            return result
        if cmd == "history":
            if "block" in m:
                return dict(edit=block_last_edit(s, m.get("page"), m["block"]))
            return dict(
                history=history(s, m.get("page"), m.get("rev"), limit=1 if m.get("latest") is True else 200)
            )
        if cmd == "nickname":
            need(u.public)
            name = text(m.get("name"), 24)
            db.execute("UPDATE users SET name=? WHERE id=?", ("访客·" + name, u.id))
            return {}
        if cmd == "preview":
            return preview(s, m)
        if cmd == "public-preview":
            return public_preview(s, m)
        if cmd == "move-preview":
            return move_preview(s, m)
        if cmd == "invite":
            return invite(db, u, m, s)
        if cmd == "accept":
            return accept(db, u, m)
        if cmd in SHARE:
            return sharing(site, s, cmd, m)
        if cmd in SOCIAL:
            response = comments(s, cmd, m)
            if cmd == "comment":
                site.trigger(db, u, cmd, m)
            return response
        if cmd in ADMIN:
            res = manage(db, u, "join" if cmd == "join-space" else cmd, m)
            if cmd == "profile":
                new_name = db.execute("SELECT name FROM users WHERE id=?", (u.id,)).fetchone()[0]
                synced = site.manager.sync_user_account(site, db, u, name=new_name) if site.manager is not None else []
                return dict(res, _synced=synced)
            return res
        if cmd == "members":
            return dict(
                people=directory(db, u),
                spaces=groups(db, u),
                invites=[
                    dict(i)
                    for i in db.execute(
                        "SELECT hash as id,kind,role,created,expires FROM invites WHERE (creator=? OR ?) AND expires>?",
                        (u.id, u.admin, now()),
                    )
                ],
                sessions=[
                    dict(id=t[0], agent=t[1], issued=t[2], current=t[0] == u.sid)
                    for t in db.execute(
                        "SELECT sid,agent,issued FROM sessions WHERE user=? AND expires>?", (u.id, now())
                    )
                ],
            )
        if cmd == "activity":
            need(u.admin)
            return dict(
                entries=[
                    dict(x)
                    for x in db.execute(
                        "SELECT log.action,log.stamp,users.name FROM log JOIN users ON users.id=log.user ORDER BY log.id DESC LIMIT 120"
                    )
                ]
            )
        if cmd in ("api-create", "api-list", "api-delete"):
            need(u.member)
            response = {}
            if cmd == "api-create":
                spec = connections.normalize(s,m["grant"]) if "grant" in m else None
                if spec:
                    m["write"] = bool(connections.WRITES.intersection(spec["rights"]))
                token = "bl_" + secrets.token_urlsafe(32)
                db.execute(
                    "INSERT INTO apikeys VALUES(?,?,?,?,?,?)",
                    (
                        digest(token),
                        u.id,
                        text(m.get("name"), 50),
                        int(m.get("write") is True),
                        now(),
                        now() + DAY * 90,
                    ),
                )
                if spec:
                    response["connection"] = connections.create_grant(db,u,m["name"],spec,"local",digest(token))
                response["token"] = token
                audit(db, u, "api-create", "")
            if cmd == "api-delete":
                db.execute("DELETE FROM apikeys WHERE user=? AND hash=?", (u.id, m.get("id")))
            response["keys"] = [
                dict(item)
                for item in db.execute(
                    "SELECT hash AS id,name,scope,expires FROM apikeys WHERE user=?", (u.id,)
                )
            ]
            return response
        if cmd == "logout":
            db.execute("DELETE FROM sessions WHERE sid=?", (u.sid,))
            if site.workspace_id:
                with site.primary.db(True) as pdb:
                    pdb.execute("DELETE FROM sessions WHERE sid=?", (u.sid,))
            return {}
        raise Problem("操作不存在", 404)


async def auth(site, r, m):
    cmd = m["action"]
    link = root(r)
    need(not link and not r.headers.get("authorization"))
    site.limits.rate(("auth", r.client.host), 24)
    device = r.headers.get("user-agent", "")
    async with site.hashing:
        if cmd == "login":
            with site.db() as db:
                user = db.execute(
                    "SELECT * FROM users WHERE username=? AND kind!='anonymous'",
                    (username(m.get("username")),),
                ).fetchone()
            await run_in_threadpool(verify, user, m.get("password"))
            with site.db(True) as db:
                row = db.execute("SELECT * FROM users WHERE id=? AND disabled=0", (user["id"],)).fetchone()
                need(row and row["verifier"] == user["verifier"])
                session = issue(db, user["id"], device, bool(m.get("remember")))
        elif cmd == "claim":
            need(
                not site.secure and r.client.host in ("127.0.0.1", "::1", "testclient"),
                "请在本机认领旧账号",
            )
            user = username(m.get("username"))
            name = text(m.get("name") or user, 36).strip()
            need(not any(c in name for c in "\n\r@"), "显示名称不可包含 @ 或换行", 400)
            with site.db() as db:
                row = db.execute(
                    "SELECT * FROM users WHERE id=(SELECT v FROM meta WHERE k='claim') AND kind='owner'"
                ).fetchone()
            need(row, "此账号已完成认领", 409)
            if row["verifier"]:
                await run_in_threadpool(verify, row, m.get("password"))
                creds = (row["salt"], row["verifier"], row["scheme"])
            else:
                creds = await run_in_threadpool(credentials, m.get("password"))
            with site.db(True) as db:
                need(
                    db.execute("DELETE FROM meta WHERE k='claim' AND v=?", (row["id"],)).rowcount,
                    "此账号已完成认领",
                    409,
                )
                db.execute(
                    "UPDATE users SET username=?,name=?,salt=?,verifier=?,scheme=? WHERE id=?",
                    (user, name, *creds, row["id"]),
                )
                session = issue(db, row["id"], device)
        elif cmd == "password":
            with site.db() as db:
                u = who(db, r)
                need(not u.public)
                user = db.execute("SELECT * FROM users WHERE id=?", (u.id,)).fetchone()
            await run_in_threadpool(verify, user, m.get("old"))
            creds = await run_in_threadpool(credentials, m.get("password"))
            with site.db(True) as db:
                need(who(db, r).id == u.id)
                db.execute("UPDATE users SET salt=?,verifier=?,scheme=? WHERE id=?", (*creds, u.id))
                db.execute("DELETE FROM sessions WHERE user=?", (u.id,))
                synced_pw = site.manager.sync_user_account(site, db, u, creds=creds) if site.manager is not None else []
                session = issue(db, u.id, device)
        else:
            if cmd == "setup":
                need(
                    not site.secure and r.client.host in ("127.0.0.1", "::1", "testclient"),
                    "请从本机进行初始化",
                )
            creds = await run_in_threadpool(credentials, m.get("password"))
            with site.db(True) as db:
                key = register(db, m, creds, cmd == "setup")
                u = account(db, key)
                if u.member:
                    seed(db, u)
                session = issue(db, key, device)
    site.live.broadcast()
    if cmd == "password":
        for target_site, _ in synced_pw:
            if getattr(target_site, "live", None):
                target_site.live.broadcast()
    res = JSONResponse({"ok": True})
    set_session(res, site, "", session, workspace_id(r))
    return res


async def payload(request, cap):
    need(request.headers.get("content-type", "").split(";")[0] == "application/json", "请使用 JSON", 400)
    data = bytearray()
    async for part in request.stream():
        need(len(data) + len(part) <= cap, "请求过大", 413)
        data.extend(part)
    value = json.loads(data)
    need(isinstance(value, dict), "请求格式错误", 400)
    return value


async def redirect_slash(r):
    return Response(status_code=302, headers={"Location": r.url.path + "/"})


async def home(r):
    try:
        site = resolve_site(r)
    except Problem as e:
        if e.status != 404 or not workspace_id(r):
            raise
        return HTMLResponse(
            """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>工作空间不存在 · 无界笔记</title>
        <style>:root{color-scheme:light dark}body{margin:0;display:grid;place-items:center;height:90vh;font:16px/1.6 system-ui}
        main{max-width:380px;padding:24px}p{opacity:.72}h1{font-size:24px;letter-spacing:-.02em}
        a{display:inline-block;margin-top:12px;padding:8px 14px;border-radius:8px;background:#2383e2;color:#fff;text-decoration:none;font-size:14px}</style>
        <main><small>无界笔记</small><h1>该工作空间不存在或已被删除</h1><p>你访问的独立工作空间已移除或链接无效。可以返回默认工作空间继续使用。</p><a href="/">返回默认工作空间</a></main></html>""",
            status_code=404,
        )
    ws = workspace_id(r)
    link = root(r)
    if link:
        site.limits.rate(("visit", r.client.host), 120)
        try:
            with site.db(True) as db:
                session = public_visit(
                    db, link, r.cookies.get(cookie(site, cookie_scope(ws, link))), r.headers.get("user-agent", "")
                )
                # Refuse a direct visit to a deleted page before serving the application shell.
                if session:
                    Scope(db, identify(db, session[0], link))
                else:
                    Scope(db, who(db, r))
        except Problem as e:
            if e.status != 410:
                raise
            return HTMLResponse(
                """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>分享已结束 · 无界笔记</title>
            <style>:root{color-scheme:light dark}body{margin:0;display:grid;place-items:center;height:90vh;font:16px/1.6 system-ui}
            main{max-width:360px;padding:24px}p{opacity:.72}h1{font-size:26px;letter-spacing:-.02em}</style>
            <main><small>无界笔记</small><h1>这条分享链接已失效</h1><p>页面可能已被移除，或所有者已结束分享。请联系分享者获取新链接。</p></main></html>""",
                status_code=410,
            )
        res = HTMLResponse(ENTRY)
        if session:
            set_session(res, site, link, session, ws)
        return res
    return HTMLResponse(ENTRY)


async def settings(r):
    site = resolve_site(r)
    ws = workspace_id(r)
    target = r.query_params.get("page")
    link = root(r)
    with site.db() as db:
        try:
            user = who(db, r)
        except Problem:
            if link:
                raise
            pending = db.execute(
                "SELECT verifier IS NOT NULL FROM users WHERE id=(SELECT v FROM meta WHERE k='claim')"
            ).fetchone()
            return JSONResponse(
                dict(
                    ready=not eligible(db),
                    team=True,
                    lab=site.lab,
                    claim=bool(pending),
                    hasPassword=bool(pending and pending[0]),
                )
            )
        result = dict(
            app="boundless-notes",
            mode="private",
            authenticated=True,
            team=True,
            version="2.0.0-local",
            partBytes=PART,
            maxFile=MAX_FILE,
            delta=True,
            actor=user.info(),
            public=user.public,
            lab=site.lab,
        )
        if link:
            acc = None
            if ws:
                ws_tok = r.cookies.get(cookie(site, cookie_scope(ws, "")))
                if ws_tok:
                    with contextlib.suppress(Problem):
                        acc = identify(db, ws_tok)
                if acc is None:
                    acc = _federated_actor(site, db, r)
            else:
                token = r.cookies.get(cookie(site, ""))
                if token:
                    with contextlib.suppress(Problem):
                        acc = identify(db, token)
            if acc:
                with contextlib.suppress(Problem):
                    shared = Scope(db, user)
                    target = target or shared.link["pid"]
                    if ident(target) and shared.role(target):
                        personal = Scope(db, acc, shared)
                        if not personal.hidden(target) and personal.role(target):
                            result["accountPage"] = target
        elif ident(target):
            scope = Scope(db, user)
            result["pageAccess"] = bool(not scope.hidden(target) and scope.role(target))
    return JSONResponse(result)


async def api(r):
    site = resolve_site(r)
    ws = workspace_id(r)
    check(site, r, True)
    msg = await payload(r, 64 << 20)
    cmd = msg.get("action")
    need(isinstance(cmd, str), "无效操作", 422)
    if cmd in AUTH or cmd == "password":
        return await auth(site, r, msg)
    if cmd not in READ and cmd != "inbox":
        site.limits.rate(("writes", r.client.host), 1250)
    if cmd in ("comment", "reminder", "invite", "request", "accept", "workspace-create"):
        site.limits.rate(("social", r.client.host), 80)
    async with site.read_lanes if cmd in READ else site.write_lane:
        data = await run_in_threadpool(dispatch, site, r, msg)
    if cmd == "logout":
        res = JSONResponse(data)
        res.delete_cookie(cookie(site.primary, ""), path="/")
        if ws:
            res.delete_cookie(cookie(site, cookie_scope(ws, "")), path=cookie_path(ws, ""))
        site.live.broadcast()
        return res
    synced_targets = data.pop("_synced", None) if isinstance(data, dict) else None
    if cmd not in READ and cmd not in ("mcp-connections","mcp-options","oauth-info","sidebar-save") and not data.get("duplicate"):
        if cmd == "portrait-save":
            site.live.refresh_portrait(data.pop("_profile"), data["portrait"])
            for target_site, tid in synced_targets or ():
                if getattr(target_site, "live", None):
                    target_site.live.refresh_portrait(tid, data["portrait"])
        elif cmd in SOCIAL:
            site.live.broadcast("discussion")
            if cmd == "review" and msg.get("accept"):
                site.live.broadcast()
        else:
            site.live.broadcast()
            if cmd == "profile":
                site.live.broadcast("portraits")
                for target_site, _ in synced_targets or ():
                    if getattr(target_site, "live", None):
                        target_site.live.broadcast("portraits")
                        target_site.live.broadcast()
            if cmd in ("workspace-create", "workspace-update", "workspace-delete") and site.primary is not site:
                site.primary.live.broadcast()
    res = JSONResponse(data)
    if cmd == "workspace-delete" and ws:
        res.delete_cookie(cookie(site, cookie_scope(ws, "")), path=cookie_path(ws, ""))
    return res


async def files(r):
    site = resolve_site(r)
    if r.method not in ("GET", "HEAD"):
        check(site, r, True)
    with site.db() as db:
        actor = who(db, r)
        if actor.sid.startswith("api:"):
            policy=connections.pat_policy(db,actor)
            need("upload" in policy["rights"] and not r.path_params.get("asset"))
        if key := r.path_params.get("asset"):
            return download(site, Scope(db, actor), key, r)
    return await upload(r, site, actor, who, r.path_params.get("part"))


async def mcp(r):
    site = r.app.state.site
    check(site, r, r.method == "POST")
    args = await payload(r, 16 << 20) if r.method == "POST" else None

    def process():
        with site.db(True) as db:
            u = who(db, r)
            need(u.sid.startswith("api:") and u.member)
            from .tool_policy import tool_list
            write = u.sid.startswith("api:1:")
            policy=connections.pat_policy(db,u,touch=True)
            if r.url.path == "/api/v1/tools":
                return {"tools": tool_list(policy)}
            name = r.path_params.get("tool", "workspace_info")
            return call_tool(site, Scope(db, u), name, args or {}, write, policy=policy)

    result = await run_in_threadpool(process)
    if args is not None:
        site.live.broadcast()
    return JSONResponse(result)


_STATIC_ETAGS = {}


def _static_etag(path):
    st = path.stat()
    key = (str(path), st.st_mtime_ns, st.st_size)
    tag = _STATIC_ETAGS.get(key)
    if tag is None:
        tag = f'"{hashlib.sha256(path.read_bytes()).hexdigest()[:24]}"'
        _STATIC_ETAGS[key] = tag
    return tag


async def static(r):
    name = r.path_params["file"]
    if name in ("team.css", "team.js", "math.js"):
        path = STATIC / name
    elif name in (
        "base.css",
        "editor.css",
        "database.css",
        "motion.css",
        "boundless.svg",
        "favicon.ico",
        "apple-touch-icon.png",
    ):
        path = WEB / name
    else:
        raise Problem("不存在", 404)
    need(path.is_file(), "请先执行 npm run build:team", 404)
    etag = _static_etag(path)
    headers = {"Cache-Control": "public, max-age=0, must-revalidate", "ETag": etag}
    inm = r.headers.get("if-none-match", "")
    if any(t.strip().removeprefix("W/") == etag for t in inm.split(",")):
        return Response(status_code=304, headers=headers)
    res = FileResponse(path, headers=headers)
    res.headers["etag"] = etag
    return res


async def socket(ws):
    try:
        site = resolve_site(ws)
    except Problem:
        await ws.close(code=4404)
        return
    await site.live.connect(ws)


def app_for(site):
    site.limits = Limits()
    site.live = Live(site)
    site.hashing = asyncio.Semaphore(2)
    site.uploads = asyncio.Semaphore(3)
    site.read_lanes = asyncio.Semaphore(3)
    site.write_lane = asyncio.Lock()
    WorkspaceManager(site, Live)
    from . import remote_mcp
    paths = oauth.routes()+remote_mcp.routes() if site.remote_mcp else []
    paths.extend(
        [
            Route("/w/{ws}", redirect_slash),
            Route("/w/{ws}/s/{link}", redirect_slash),
        ]
    )
    for prefix in ("", "/s/{link}", "/w/{ws}", "/w/{ws}/s/{link}"):
        paths.extend(
            [
                Route(prefix + "/", home),
                Route(prefix + "/mode.json", settings),
                Route(prefix + "/api/team", api, methods=["POST"]),
                WebSocketRoute(prefix + "/live", socket),
                Route(prefix + "/api/assets/{asset}", files),
                Route(prefix + "/api/assets", files, methods=["POST"]),
                Route(prefix + "/api/uploads/{part}", files, methods=["PUT", "GET"]),
            ]
        )
    paths.extend(
        [
            Route("/api/v1/info", mcp),
            Route("/api/v1/tools", mcp),
            Route("/api/v1/tools/{tool}", mcp, methods=["POST"]),
            Route("/{file}", static),
        ]
    )
    from .ai import install

    lifespan = install(site, paths)
    app = Starlette(routes=paths, lifespan=lifespan)
    app.state.site = site
    from starlette.middleware.base import BaseHTTPMiddleware

    async def protect(request, call_next):
        try:
            check(site, request)
            res = await call_next(request)
        except Problem as e:
            res = JSONResponse(dict(error=str(e), message=str(e), **e.details), status_code=e.status)
        except notes.APIError as e:
            res = JSONResponse(dict(error=str(e), message=str(e)), status_code=e.status)
        except (ValueError, IndexError, TypeError, KeyError, AttributeError, RecursionError):
            if os.environ.get("BOUNDLESS_DEBUG") == "1":
                raise
            res = JSONResponse({"error": "数据格式不正确"}, 400)
        res.headers.setdefault("Cache-Control", "no-store")
        res.headers.update(
            {
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "X-Frame-Options": "DENY",
                "Cross-Origin-Resource-Policy": "same-origin",
                "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' "
                + site.origin.replace("http", "ws", 1)
                + "; img-src 'self' blob: data: https:; media-src 'self' blob: https:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
            }
        )
        return res

    app.add_middleware(BaseHTTPMiddleware, dispatch=protect)
    return app
