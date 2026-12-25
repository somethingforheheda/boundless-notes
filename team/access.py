"""Accounts, invitations, page permissions and anonymous capabilities."""

import hmac
import os
import re
import secrets
import sqlite3
from collections import defaultdict
from functools import cached_property

from web_access import password_hash

from .core import (
    COMMENT,
    CONTENT,
    EDIT,
    FULL,
    VIEW,
    Actor,
    Problem,
    access_changed,
    audit,
    current,
    digest,
    dump,
    ident,
    level,
    load,
    meta,
    need,
    now,
    text,
    uid,
)
from .portraits import guest_key

DAY = 86400000


def username(s):
    value = text(s, 48).strip().lower()
    need(
        re.fullmatch(r"[a-z0-9][a-z0-9._@+-]{1,47}", value),
        "账号需 2 到 48 位，可用英文、数字、点、下划线及 @",
        422,
    )
    return value


def credentials(password):
    pw = text(password, 256)
    need(len(pw.strip()) >= 12, "密码至少 12 个字符", 422)
    salt = os.urandom(32)
    return salt, password_hash(pw, salt, "scrypt-17"), "scrypt-17"


def verify(row, password):
    pw = text(password, 256, True)
    ok = bool(row and row["verifier"])
    actual = password_hash(pw, row["salt"] if ok else b"\0" * 32, row["scheme"] if ok else "scrypt-17")
    need(ok and hmac.compare_digest(actual, row["verifier"]) and not row["disabled"], "账号或密码不正确", 401)


def account(db, account_id):
    row = db.execute("SELECT * FROM users WHERE id=? AND disabled=0", (account_id,)).fetchone()
    need(row, "登录已过期", 401)
    code = guest_key(row["id"]) if row["kind"] == "anonymous" else load(row["prefs"]).get("portrait", "")
    return Actor(row["id"], row["name"], row["kind"], portrait=code)


