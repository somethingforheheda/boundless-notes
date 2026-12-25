"""Discussion threads, anchored suggestions and per-user notifications."""

import copy
import re

from notebook_api import text_of

from .access import Scope, account
from .anchors import create_anchor, position
from .core import COMMENT, FULL, digest, dump, ident, load, need, now, text, uid
from .inline_refs import MARK
from .portraits import guest_key
from .workspace import project_page, raw, save


def who(db, key):
    row = db.execute("SELECT name FROM users WHERE id=?", (key,)).fetchone()
    return row[0] if row else "已移除用户"


NOTIFY_KEYS = {
    "mention": "mentions",
    "assigned": "mentions",
    "reply": "replies",
    "comment": "comments",
    "suggestion": "comments",
    "accepted": "comments",
    "rejected": "comments",
    "edited": "edits",
    "reminder": "reminders",
    "request": "requests",
    "shared": "requests",
    "agent": "agents",
}
DEFAULT_NOTIFY_PREFS = {
    "mentions": True,
    "replies": True,
    "comments": True,
    "edits": True,
    "reminders": True,
    "requests": True,
    "agents": True,
}


def should_notify(db, user_id, kind):
    pref_key = NOTIFY_KEYS.get(kind)
    if not pref_key:
        return True
    return get_notify_prefs(db, user_id).get(pref_key, True)


def get_notify_prefs(db, user_id):
    row = db.execute("SELECT prefs FROM users WHERE id=?", (user_id,)).fetchone()
    raw_prefs = load(row[0]) if row and row[0] else {}
    saved = raw_prefs.get("notify") if isinstance(raw_prefs, dict) else {}
    out = dict(DEFAULT_NOTIFY_PREFS)
    if isinstance(saved, dict):
        for k in DEFAULT_NOTIFY_PREFS:
            if isinstance(saved.get(k), bool):
                out[k] = saved[k]
    return out


def set_notify_prefs(db, user_id, updates):
    need(isinstance(updates, dict), "通知设置格式无效", 422)
    row = db.execute("SELECT prefs FROM users WHERE id=?", (user_id,)).fetchone()
    need(row, "账号不存在", 404)
    prefs = load(row[0]) if row[0] else {}
    current = get_notify_prefs(db, user_id)
    for k in DEFAULT_NOTIFY_PREFS:
        if k in updates:
            need(isinstance(updates[k], bool), "通知开关格式无效", 422)
            current[k] = updates[k]
    prefs["notify"] = current
    db.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), user_id))
    return current


def notify(db, pid, sender, recipients, kind, cid=None, msg="", due=0, chat=None):
    pref_key = NOTIFY_KEYS.get(kind)
    for other in set(recipients):
        if kind == "edited":
            prior = db.execute(
                "SELECT id FROM inbox WHERE user=? AND sender=? AND pid=? AND kind='edited' AND seen=0 AND archived=0 AND created>?",
                (other, sender, pid, now() - 300000),
            ).fetchone()
            if prior:
                db.execute("UPDATE inbox SET created=? WHERE id=?", (now(), prior[0]))
                continue
        if not other or other == sender and kind != "reminder":
            continue
        row = db.execute(
            "SELECT prefs FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'", (other,)
        ).fetchone()
        if not row:
            continue
        if pref_key:
            uprefs = load(row[0]) if row[0] else {}
            nprefs = uprefs.get("notify") if isinstance(uprefs, dict) else None
            if isinstance(nprefs, dict) and nprefs.get(pref_key) is False:
                continue
        notice = uid()
        db.execute(
            "INSERT INTO inbox(id,user,pid,cid,sender,kind,created,due,msg) VALUES(?,?,?,?,?,?,?,?,?)",
            (notice, other, pid, cid, sender, kind, now(), due, msg),
        )
        if chat:
            db.execute("INSERT INTO job_notices VALUES(?,?)", (notice, chat))


def inbox(s):
    if s.u.public:
        return []
    rows = s.db.execute(
        """SELECT * FROM inbox WHERE user=? AND due<=? ORDER BY MAX(due,created) DESC LIMIT 250""",
        (s.u.id, now()),
    )
    out = []
    visible = {}
    for r in rows:
        agent_chat = None
        if r["kind"] == "agent":
            ref = s.db.execute(
                "SELECT c.id FROM job_notices n JOIN chats c ON n.chat=c.id WHERE n.notice=? AND c.user=?",
                (r["id"], s.u.id),
            ).fetchone()
            if ref:
                agent_chat = ref[0]
        if r["pid"]:
            if not s.role(r["pid"]) or s.hidden(r["pid"]):
                continue
        elif not agent_chat:
            continue
        body = r["msg"]
        if r["cid"]:
            c = s.db.execute(
                "SELECT body,bid FROM discussion WHERE id=? AND pid=?", (r["cid"], r["pid"])
            ).fetchone()
            if not c:
                continue
            if c["bid"]:
                pid = r["pid"]
                if pid not in visible:
                    visible[pid] = {b["id"] for b in project_page(s, raw(s.db, "pages", pid))["blocks"]}
                if c["bid"] not in visible[pid]:
                    continue
            body = c[0][:160]
        entry = dict(r) | dict(name=who(s.db, r["sender"]) if r["sender"] else "自动任务", msg=body)
        if agent_chat:
            entry["chat"] = agent_chat
        out.append(entry)
    return out