def issue(db, user, device, remember=False, share=""):
    stamp = now()
    cookie = secrets.token_urlsafe(32)
    ttl = (30 * DAY if remember else DAY // 2) if not share else DAY * 2
    db.execute("DELETE FROM sessions WHERE expires<=?", (stamp,))
    db.execute(
        "INSERT INTO sessions VALUES(?,?,?,?,?,?)",
        (digest(cookie), user, stamp + ttl, stamp, share, device[:150]),
    )
    return cookie, ttl


def identify(db, token, link="", service=False):
    if link:
        share = resolve_link(db, link)
    need(token, "请先登录", 401)
    sid = digest(token)
    if service:
        row = db.execute("SELECT user,scope FROM apikeys WHERE hash=? AND expires>?", (sid, now())).fetchone()
        need(row, "凭据无效或已到期", 401)
        who = account(db, row["user"])
        need(who.member)
        return Actor(who.id, who.name, who.kind, "api:" + str(row["scope"]) + ":" + sid)
    row = db.execute(
        "SELECT u.id,u.name,u.kind,s.share,json_extract(u.prefs,'$.portrait') AS portrait FROM sessions s JOIN users u ON u.id=s.user WHERE sid=? AND expires>? AND u.disabled=0",
        (sid, now()),
    ).fetchone()
    need(row, "请重新登录", 401)
    if link:
        need(row["kind"] == "anonymous" and share["id"] == row["share"], "此分享会话已经结束", 401)
    else:
        need(not row["share"] and row["kind"] != "anonymous", "请重新登录", 401)
    portrait = guest_key(row["id"]) if link else row["portrait"] or ""
    return Actor(row["id"], row["name"], row["kind"], sid, row["share"], portrait)


def identify_federated(db, primary_actor, primary_username=""):
    row = db.execute(
        "SELECT id,name,kind,prefs FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",
        (primary_actor.id,),
    ).fetchone()
    if not row and primary_username:
        row = db.execute(
            "SELECT id,name,kind,prefs FROM users WHERE username=? AND username!='' AND disabled=0 AND kind!='anonymous'",
            (primary_username,),
        ).fetchone()
    need(row, "请先登录此工作空间", 401)
    portrait = load(row["prefs"]).get("portrait", "")
    return Actor(row["id"], row["name"], row["kind"], primary_actor.sid, "", portrait)


def public_links(site, scope):
    db, u = scope.db, scope.u
    need(not u.public)
    stamp = now()
    rows = db.execute(
        """SELECT l.*, p.data AS pdata, p.owner AS powner, p.trash AS ptrash, u.name AS owner_name
           FROM links l
           JOIN pages p ON p.id=l.pid
           LEFT JOIN users u ON u.id=p.owner
           ORDER BY l.created DESC"""
    ).fetchall()
    items = []
    for row in rows:
        if row["ptrash"]:
            continue
        pid = row["pid"]
        if pid not in scope.pages:
            continue
        can_manage = row["powner"] == u.id or (u.admin and scope.role(pid) == FULL)
        if not can_manage and scope.role(pid) != FULL:
            continue
        pdata = load(row["pdata"]) or {}
        live = row["expires"] > stamp
        items.append(
            {
                "page": pid,
                "title": pdata.get("title") or "未命名",
                "icon": pdata.get("icon") or "",
                "code": site.open(row["url"]),
                "role": row["role"],
                "expires": row["expires"],
                "live": live,
                "children": bool(row["children"]),
                "records": bool(row["records"]),
                "uploads": bool(row["uploads"]),
                "ownerName": row["owner_name"] or "",
                "canManage": can_manage,
            }
        )
    items.sort(key=lambda item: (0 if item["live"] else 1, -item["expires"]))
    return {"links": items}


def resolve_link(db, code):
    need(ident(code), "分享链接已关闭或过期", 410)
    r = db.execute("SELECT * FROM links WHERE hash=? AND expires>?", (digest(code), now())).fetchone()
    need(r, "分享链接已关闭或过期", 410)
    return r


def public_visit(db, code, current_cookie, device):
    link = resolve_link(db, code)
    if current_cookie:
        try:
            identify(db, current_cookie, code)
            return None
        except Problem:
            pass
    user = uid()
    animal = secrets.choice(["海豚", "小熊", "松鼠", "白鲸", "山雀", "考拉", "海獭", "小鹿", "云雀"])
    db.execute(
        "INSERT INTO users(id,username,name,kind,created) VALUES(?,?,?,?,?)",
        (user, "!" + user, "访客" + animal + user[:3], "anonymous", now()),
    )
    return issue(db, user, device, share=link["id"])


def eligible(db):
    return not db.execute("SELECT 1 FROM users WHERE kind='owner'").fetchone()


def invitation(db, code):
    key = digest(text(code, 90))
    inv = db.execute("SELECT * FROM invites WHERE hash=? AND expires>?", (key, now())).fetchone()
    need(inv, "邀请已使用、失效或被撤回", 410)
    issuer = account(db, inv["creator"])
    if inv["pid"]:
        scope = Scope(db, issuer)
        need(scope.role(inv["pid"]) == FULL and not scope.hidden(inv["pid"]), "此页已停用邀请", 410)
    if inv["team"]:
        need(manage_space(db, issuer, inv["team"]))
    if inv["kind"] == "member":
        need(issuer.admin)
    return inv


def apply_invitation(db, inv, user):
    db.execute("DELETE FROM invites WHERE hash=?", (inv["hash"],))
    if inv["pid"]:
        db.execute(
            "INSERT INTO acl VALUES(?,?,?) ON CONFLICT(pid,subject) DO UPDATE SET role=MAX(role,excluded.role)",
            (inv["pid"], user, inv["role"]),
        )
    if inv["team"]:
        db.execute(
            "INSERT INTO membership VALUES(?,?,?) ON CONFLICT(space,user) DO UPDATE SET role=MAX(role,excluded.role)",
            (inv["team"], user, inv["role"]),
        )


def accept(db, u, m):
    need(not u.public)
    inv = invitation(db, m.get("invite"))
    need(inv["creator"] != u.id, "这是你生成的邀请。请用其他账号或无痕窗口打开。", 409)
    upgrade = not u.member and inv["kind"] == "member"
    need(upgrade or inv["team"] or inv["pid"], "此账号已经是工作区成员", 409)
    if upgrade:
        db.execute("UPDATE users SET kind='member' WHERE id=?", (u.id,))
    apply_invitation(db, inv, u.id)
    audit(db, u, "accept", inv["pid"] or inv["team"] or "")
    access_changed(db)
    return dict(page=inv["pid"])


def register(db, msg, pw, setup=False):
    user = username(msg.get("username"))
    name = text(msg.get("name") or user, 36).strip()
    need(not any(c in name for c in "\n\r@"), "显示名称不可包含 @ 或换行", 400)
    if setup:
        need(eligible(db), "已完成初始化", 409)
        kind = "owner"
    else:
        inv = invitation(db, msg.get("invite"))
        kind = inv["kind"]
    ident_ = uid()
    try:
        db.execute(
            "INSERT INTO users(id,username,name,kind,salt,verifier,scheme,created) VALUES(?,?,?,?,?,?,?,?)",
            (ident_, user, name, kind, *pw, now()),
        )
    except sqlite3.IntegrityError:
        raise Problem("账号已经存在", 409)
    if not setup:
        apply_invitation(db, inv, ident_)
    access_changed(db)
    return ident_


def invite(db, u, m, scope):
    pid = m.get("page") or ""
    team = m.get("team") or ""
    kind = m.get("kind", "guest")
    need(kind in ("guest", "member"))
    if pid:
        need(scope.role(pid) == FULL)
    if team:
        need(manage_space(db, u, team) and kind == "member" and u.admin)
    if kind == "member":
        need(u.admin)
    else:
        need(pid and not team)
    role = level(m.get("role", COMMENT), EDIT)
    need(role >= 1)
    minutes = m.get("minutes", 1440)
    need(type(minutes) == int and 1 <= minutes <= 43200)
    raw = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO invites VALUES(?,?,?,?,?,?,?,?)",
        (digest(raw), u.id, pid, kind, role, now() + minutes * 60000, now(), team),
    )
    audit(db, u, "invite", pid or team)
    return dict(code=raw)


def manage_space(db, u, key):
    row = db.execute("SELECT owner,visibility FROM spaces WHERE id=?", (key,)).fetchone()
    return row and u.member and (row["owner"] == u.id or u.admin and row["visibility"] != "private")


def groups(db, u):
    if not u.member:
        return []
    data = []
    for s in db.execute("SELECT * FROM spaces ORDER BY rowid"):
        users = dict(db.execute("SELECT user,role FROM membership WHERE space=?", (s["id"],)))
        can = manage_space(db, u, s["id"])
        if not can and u.id not in users and s["visibility"] == "private":
            continue
        pending = [
            r[0]
            for r in db.execute("SELECT user FROM space_requests WHERE space=? ORDER BY created", (s["id"],))
        ]
        data.append(
            dict(
                **s,
                admin=bool(can),
                role=users.get(u.id, 0),
                users=users if can else {},
                requested=u.id in pending,
                requests=pending if can else [],
            )
        )
    return data


def directory(db, u):
    if u.public:
        return []
    if not u.member:
        return [u.info()]
    select = (
        "SELECT id,name,kind,disabled,json_extract(prefs,'$.portrait') AS portrait"
        + (",username" if u.admin else "")
        + " FROM users WHERE kind!='anonymous'"
    )
    return [dict(r) for r in db.execute(select) if u.admin or not r["disabled"] and r["kind"] != "guest"]