def discussion(s, pid):
    need(s.role(pid))
    db = s.db
    data = []
    original = raw(db, "pages", pid)
    visible = {b["id"]: b for b in project_page(s, copy.deepcopy(original))["blocks"]}
    blocks = {b["id"]: b for b in original["blocks"]}
    skip = set()
    profiles = {}
    for r in db.execute(
        "SELECT d.*,p.link,a.cid anchored,a.pos FROM discussion d LEFT JOIN public_discussions p ON d.id=p.cid LEFT JOIN anchors a ON a.cid=d.id WHERE d.pid=? ORDER BY d.rowid",
        (pid,),
    ):
        if s.u.public and r["link"] != s.u.share:
            continue
        if r["bid"] and r["bid"] not in visible or r["parent"] in skip:
            skip.add(r["id"])
            continue
        reacts = load(r["reactions"])
        proposal = load(r["proposal"])
        if proposal:
            proposal.pop("before", None)
        entry = dict(r)
        entry.pop("anchored")
        entry.pop("pos")
        if r["quote"] and r["bid"]:
            entry["offset"] = position(visible[r["bid"]], r, blocks.get(r["bid"]))
            if entry["offset"] is None and MARK in visible[r["bid"]].get("html", ""):
                entry["quote"] = "受保护的内容"
                proposal = None
        if s.u.public and r["author"] != s.u.id:
            entry["author"] = digest(s.u.share + "|" + r["author"])[:24]
        author = r["author"]
        if author not in profiles:
            profile = db.execute(
                "SELECT name,kind,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE id=?",
                (author,),
            ).fetchone()
            if profile and profile["kind"] == "anonymous":
                profiles[author] = (profile["name"], guest_key(author))
            elif s.u.public:
                profiles[author] = ("协作者·" + entry["author"][:3], "collaborator")
            elif profile:
                profiles[author] = (profile["name"], profile["portrait"] or "")
            else:
                profiles[author] = ("已移除用户", "")
        label, picture = profiles[author]
        entry["published"] = bool(entry.pop("link", None))
        data.append(
            entry
            | dict(
                name=label,
                portrait=picture,
                proposal=proposal,
                reactions={k: dict(count=len(users), mine=s.u.id in users) for k, users in reacts.items()},
            )
        )
    watch = db.execute("SELECT mode FROM watch WHERE pid=? AND user=?", (pid, s.u.id)).fetchone()
    people = []
    if not s.u.public:
        for row in db.execute(
            "SELECT id,name,json_extract(prefs,'$.portrait') AS portrait FROM users WHERE disabled=0 AND kind!='anonymous'"
        ):
            if row["id"] == s.u.id:
                continue
            if Scope(db, account(db, row["id"]), s).role(pid):
                people.append(dict(row))
    return dict(items=data, watch=watch[0] if watch else "mentions", people=people)