def manage(db, u, cmd, m):
    need(not u.public)
    target = m.get("user")
    if cmd == "profile":
        name = text(m.get("name"), 36).strip()
        need(not any(c in name for c in "\n\r@"))
        db.execute("UPDATE users SET name=? WHERE id=?", (name, u.id))
    elif cmd == "disable" or cmd == "role":
        need(u.admin and u.id != target)
        user = db.execute("SELECT kind FROM users WHERE id=?", (target,)).fetchone()
        need(user and user[0] not in ("anonymous", "owner"))
        if cmd == "disable":
            need(user[0] != "admin" or u.kind == "owner")
            disabled = int(bool(m.get("disabled")))
            db.execute("UPDATE users SET disabled=? WHERE id=?", (disabled, target))
            db.execute("DELETE FROM sessions WHERE user=?", (target,))
            db.execute("DELETE FROM invites WHERE creator=?", (target,))
            db.execute("DELETE FROM apikeys WHERE user=?", (target,))
            db.execute("DELETE FROM links WHERE creator=?", (target,))
            if disabled:
                db.execute("DELETE FROM acl WHERE subject=?", (target,))
                db.execute("DELETE FROM requests WHERE user=?", (target,))
        else:
            kind = m.get("kind")
            need(u.kind == "owner" and kind in ("admin", "member", "guest"))
            db.execute("UPDATE users SET kind=? WHERE id=?", (kind, target))
            if kind == "guest":
                db.execute("DELETE FROM membership WHERE user=?", (target,))
                db.execute("DELETE FROM links WHERE creator=?", (target,))
                db.execute("DELETE FROM invites WHERE creator=?", (target,))
        if cmd=="disable" or m.get("kind")=="guest":
            for tbl in ("oauth_codes","oauth_tokens","mcp_grants","apikeys"):
                db.execute("DELETE FROM "+tbl+" WHERE user=?", (target,))
    elif cmd == "space":
        need(u.member)
        sid = m.get("id")
        kind = m.get("kind", "space")
        mode = m.get("visibility", "private")
        title = text(m.get("name"), 70).strip()
        need(kind in ("group", "space") and mode in ("private", "open", "closed"))
        role = level(m.get("role", EDIT), EDIT)
        need(role >= 1)
        if sid:
            need(manage_space(db, u, sid))
            db.execute(
                "UPDATE spaces SET name=?,visibility=?,default_role=? WHERE id=?", (title, mode, role, sid)
            )
        else:
            sid = uid()
            db.execute("INSERT INTO spaces VALUES(?,?,?,?,?,?)", (sid, title, u.id, mode, kind, role))
            db.execute("INSERT INTO membership VALUES(?,?,?)", (sid, u.id, FULL))
        access_changed(db)
        return {"id": sid}
    elif cmd in ("request-space", "dismiss-space", "remove-space", "transfer-space"):
        sid = m.get("id")
        space = db.execute("SELECT * FROM spaces WHERE id=?", (sid,)).fetchone()
        need(space and u.member)
        if cmd == "request-space":
            need(
                space["visibility"] == "closed"
                and not db.execute(
                    "SELECT 1 FROM membership WHERE space=? AND user=?", (sid, u.id)
                ).fetchone()
            )
            db.execute("INSERT OR IGNORE INTO space_requests VALUES(?,?,?)", (sid, u.id, now()))
        elif cmd == "dismiss-space":
            need(manage_space(db, u, sid) or u.id == target)
            db.execute("DELETE FROM space_requests WHERE space=? AND user=?", (sid, target))
        else:
            need(space["owner"] == u.id)
            if cmd == "transfer-space":
                need(
                    target != u.id
                    and account(db, target).member
                    and db.execute(
                        "SELECT 1 FROM membership WHERE space=? AND user=?", (sid, target)
                    ).fetchone()
                )
                db.execute("UPDATE spaces SET owner=? WHERE id=?", (target, sid))
                db.execute("UPDATE membership SET role=? WHERE space=? AND user=?", (FULL, sid, target))
                db.execute("UPDATE membership SET role=? WHERE space=? AND user=?", (EDIT, sid, u.id))
            else:
                db.execute("UPDATE pages SET space=NULL WHERE space=?", (sid,))
                db.execute("DELETE FROM invites WHERE team=?", (sid,))
                db.execute("DELETE FROM acl WHERE subject=?", (sid,))
                db.execute("DELETE FROM membership WHERE space=?", (sid,))
                db.execute("DELETE FROM space_requests WHERE space=?", (sid,))
                db.execute("DELETE FROM spaces WHERE id=?", (sid,))
    elif cmd in ("membership", "join", "leave"):
        sid = m.get("id")
        s = db.execute("SELECT * FROM spaces WHERE id=?", (sid,)).fetchone()
        need(s and u.member)
        if cmd == "membership":
            need(manage_space(db, u, sid) and account(db, target).member)
            role = level(m.get("role"), EDIT)
        else:
            target = u.id
            if cmd == "join":
                need(s["visibility"] == "open")
                role = s["default_role"]
            else:
                role = 0
        need(target != s["owner"], "不能移除空间创建人", 422)
        db.execute("DELETE FROM space_requests WHERE space=? AND user=?", (sid, target))
        if role:
            db.execute("INSERT OR REPLACE INTO membership VALUES(?,?,?)", (sid, target, role))
        else:
            db.execute("DELETE FROM membership WHERE user=? AND space=?", (target, sid))
    elif cmd == "revoke-invite":
        db.execute("DELETE FROM invites WHERE hash=? AND (creator=? OR ?)", (m.get("id"), u.id, u.admin))
    elif cmd == "revoke-session":
        db.execute("DELETE FROM sessions WHERE user=? AND sid=?", (u.id, m.get("id")))
    else:
        raise Problem("未知账号操作", 400)
    access_changed(db)
    audit(db, u, cmd, target or "")
    return {}


PAGE_META = "SELECT id,owner,dbid,parent,space,inherit,trash,rev FROM pages"
DB_META = "SELECT id,page,rev FROM dbs"


def metadata(db, epoch):
    """Permission-independent page index, keyed to the current SQLite snapshot.

    Role maps, memberships, the content itself and user data are never cached. Only
    append/edit commits can reuse the previous index. Removals or changes of
    parent, access, sort order or rules bump the access epoch.
    """
    site = getattr(db, "site", None)
    if site is None:
        return (
            {r["id"]: r for r in db.execute(PAGE_META + " ORDER BY sort,rowid")},
            {r["id"]: r for r in db.execute(DB_META)},
            {r[0]: load(r[1]) for r in db.execute("SELECT dbid,data FROM rules")},
        )
    rev = current(db)
    key = (epoch, rev)
    with site.catalog_lock:
        cache = site.catalog
        if cache is not None and cache[0] == key:
            return cache[1]
        if cache is not None and cache[0][0] == epoch and cache[0][1] < rev:
            stamp = cache[0][1]
            pages, dbs, rules = cache[1]
            pages = pages.copy()
            dbs = dbs.copy()
            pages.update(
                (r["id"], r) for r in db.execute(PAGE_META + " WHERE rev>? ORDER BY sort,rowid", (stamp,))
            )
            dbs.update((r["id"], r) for r in db.execute(DB_META + " WHERE rev>?", (stamp,)))
        else:
            pages = {r["id"]: r for r in db.execute(PAGE_META + " ORDER BY sort,rowid")}
            dbs = {r["id"]: r for r in db.execute(DB_META)}
            rules = {r[0]: load(r[1]) for r in db.execute("SELECT dbid,data FROM rules")}
        result = pages, dbs, rules
        # Publish writes only after COMMIT. A failed transaction must never escape.
        if db.total_changes:
            db.pending = (db.total_changes, (key, result))
        elif cache is None or cache[0] < key:
            site.catalog = key, result
        return result