def comments(s, cmd, m):
    pid = m.get("page")
    db, u = s.db, s.u
    if cmd == "inbox":
        need(not u.public)
        if m.get("archiveRead"):
            db.execute("UPDATE inbox SET archived=1 WHERE user=? AND seen=1 AND archived=0", (u.id,))
        elif m.get("id"):
            field = "archived" if m.get("archive") is not None else "seen"
            val = bool(m.get("archive")) if field == "archived" else m.get("seen") is not False
            if m["id"] == "all" and field == "seen":
                db.execute("UPDATE inbox SET seen=1 WHERE user=? AND due<=?", (u.id, now()))
            else:
                db.execute("UPDATE inbox SET " + field + "=? WHERE user=? AND id=?", (val, u.id, m["id"]))
        return {"inbox": inbox(s)}
    if cmd == "discussion":
        return discussion(s, pid)
    need(s.role(pid))
    if cmd == "watch":
        mode = m.get("mode")
        need(not u.public and mode in ("all", "comments", "mentions", "off"))
        db.execute("INSERT OR REPLACE INTO watch VALUES(?,?,?)", (pid, u.id, mode))
        return {}
    if cmd == "reminder":
        need(not u.public and type(m.get("due")) == int and now() <= m["due"] < 253402300799000)
        notify(db, pid, u.id, [u.id], "reminder", msg=text(m.get("text"), 500), due=m["due"])
        return {}
    need(s.role(pid) >= COMMENT)
    if cmd == "comment":
        bid = m.get("block") or None
        quote = text(m.get("quote", ""), 6000, True)
        parent = m.get("parent") or None
        body = text(m.get("body"), 6000)
        proposal = None
        link = u.share if u.public else None
        if parent:
            origin = db.execute("SELECT link FROM public_discussions WHERE cid=?", (parent,)).fetchone()
            need(not u.public or origin and origin[0] == u.share)
            link = origin[0] if origin else None
            root = db.execute(
                "SELECT * FROM discussion WHERE id=? AND pid=? AND parent IS NULL", (parent, pid)
            ).fetchone()
            need(root and not root["resolved"], "讨论已结束", 409)
            bid = root["bid"]
        if bid:
            p = project_page(s, raw(db, "pages", pid))
            b = next((b for b in p["blocks"] if b["id"] == bid), None)
            need(b)
            if quote:
                need(quote in text_of(b.get("html", "")), "选区已更新，请重新选择", 409)
            if "replacement" in m:
                need(quote and not parent, "请先选中要修改的文字", 422)
                proposal = dict(
                    text=text(m["replacement"], 6000, True), before=digest(b["html"]), status="pending"
                )
        else:
            need(not quote and "replacement" not in m)
        cid = uid()
        db.execute(
            "INSERT INTO discussion(id,pid,author,bid,quote,body,created,updated,parent,proposal) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (cid, pid, u.id, bid, quote, body, now(), now(), parent, dump(proposal) if proposal else None),
        )
        if quote:
            create_anchor(db, cid, pid, bid, quote, m.get("offset"), b)
        if link:
            db.execute("INSERT INTO public_discussions VALUES(?,?)", (cid, link))
        mentions = set()
        if not u.public:
            taken = []
            people_sorted = sorted(discussion(s, pid)["people"], key=lambda r: len(r["name"]), reverse=True)
            for r in people_sorted:
                name = r["name"]
                if not name:
                    continue
                pat = re.compile(r"(?<![A-Za-z0-9._%+-])@" + re.escape(name))
                for match in pat.finditer(body):
                    a, b_end = match.span()
                    if any(a < end and start < b_end for start, end in taken):
                        continue
                    taken.append((a, b_end))
                    mentions.add(r["id"])
                    break
        watchers = {
            r[0]
            for r in db.execute("SELECT user FROM watch WHERE pid=? AND mode IN ('all','comments')", (pid,))
        }
        owner = s.pages[pid]["owner"]
        if not db.execute(
            "SELECT 1 FROM watch WHERE pid=? AND user=? AND mode='off'", (pid, owner)
        ).fetchone():
            watchers.add(owner)
        replies = set()
        if parent:
            replies.update(
                r[0]
                for r in db.execute("SELECT author FROM discussion WHERE id=? OR parent=?", (parent, parent))
            )
        notify(db, pid, u.id, mentions, "mention", cid)
        notify(db, pid, u.id, replies - mentions, "reply", cid)
        notify(db, pid, u.id, watchers - mentions - replies, "suggestion" if proposal else "comment", cid)
        return {"id": cid}
    if cmd == "review":
        return review(s, pid, m)
    cid = m.get("id")
    c = db.execute("SELECT * FROM discussion WHERE id=? AND pid=?", (cid, pid)).fetchone()
    need(c and any(x["id"] == cid for x in discussion(s, pid)["items"]))
    if cmd == "reaction":
        emoji = text(m.get("emoji"), 10)
        need(emoji in ("👍", "❤️", "🎉", "👀", "👏", "😊", "✅"))
        items = load(c["reactions"])
        users = items.setdefault(emoji, [])
        if u.id in users:
            users.remove(u.id)
        else:
            users.append(u.id)
        if not users:
            del items[emoji]
        db.execute("UPDATE discussion SET reactions=? WHERE id=?", (dump(items), cid))
    elif cmd == "edit-comment":
        need(c["author"] == u.id)
        db.execute("UPDATE discussion SET body=?,updated=? WHERE id=?", (text(m.get("body"), 6000), now(), cid))
    elif cmd == "delete-comment":
        need(s.role(pid) == FULL or c["author"] == u.id)
        if s.role(pid) != FULL and db.execute("SELECT 1 FROM discussion WHERE parent=?", (cid,)).fetchone():
            db.execute("UPDATE discussion SET body='评论已删除',quote='',proposal=NULL WHERE id=?", (cid,))
            db.execute("DELETE FROM anchors WHERE cid=?", (cid,))
        else:
            db.execute(
                "DELETE FROM inbox WHERE cid IN (SELECT id FROM discussion WHERE id=? OR parent=?)",
                (cid, cid),
            )
            db.execute(
                "DELETE FROM public_discussions WHERE cid IN (SELECT id FROM discussion WHERE id=? OR parent=?)",
                (cid, cid),
            )
            db.execute("DELETE FROM discussion WHERE id=? OR parent=?", (cid, cid))
    elif cmd == "resolve":
        need(c["author"] == u.id or s.can_write(pid) and not u.public)
        db.execute("UPDATE discussion SET resolved=? WHERE id=?", (bool(m.get("done", True)), cid))
    else:
        need(False, "不支持的操作", 422)
    return {}