class Scope:
    """Compute a user's projection from metadata. An anonymous link never inherits account access."""

    def __init__(self, db, u, catalog=None, *, public_preview=None):
        self.db, self.u = db, u
        self.access = int(meta(db, "access"))
        # Reuse only immutable metadata inside the very same read transaction.
        if catalog is not None:
            assert db is catalog.db
            self.pages, self.dbs, self.rules = catalog.pages, catalog.dbs, catalog.rules
            self.assignments = catalog.assignments
        else:
            self.pages, self.dbs, self.rules = metadata(db, self.access)
            self.assignments = {}
        self.spaces = (
            dict(db.execute("SELECT space,role FROM membership WHERE user=?", (u.id,))) if u.member else {}
        )
        self.grants = defaultdict(list)
        self.link = None
        if u.public:
            self.link = (
                public_preview
                or db.execute("SELECT * FROM links WHERE id=? AND expires>?", (u.share, now())).fetchone()
            )
            need(self.link, "分享链接已关闭或过期", 410)
            need(self.link["pid"] in self.pages and not self.hidden(self.link["pid"]), "页面已移除", 410)
        else:
            for pid, subject, role in db.execute("SELECT pid,subject,role FROM acl"):
                if subject == u.id or subject in self.spaces or subject == "members" and u.member:
                    self.grants[pid].append(role)
        self.roles = {}
        self.ai_restricted = (
            catalog.ai_restricted if catalog else {r[0] for r in db.execute("SELECT pid FROM ai_private")}
        )

    def ai_ok(self, pid):
        if not self.role(pid) or self.u.public or self.hidden(pid):
            return False
        if self.ai_restricted:
            while pid in self.pages:
                if pid in self.ai_restricted:
                    return False
                pid = self.pages[pid]["parent"]
        return True

    def hidden(self, pid):
        seen = set()
        while pid and pid in self.pages:
            r = self.pages[pid]
            if pid in seen or r["trash"]:
                return True
            seen.add(pid)
            pid = r["parent"]
        return False

    def role(self, pid, depth=0):
        if not pid or pid not in self.pages or depth > 140:
            return 0
        if pid in self.roles:
            return self.roles[pid]
        r = self.pages[pid]
        self.roles[pid] = 0
        parent, dbid = r["parent"], r["dbid"]
        if self.link:
            link = self.link
            if r["trash"]:
                return 0
            if pid == link["pid"]:
                role = link["role"]
            elif r["inherit"] and (link["records"] if dbid else link["children"]):
                role = self.role(parent, depth + 1)
            else:
                role = 0
        elif r["owner"] == self.u.id and self.u.member:
            role = FULL
        else:
            inherited = self.role(parent, depth + 1) if parent and r["inherit"] else 0
            if not parent and r["space"]:
                inherited = self.spaces.get(r["space"], 0)
            role = max(inherited, max(self.grants.get(pid, []), default=0))
            if not self.u.member:
                role = min(EDIT, role)
        if dbid and role < FULL:
            rules = self.rules.get(dbid, {})
            if field := rules.get("person"):
                if pid not in self.assignments and field == "@creator":
                    row = self.db.execute("SELECT user FROM creators WHERE pid=?", (pid,)).fetchone()
                    self.assignments[pid] = [row[0] if row else r["owner"]]
                if pid not in self.assignments:
                    props = load(
                        self.db.execute("SELECT data FROM pages WHERE id=?", (pid,)).fetchone()[0]
                    ).get("props", {})
                    self.assignments[pid] = props.get(field) or []
                if self.u.id in self.assignments[pid] and not self.link and (field != "@creator" or role):
                    role = max(role, rules.get("assigned", CONTENT))
                elif rules.get("onlyAssigned") and not self.grants.get(pid):
                    role = 0
        if role and role != FULL and (r["trash"] or parent and self.hidden(parent)):
            role = 0
        self.roles[pid] = role
        return role

    def column(self, dbid, col):
        db = self.dbs.get(dbid)
        if not db:
            return FULL
        if self.role(db["page"]) == FULL:
            return FULL
        settings = self.rules.get(dbid, {})
        rule = settings.get("columns", {}).get(col, {})
        cap = VIEW if col == settings.get("person") else EDIT
        ids = [self.u.id, *self.spaces]
        return min(cap, max([rule.get("default", EDIT)] + [rule.get("grants", {}).get(i, 0) for i in ids]))

    def db_role(self, did):
        r = self.dbs.get(did)
        if not r:
            return 0
        if self.link and (not self.link["records"] or self.hidden(r["page"])):
            return 0
        return self.role(r["page"])

    def can_write(self, pid):
        return self.role(pid) >= (CONTENT if self.pages.get(pid) and self.pages[pid]["dbid"] else EDIT)

    def can_upload(self):
        return (not self.link or self.link["uploads"]) and (
            self.u.member or any(self.can_write(pid) for pid in self.pages)
        )

    @cached_property
    def outgoing(self):
        if not self.u.member:
            return set()
        return {row[0] for row in self.db.execute(
            """SELECT DISTINCT a.pid FROM acl a JOIN pages p ON a.pid=p.id
               WHERE p.owner=? AND a.subject!=p.owner AND a.role>0 AND (
                   a.subject='members'
                   OR EXISTS (SELECT 1 FROM users u WHERE u.id=a.subject AND u.disabled=0 AND u.kind!='anonymous')
                   OR EXISTS (SELECT 1 FROM spaces s WHERE s.id=a.subject)
               )""", (self.u.id,)
        )}

    @cached_property
    def published(self):
        if not self.u.member:
            return {}
        return dict(self.db.execute(
            """SELECT l.pid,l.expires FROM links l JOIN pages p ON p.id=l.pid
               WHERE p.owner=? AND l.expires>?""", (self.u.id, now())
        ))

    def area(self, pid):
        # Team space membership takes precedence over direct grants or public
        # links along the inherited chain, while still surfacing shared children
        # inside private documents.
        shared = False
        seen = set()
        cur = pid
        while cur not in seen:
            seen.add(cur)
            row = self.pages[cur]
            parent = row["parent"]
            if row["space"] and row["space"] in self.spaces:
                return row["space"]
            if cur in self.outgoing or cur in self.published:
                shared = True
            if not row["inherit"] or parent not in self.pages or not self.role(parent):
                if shared:
                    return "shared"
                return "mine" if row["owner"] == self.u.id else "shared"
            cur = parent
        return "shared" if shared else "mine"