def notify_edits(previous, pages, before):
    """Only notify people who can open the page after this transaction."""
    from .workspace import columns

    pattern = re.compile(r'<span\b[^>]*\bdata-person=["\']([a-f0-9]{24})["\']', re.I)

    def mentions(p):
        return {tag for b in p.get("blocks", []) for tag in pattern.findall(b.get("html", ""))}

    db = previous.db
    current = None
    for pid, page in pages.items():
        if not page:
            continue
        old = before.get(pid, {})
        if pid in previous.pages:
            followers = [
                x[0] for x in db.execute("SELECT user FROM watch WHERE pid=? AND mode='all'", (pid,))
            ]
            if followers:
                notify(db, pid, previous.u.id, followers, "edited")
        if previous.u.public:
            continue
        added = mentions(page) - mentions(old)
        did = page.get("db")
        if not added and not (did and old.get("props") != page.get("props")):
            continue
        if current is None:
            current = Scope(db, previous.u)
        if current.hidden(pid):
            continue
        ref = {}
        if did:
            for key, col in columns(current, did).items():
                if col["type"] != "person":
                    continue
                for person in set(page["props"].get(key) or []) - set(old.get("props", {}).get(key) or []):
                    ref.setdefault(person, set()).add(key)
        for tag in sorted(added | ref.keys())[:80]:
            if tag == previous.u.id:
                continue
            row = db.execute(
                "SELECT id FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'", (tag,)
            ).fetchone()
            if not row:
                continue
            viewer = Scope(db, account(db, tag), current)
            if not viewer.role(pid):
                continue
            if tag in added:
                notify(db, pid, current.u.id, [tag], "mention", msg="在正文中提到了你")
            if tag in ref and any(viewer.column(did, k) for k in ref[tag]):
                notify(db, pid, current.u.id, [tag], "assigned", msg="此记录已分配给你")


def review(s, pid, m):
    from .rich import revise

    db, u = s.db, s.u
    ids = m.get("ids", [m.get("id")])
    need(s.can_write(pid) and not u.public)
    need(
        isinstance(ids, list)
        and 1 <= len(ids) <= 100
        and all(ident(i) for i in ids)
        and len(ids) == len(set(ids)),
        "请选择 1 至 100 条建议",
        422,
    )
    visible = {c["id"]: c for c in discussion(s, pid)["items"]}
    page = project_page(s, raw(db, "pages", pid))
    blocks = {b["id"]: b for b in page["blocks"]}
    changes = {}
    for cid in ids:
        need(cid in visible)
        c = db.execute("SELECT * FROM discussion WHERE id=? AND pid=?", (cid, pid)).fetchone()
        prop = load(c["proposal"])
        need(prop and prop["status"] == "pending", "该建议已处理", 409)
        if m.get("accept"):
            b = blocks.get(c["bid"])
            item = visible[cid]
            need(
                b and item.get("proposal") and item.get("offset") is not None,
                "原文已更新，无法直接接受建议",
                409,
            )
            changes.setdefault(c["bid"], []).append((c["quote"], prop["text"], item["offset"]))
        prop["status"] = "accepted" if m.get("accept") else "rejected"
        db.execute("UPDATE discussion SET proposal=?,resolved=1 WHERE id=?", (dump(prop), cid))
        notify(db, pid, u.id, [c["author"]], prop["status"], cid)
    if changes:
        for bid, items in changes.items():
            blocks[bid]["html"] = revise(blocks[bid]["html"], items)
        page["updated"] = now()
        save(
            s,
            dict(
                delta={"pages": {pid: page}},
                versions={"pages": {pid: s.pages[pid]["rev"]}},
                label="接受建议",
            ),
            strict=True,
        )
    return dict(count=len(ids))