def sharing(site, scope, cmd, m):
    db, u = scope.db, scope.u
    pid = m.get("page")
    need(not u.public and ident(pid))
    row = scope.pages.get(pid)
    if cmd == "request":
        current_role = scope.role(pid)
        if m.get("edit"):
            need(VIEW <= current_role < EDIT and not scope.hidden(pid))
        elif not row or not u.member or current_role or scope.hidden(pid):
            return {}
        if db.execute("INSERT OR IGNORE INTO requests VALUES(?,?,?)", (pid, u.id, now())).rowcount:
            from .social import should_notify
            if should_notify(db, row["owner"], "request"):
                db.execute(
                    "INSERT INTO inbox(id,user,pid,sender,kind,created) VALUES(?,?,?,?,?,?)",
                    (uid(), row["owner"], pid, u.id, "request", now()),
                )
        return {}
    if cmd == "my-access":
        from .permissions import describe

        need(scope.role(pid) and not scope.hidden(pid))
        pending = db.execute("SELECT 1 FROM requests WHERE pid=? AND user=?", (pid, u.id)).fetchone()
        return dict(role=scope.role(pid), why=describe(scope, pid), pending=bool(pending))
    need(u.member and scope.role(pid) == FULL)
    if cmd == "sharing":
        link = db.execute("SELECT * FROM links WHERE pid=?", (pid,)).fetchone()
        public = None
        if link and row["owner"] == u.id:
            public = dict(
                code=site.open(link["url"]),
                **{k: link[k] for k in ("role", "uploads", "children", "records", "expires")},
            )
        grants = dict(db.execute(
            """SELECT a.subject,a.role FROM acl a
               WHERE a.pid=? AND (
                   a.subject='members'
                   OR EXISTS (SELECT 1 FROM users u WHERE u.id=a.subject AND u.disabled=0 AND u.kind!='anonymous')
                   OR EXISTS (SELECT 1 FROM spaces s WHERE s.id=a.subject)
               )""", (pid,)
        ))
        requests = [r[0] for r in db.execute(
            """SELECT r.user FROM requests r JOIN users u ON u.id=r.user
               WHERE r.pid=? AND u.disabled=0 AND u.kind!='anonymous'""", (pid,)
        )]
        has_invites = bool(db.execute("SELECT 1 FROM invites WHERE pid=? AND expires>?", (pid, now())).fetchone())
        people = [
            dict(r)
            for r in db.execute(
                "SELECT id,name,kind,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE disabled=0 AND kind!='anonymous'"
            )
            if r["id"] in grants or r["id"] in requests or r["id"] == row["owner"] or r["kind"] != "guest"
        ]
        return dict(
            grants=grants,
            hasInvites=has_invites,
            access=scope.access,
            aiPrivate=pid in scope.ai_restricted,
            owner=row["owner"],
            public=public,
            inherit=bool(row["inherit"]),
            space=row["space"],
            people=people,
            requests=requests,
            editRequests=[
                person["id"] for person in people
                if person["id"] in requests and Scope(db, account(db, person["id"]), scope).role(pid)
            ],
        )
    if cmd == "dismiss-request":
        db.execute("DELETE FROM requests WHERE pid=? AND user=?", (pid, m.get("target")))
    elif cmd == "make-private":
        need(row["owner"] == u.id and not row["dbid"] and not row["space"])
        need(m.get("access") == scope.access, "权限已变化，请重新核对", 409)
        db.execute("DELETE FROM acl WHERE pid=?", (pid,))
        db.execute("DELETE FROM invites WHERE pid=?", (pid,))
        db.execute("DELETE FROM requests WHERE pid=?", (pid,))
        db.execute("DELETE FROM sessions WHERE share IN (SELECT id FROM links WHERE pid=?)", (pid,))
        db.execute("DELETE FROM links WHERE pid=?", (pid,))
        if row["parent"]:
            db.execute("UPDATE pages SET inherit=0 WHERE id=?", (pid,))
    elif cmd == "grant":
        subject = m.get("target")
        need(subject != row["owner"], "无法移除页面所有者", 422)
        role = level(m.get("role"))
        if subject != "members" and subject not in scope.spaces:
            who = account(db, subject)
            need(not who.public and (who.member or role < FULL))
        if role:
            db.execute("INSERT OR REPLACE INTO acl VALUES(?,?,?)", (pid, subject, role))
        else:
            db.execute("DELETE FROM acl WHERE pid=? AND subject=?", (pid, subject))
        db.execute("DELETE FROM requests WHERE pid=? AND user=?", (pid, subject))
        if role and db.execute("SELECT 1 FROM users WHERE id=?", (subject,)).fetchone():
            from .social import should_notify
            if should_notify(db, subject, "shared"):
                db.execute(
                    "INSERT INTO inbox(id,user,pid,sender,kind,created) VALUES(?,?,?,?,?,?)",
                    (uid(), subject, pid, u.id, "shared", now()),
                )
    elif cmd == "ai-policy":
        need(row["owner"] == u.id)
        if m.get("deny"):
            db.execute("INSERT OR IGNORE INTO ai_private VALUES(?)", (pid,))
        else:
            db.execute("DELETE FROM ai_private WHERE pid=?", (pid,))
    elif cmd == "inherit":
        need(row["owner"] == u.id and row["parent"] and not row["dbid"])
        db.execute("UPDATE pages SET inherit=? WHERE id=?", (bool(m.get("on")), pid))
    elif cmd == "move-space":
        if "access" in m:
            need(m["access"] == scope.access, "权限已变化，请重新核对", 409)
        sid = m.get("space") or None
        need(row["owner"] == u.id and not row["parent"] and (not sid or scope.spaces.get(sid, 0) >= EDIT))
        if sid:
            need(db.execute("SELECT 1 FROM spaces WHERE id=? AND kind='space'", (sid,)).fetchone())
        db.execute("UPDATE pages SET space=? WHERE id=?", (sid, pid))
    elif cmd == "link":
        need(row["owner"] == u.id, "仅页面所有者可以发布公开链接", 403)
        key = level(m.get("role"), EDIT)
        need(key in (0, 1, 2, 4), "请选择有效的公开权限", 422)
        if key:
            from .permissions import public_preview

            preview = public_preview(scope, m)
            if "scopeHash" in m:
                need(preview["scopeHash"] == m["scopeHash"], "分享范围或内容已经变化，请重新核对", 409)
        old = db.execute("SELECT * FROM links WHERE pid=?", (pid,)).fetchone()
        keep_expiry = key and m.get("keepExpiry")
        if keep_expiry:
            need(old and old["expires"] > now(), "链接已过期，请重新设置有效期", 409)
            expiry = old["expires"]
        if not key or m.get("rotate") or (old and old["expires"] <= now()):
            if old:
                db.execute("DELETE FROM sessions WHERE share=?", (old["id"],))
            db.execute("DELETE FROM links WHERE pid=?", (pid,))
            old = None
        if key:
            need(not scope.hidden(pid))
            days = m.get("days", 0)
            need(type(days) == int and 0 <= days <= 3650)
            code = site.open(old["url"]) if old else secrets.token_urlsafe(32)
            exp = expiry if keep_expiry else (now() + days * DAY if days else 253402300799000)
            db.execute(
                "INSERT OR REPLACE INTO links VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (
                    old["id"] if old else uid(),
                    digest(code),
                    u.id,
                    pid,
                    key,
                    bool(m.get("children")),
                    bool(m.get("records")),
                    bool(m.get("uploads")) and key >= EDIT,
                    exp,
                    now(),
                    site.seal(code),
                ),
            )
    elif cmd == "transfer":
        target = account(db, m.get("target"))
        need(u.id == row["owner"] and target.member and target.id != u.id and scope.role(pid) == FULL)
        db.execute("UPDATE pages SET owner=? WHERE id=?", (target.id, pid))
        db.execute("INSERT OR REPLACE INTO acl VALUES(?,?,?)", (pid, u.id, EDIT))
        db.execute("DELETE FROM links WHERE pid=?", (pid,))
    elif cmd == "rules":
        did = m.get("db")
        need(did in scope.dbs and scope.dbs[did]["page"] == pid)
        columns = load(db.execute("SELECT data FROM dbs WHERE id=?", (did,)).fetchone()[0])["columns"]
        cols = {c["id"]: c["type"] for c in columns}
        rules = m.get("rules")
        need(isinstance(rules, dict))
        field = rules.get("person")
        if field:
            need(field == "@creator" or ident(field) and cols.get(field) == "person")
        need(isinstance(rules.get("columns", {}), dict))
        clean = {
            "person": field or None,
            "onlyAssigned": bool(rules.get("onlyAssigned")),
            "assigned": level(rules.get("assigned", CONTENT), EDIT),
            "columns": {},
        }
        for k, r in rules.get("columns", {}).items():
            need(
                k in cols
                and cols[k] != "title"
                and isinstance(r, dict)
                and isinstance(r.get("grants", {}), dict)
                and "default" in r
            )
            clean["columns"][k] = dict(
                default=level(r["default"], EDIT),
                grants={t: level(v, EDIT) for t, v in r.get("grants", {}).items() if ident(t)},
            )
        db.execute("INSERT OR REPLACE INTO rules VALUES(?,?)", (did, dump(clean)))
    else:
        raise Problem("未知分享操作", 400)
    access_changed(db)
    audit(db, u, cmd, pid)
    return {}
