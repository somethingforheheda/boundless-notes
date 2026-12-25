"""Transactional per-record saves with access projections and versioned rich text."""

from __future__ import annotations

import copy
import re
import zlib

from notebook_api import make_page, referenced_nodes

from .anchors import update_anchors
from .core import (
    CONTENT,
    EDIT,
    FULL,
    access_changed,
    current,
    digest,
    dump,
    event,
    ident,
    load,
    meta,
    need,
    now,
    text,
)
from .inline_refs import project_refs, restore_refs
from .rich import merge
from .schema import cell, validate, validate_db, validate_page
from .sidebar import visible_layout

FIELDS = ("pages", "dbs")


def assets(obj):
    if isinstance(obj, dict):
        if isinstance(obj.get("asset"), str):
            yield obj["asset"]
        for v in obj.values():
            yield from assets(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from assets(v)


def raw(db, kind, key):
    assert kind in FIELDS
    row = db.execute("SELECT data FROM " + kind + " WHERE id=?", (key,)).fetchone()
    need(row)
    return load(row[0])


def historical(db, kind, key, rev):
    row = db.execute(
        "SELECT data FROM versions WHERE kind=? AND id=? AND rev=?", (kind, key, rev)
    ).fetchone()
    need(row and row[0], "历史版本不可用，请重新加载", 409)
    return load(zlib.decompress(row[0]))


def columns(scope, did):
    if not hasattr(scope, "cols"):
        scope.cols = {}
    if did not in scope.cols:
        data = raw(scope.db, "dbs", did)
        scope.cols[did] = {c["id"]: c for c in data["columns"]}
    return scope.cols[did]


def project_db(s, d):
    did = d["id"]
    need(s.db_role(did))
    if s.db_role(did) < FULL:
        d.pop("removed", None)
    d["columns"] = [c for c in d["columns"] if s.column(did, c["id"])]
    for k in ("order", "templates"):
        d[k] = [pid for pid in d[k] if s.role(pid)]
    if d.get("default") and not s.role(d["default"]):
        d.pop("default", None)
    for c in d["columns"]:
        if c.get("target") and not s.db_role(c["target"]):
            c.pop("target", None)
            c.pop("mirror", None)
        if c.get("type") == "person" and s.u.public:
            c.pop("options", None)
            c["options"] = []
    return d


def visible_block(s, b):
    if b["type"] == "database":
        return bool(s.db_role(b["db"]))
    if b["type"] in ("page", "link"):
        return bool(s.role(b["page"]))
    return True


def safe_view(v, blocked):
    def allowed(seq):
        return [
            {**f, "filters": allowed(f["filters"])} if "filters" in f else f
            for f in seq
            if f.get("col") not in blocked
        ]

    for k in ["filters", "sorts", "colors"]:
        if k in v:
            v[k] = allowed(v[k])
    for k in ["widths", "wrap", "calc"]:
        if k in v:
            v[k] = {i: j for i, j in v[k].items() if i not in blocked}
    for k in ["hidden", "columnOrder"]:
        if k in v:
            v[k] = [i for i in v[k] if i not in blocked]
    for k in ["group", "subGroup", "date", "freeze", "preview", "chartValue"]:
        if isinstance(v.get(k), str) and v[k] in blocked:
            v.pop(k, None)
            if k == "chartValue":
                v.pop("chartAgg", None)


def project_page(s, p):
    role = s.role(p["id"])
    need(role)
    if not s.role(p.get("parent")):
        p["parent"] = None
    if not s.can_write(p["id"]):
        p["locked"] = True
    if role < FULL or s.u.public:
        p.pop("comments", None)
    if did := p.get("db"):
        if not s.db_role(did):
            p["props"] = {}
            p.pop("db", None)
            p.pop("num", None)
        else:
            cols = columns(s, did)
            for k, v in list(p["props"].items()):
                typ = cols.get(k, {}).get("type")
                if not typ or not s.column(did, k) or typ == "person" and s.u.public:
                    p["props"].pop(k, None)
                elif typ == "relation":
                    p["props"][k] = [x for x in v if s.role(x)]
    p["blocks"] = [b for b in p["blocks"] if visible_block(s, b)]
    for b in p["blocks"]:
        project_refs(s, b)
        if b["type"] == "database":
            blocked = {k for k in columns(s, b["db"]) if not s.column(b["db"], k)}
            if blocked:
                for v in b["views"]:
                    safe_view(v, blocked)
    return p


def project(s, kind, data):
    return project_page(s, data) if kind == "pages" else project_db(s, data)


def snapshot(s, since=0, access=0):
    """The only browser sync interface. Never serve the legacy whole-workspace endpoints here."""
    db, u = s.db, s.u
    rev = current(db)
    full = not since or access != s.access or since > rev
    if full:
        since = 0
    info = load(db.execute("SELECT prefs FROM users WHERE id=?", (u.id,)).fetchone()[0])
    home = info.get("home")
    if not s.role(home) or s.hidden(home):
        home = next((k for k in s.pages if s.role(k) and not s.hidden(k)), None)
    data = dict(
        schema=1,
        name=meta(db, "name") if u.member else "无界笔记",
        pages={},
        dbs={},
        home=home,
        favorites=[k for k in info.get("favorites", []) if s.role(k)],
    )
    revisions = {"pages": {}, "dbs": {}}
    for kind, table, check in [("pages", s.pages, s.role), ("dbs", s.dbs, s.db_role)]:
        keys = [k for k, r in table.items() if r["rev"] > since and check(k)]
        for offset in range(0, len(keys), 400):
            batch = keys[offset : offset + 400]
            rows = {
                r["id"]: r
                for r in db.execute(
                    "SELECT id,data,rev FROM " + kind + " WHERE id IN (" + ",".join("?" * len(batch)) + ")",
                    batch,
                )
            }
            for key in batch:
                data[kind][key] = project(s, kind, load(rows[key]["data"]))
                revisions[kind][key] = rows[key]["rev"]
    out = dict(doc=data, rev=rev, access=s.access, full=full, versions=revisions)
    if full and not u.public:
        out["sidebar"] = visible_layout(s, info.get("sidebar"))
        out["outgoing"] = {pid: True for pid in s.outgoing if pid in data["pages"]}
        out["published"] = {pid: expiry for pid, expiry in s.published.items() if pid in data["pages"]}
    if data["pages"] or data["dbs"] or full:
        order = [k for k in s.pages if k in data["pages"]]
        if full:
            data["pages"] = {k: data["pages"][k] for k in order}
        out.update(
            aiBlocked={k: True for k in order if not s.ai_ok(k)}
            if not u.public and s.ai_restricted
            else {},
            records={k: True for k in order if s.pages[k]["dbid"]},
            roles={k: s.role(k) for k in order},
            areas={k: s.area(k) for k in order},
            owners={k: s.pages[k]["owner"] == u.id for k in order},
            dbRoles={k: s.db_role(k) for k in data["dbs"]},
            rules={k: s.rules[k] for k in data["dbs"] if s.db_role(k) == FULL and k in s.rules},
            schemaLocked={
                k: True
                for k in data["dbs"]
                if u.public or s.db_role(k) < EDIT or s.db_role(k) < FULL and k in s.rules
            },
            readOnly={
                k: [
                    c["id"]
                    for c in d["columns"]
                    if s.column(k, c["id"]) < CONTENT or c["type"] == "person" and u.public
                ]
                for k, d in data["dbs"].items()
            },
        )
    return out


def save_record(db, kind, key, d, rev, owner=None, space=None):
    value = dump(d)
    if kind == "pages":
        validate_page(d)
        db.execute(
            """INSERT INTO pages(id,parent,dbid,owner,space,trash,sort,rev,data) VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(sort),0)+1 FROM pages),?,?)
                   ON CONFLICT(id) DO UPDATE SET parent=excluded.parent,dbid=excluded.dbid,trash=excluded.trash,rev=excluded.rev,data=excluded.data""",
            (key, d.get("parent"), d.get("db"), owner, space, int(bool(d.get("trash"))), rev, value),
        )
        db.execute(
            "INSERT OR IGNORE INTO creators VALUES(?,?)",
            (key, db.execute("SELECT uid FROM events WHERE rev=?", (rev,)).fetchone()[0]),
        )
        db.execute("DELETE FROM refs WHERE pid=?", (key,))
        refs = set(assets(d))
        db.executemany("INSERT INTO refs VALUES(?,?)", [(key, a) for a in refs])
        db.executemany("INSERT INTO version_refs VALUES(?,?,?)", [(key, a, rev) for a in refs])
        db.executemany("UPDATE media SET stamp=0 WHERE asset=? AND user=?", [(a, owner) for a in refs])
    else:
        validate_db(d)
        db.execute(
            """INSERT INTO dbs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,data=excluded.data""",
            (key, d["page"], rev, value),
        )
    db.execute("INSERT INTO versions VALUES(?,?,?,?)", (kind, key, rev, zlib.compress(value.encode(), 3)))
    if rev % 20 == 0:
        db.execute(
            """DELETE FROM versions WHERE kind=? AND id=? AND rev NOT IN
            (SELECT rev FROM versions WHERE kind=? AND id=? ORDER BY rev DESC LIMIT 120)
            AND rev NOT IN (SELECT MAX(v.rev) FROM versions v JOIN events e ON e.rev=v.rev WHERE
                v.kind=? AND v.id=? AND stamp>? GROUP BY stamp/86400000)""",
            (kind, key, kind, key, kind, key, now() - 90 * 86400000),
        )
        if kind == "pages":
            db.execute(
                "DELETE FROM version_refs WHERE pid=? AND rev NOT IN (SELECT rev FROM versions WHERE kind='pages' AND id=?)",
                (key, key),
            )


def seed(db, u):
    a = make_page(
        "欢迎使用无界笔记",
        icon="🧭",
        markdown="在这里写下你的第一条笔记。\n\n## 和别人一起写\n点击右上角的「分享」，邀请协作者，或为这一页创建公开链接。\n\n## 试试 AI\n选中这段文字，使用 AI 校对、解释或重新组织内容。你可以在「设置 → AI 与模型」里添加自己的服务商。",
    )
    rev = event(db, u.id, "创建个人空间")
    save_record(db, "pages", a["id"], a, rev, u.id)
    access_changed(db)


def can_download(s, asset):
    if not isinstance(asset, str) or not re.fullmatch("[a-f0-9]{64}", asset):
        return False
    for (pid,) in s.db.execute("SELECT pid FROM refs WHERE asset=?", (asset,)):
        if s.role(pid) and asset in assets(project_page(s, raw(s.db, "pages", pid))):
            return True
    if not s.u.public:
        for (pid,) in s.db.execute("SELECT DISTINCT pid FROM version_refs WHERE asset=?", (asset,)):
            if s.role(pid) == FULL and s.pages[pid]["owner"] == s.u.id:
                return True
    # Uploads are readable by their creator until linked, then follow page ACLs.
    return bool(
        s.db.execute(
            "SELECT 1 FROM media WHERE user=? AND asset=? AND stamp>?", (s.u.id, asset, now() - 86400000)
        ).fetchone()
    )


def keep_hidden(original, visible, new, key=lambda x: x):
    """Preserve invisible items at their previous neighbours, including hidden children and rows."""
    known = set(map(key, visible))
    incoming = set(map(key, new))
    for i, item in enumerate(original):
        k = key(item)
        if k in known:
            continue
        need(k not in incoming, "存在无权限的引用", 403)
        new.insert(min(i, len(new)), item)
    return new


def overlay(s, kind, old, view, new, creating):
    pid = new["id"]
    if kind == "dbs":
        did = pid
        need(new["page"] == old["page"])
        role = s.db_role(did)
        need(role >= CONTENT)
        changed = {k for k in set(new) | set(view) if view.get(k) != new.get(k)}
        hidden = len(view["columns"]) != len(old["columns"])
        if role < EDIT or s.u.public:
            need(changed <= set(("seq", "order")))
            need(new["seq"] >= old["seq"] and new["seq"] <= old["seq"] + len(creating["pages"]))
        if role < FULL and old.get("locked"):
            need(False, "数据库已锁定")
        if hidden or role < FULL and s.rules.get(did):
            need("columns" not in changed, "此数据库包含受保护属性")
        for k in ("order", "templates"):
            keep_hidden(old[k], view[k], new[k])
        for k in set(old) | set(view):
            if k not in changed and k in old:
                new[k] = old[k]
        return new
    role = s.role(pid)
    if (
        role == CONTENT
        and not old.get("db")
        and not changed_attrs(view, new, (set(view) | set(new)) - {"updated"})
    ):
        return old
    need(s.can_write(pid))
    if old.get("parent") != view.get("parent"):
        need(not new.get("parent"))
        new["parent"] = old["parent"]
    if old.get("parent") != new.get("parent"):
        need(not s.u.public and (role == FULL or bool(old.get("db"))))
    if role < FULL:
        need(not new.get("locked") or new.get("locked") == old.get("locked"))
        if old.get("locked"):
            need(False, "页面已锁定")
        if new.get("trash") != old.get("trash"):
            need(old.get("db") and not s.u.public)
        need(new.get("comments") == view.get("comments"))
        if "comments" in old:
            new["comments"] = old["comments"]
    if s.u.public:
        need(
            not changed_attrs(
                old,
                new,
                [
                    "template",
                    "database",
                    "trash",
                    "parent",
                    "locked",
                    "icon",
                    "cover",
                    "font",
                    "full",
                    "small",
                    "num",
                    "created",
                ],
            ),
            "匿名访客仅可修改页面内容",
        )
    if did := old.get("db"):
        if not s.db_role(did):
            need(not new.get("props") and not new.get("db"))
            new.update(db=did, props=old["props"])
            if "num" in old:
                new["num"] = old["num"]
        else:
            for k in set(old["props"]) | set(new["props"]):
                if view["props"].get(k) == new["props"].get(k):
                    if k in old["props"]:
                        new["props"][k] = old["props"][k]
                    continue
                need(s.column(did, k) >= CONTENT, "属性不可修改")
                if s.u.public:
                    need(columns(s, did).get(k, {}).get("type") != "person")
                if columns(s, did).get(k, {}).get("type") == "relation":
                    need(isinstance(new["props"].get(k, []), list), "关联记录格式无效", 422)
                    restored = keep_hidden(
                        old["props"].get(k, []), view["props"].get(k, []), new["props"].get(k, [])
                    )
                    if restored:
                        new["props"][k] = restored
    need(old.get("db") == new.get("db"))
    originals = {b["id"]: b for b in old["blocks"]}
    displayed = {b["id"]: b for b in view["blocks"]}
    for i, b in enumerate(new["blocks"]):
        before = displayed.get(b["id"])
        if before == b:
            new["blocks"][i] = originals[b["id"]]
        elif b["type"] == "database" and b["db"] not in creating["dbs"]:
            need(
                not s.u.public
                and s.db_role(b["db"]) >= EDIT
                and (s.db_role(b["db"]) == FULL or not s.rules.get(b["db"]))
            )
        elif b["type"] in ("page", "link"):
            need(not s.u.public and (s.role(b["page"]) or b["page"] in creating["pages"]))
        if before != b:
            restore_refs(s, originals.get(b["id"], {}), before or {}, b)
    remaining = {b["id"] for b in new["blocks"]}
    for bid in displayed.keys() - remaining:
        restore_refs(s, originals[bid], displayed[bid], {})
    if role < EDIT or s.u.public:
        for typ in ["database", "page", "link"]:
            need(
                [b for b in view["blocks"] if b["type"] == typ]
                == [b for b in new["blocks"] if b["type"] == typ]
            )
    keep_hidden(old["blocks"], view["blocks"], new["blocks"], lambda b: b["id"])
    return new


def changed_attrs(a, b, keys):
    return any(a.get(k) != b.get(k) for k in keys)


def pinned_pages(db):
    for r in db.execute("SELECT prefs FROM users WHERE disabled=0"):
        prefs = load(r[0], {})
        yield prefs.get("home")
        yield from prefs.get("favorites", [])
    for r in db.execute(
        """SELECT pid FROM links WHERE expires>?
           UNION SELECT a.pid FROM acl a WHERE a.role>0 AND (
               a.subject='members'
               OR EXISTS (SELECT 1 FROM users u WHERE u.id=a.subject AND u.disabled=0 AND u.kind!='anonymous')
               OR EXISTS (SELECT 1 FROM spaces s WHERE s.id=a.subject)
           )
           UNION SELECT pid FROM invites WHERE expires>?""",
        (now(), now()),
    ):
        yield r[0]


def keep_referenced(s, before, pending):
    """Recheck block cascades against the whole workspace, including hidden inbound links."""
    db = s.db
    pages, dbs = pending["pages"], pending["dbs"]
    if not any(v and v.get("trash") for group in (pages, dbs) for v in group.values()):
        return False
    pp, dd, removed_from = set(), set(), {}
    for pid, old in before.items():
        new = pages.get(pid)
        if not new or new.get("trash"):
            continue
        remaining = {b["id"] for b in new["blocks"]}
        remaining_pages = {b["page"] for b in new["blocks"] if b["type"] == "page" and b.get("page")}
        for b in old["blocks"]:
            if b["id"] in remaining or b.get("linked"):
                continue
            if b["type"] == "page" and (pages.get(b["page"]) or {}).get("trash"):
                pp.add(b["page"])
                if b["page"] not in remaining_pages:
                    removed_from[b["page"]] = pid
            if b["type"] == "database" and (dbs.get(b["db"]) or {}).get("trash"):
                dd.add(b["db"])
    if not pp and not dd:
        return False
    all_pages = {k: load(v) for k, v in db.execute("SELECT id,data FROM pages")}
    all_dbs = {k: load(v) for k, v in db.execute("SELECT id,data FROM dbs")}
    for key, v in pages.items():
        if v and key not in pp and v.get("db") not in dd:
            all_pages[key] = v
        if v is None:
            all_pages.pop(key, None)
    for key, v in dbs.items():
        if v and key not in dd:
            all_dbs[key] = v
        if v is None:
            all_dbs.pop(key, None)
    protected = referenced_nodes(all_pages, all_dbs, pp, dd, pinned_pages(db))
    detached = False
    for kind, key in protected:
        if kind == "page":
            pages[key].pop("trash", None)
            pages[key].pop("removedAt", None)
            if (
                removed_from.get(key)
                and pages[key].get("parent") == removed_from[key]
                and not pages[key].get("db")
                and s.u.member
                and s.role(key) == FULL
            ):
                pages[key]["parent"] = None
                detached = True
        else:
            d = dbs[key]
            stamp = d.pop("trash")
            d.pop("removed", None)
            for p in pages.values():
                if p and p.get("db") == key and p.get("trash") == stamp:
                    p.pop("trash")
    return detached


def save(s, m, *, strict=False):
    db, u = s.db, s.u
    validate(m)
    changes = m.get("delta", {})
    vs = m.get("versions", {})
    need(
        isinstance(changes, dict)
        and isinstance(vs, dict)
        and set(changes) <= set(("name", "home", "favorites", "page_order", *FIELDS)),
        "提交格式无效",
        422,
    )
    rid = m.get("request")
    if rid:
        need(ident(rid))
        fingerprint = digest(dump(m))
        receipt = db.execute("SELECT * FROM receipts WHERE uid=? AND request=?", (u.id, rid)).fetchone()
        if receipt:
            need(fingerprint == receipt["fingerprint"], "操作标识已使用", 409)
            return load(receipt["result"]) | {"duplicate": True}
    need(
        all(isinstance(changes.get(k, {}), dict) and isinstance(vs.get(k, {}), dict) for k in FIELDS),
        "提交格式无效",
        422,
    )
    tables = {"pages": s.pages, "dbs": s.dbs}
    creating = {k: set(changes.get(k, {})) - tables[k].keys() for k in FIELDS}
    pending = {k: {} for k in FIELDS}
    policy = False
    before = {}
    # Make changes against exactly the projection this user was allowed to see.
    for kind in FIELDS:
        for key, d in changes.get(kind, {}).items():
            need(ident(key))
            exists = key in tables[kind]
            if exists:
                need(s.role(key) if kind == "pages" else s.db_role(key))
            if d is None:
                need(exists and not u.public)
                need(
                    vs.get(kind, {}).get(key) == tables[kind][key]["rev"],
                    "内容已有更新，请重新确认删除",
                    409,
                )
                if kind == "pages":
                    dbid = s.pages[key]["dbid"]
                    purging_parent_db = (
                        bool(dbid)
                        and dbid in changes.get("dbs", {})
                        and changes["dbs"][dbid] is None
                        and s.db_role(dbid) == FULL
                    )
                    need(
                        (s.pages[key]["owner"] == u.id or purging_parent_db) and s.hidden(key),
                        "请先放入回收站",
                    )
                else:
                    need(
                        s.db_role(key) == FULL
                        and raw(db, kind, key).get("trash")
                        or s.db_role(key) == FULL
                        and s.dbs[key]["page"] in changes.get("pages", {})
                        and not changes["pages"][s.dbs[key]["page"]]
                    )
                pending[kind][key] = None
                policy = True
                continue
            need(isinstance(d, dict) and d.get("id") == key, "ID 不匹配", 422)
            if not exists:
                need(not vs.get(kind, {}).get(key), "内容已被移除", 409)
                need(
                    not db.execute("SELECT 1 FROM versions WHERE kind=? AND id=?", (kind, key)).fetchone(),
                    "无法重用已删除的 ID",
                    409,
                )
                if kind == "pages" and d.get("trash"):
                    policy = True
            else:
                base = vs.get(kind, {}).get(key)
                cur = tables[kind][key]["rev"]
                need(type(base) == int, "请刷新后再试", 409)
                old = raw(db, kind, key)
                if kind == "pages":
                    before[key] = old
                view = project(s, kind, copy.deepcopy(old))
                if base != cur:
                    need(not strict, "内容已变化，请重新预览", 409)
                    previous = project(s, kind, historical(db, kind, key, base))
                    d = merge(previous, d, view)
                if kind == "pages":
                    validate_page(d)
                else:
                    validate_db(d)
                d = overlay(s, kind, old, view, d, creating)
                if kind == "pages":
                    if changed_attrs(d, old, ["parent", "trash", "db"]):
                        policy = True
                    if d.get("db") in s.rules:
                        field = s.rules[d["db"]].get("person")
                        if field and d["props"].get(field) != old["props"].get(field):
                            policy = True
                if d == old:
                    continue
            if kind == "pages":
                validate_page(d)
            else:
                validate_db(d)
            pending[kind][key] = d
    if keep_referenced(s, before, pending):
        policy = True
    parents = {i: r["parent"] for i, r in s.pages.items()}
    for key, d in pending["pages"].items():
        if d is None:
            parents.pop(key, None)
        else:
            parents[key] = d.get("parent")

    def page_db(k):
        if k in pending["pages"]:
            return (pending["pages"][k] or {}).get("db")
        if k in s.pages:
            return s.pages[k]["dbid"]

    def database(k):
        if k in pending["dbs"]:
            return pending["dbs"][k]
        return raw(db, "dbs", k) if k in s.dbs else None

    for did, d in pending["dbs"].items():
        if d is None:
            need(not any(page_db(k) == did for k in parents), "请同时处理数据库记录", 422)
            continue
        if did in creating["dbs"]:
            need(not u.public and (d["page"] in creating["pages"] or s.role(d["page"]) >= EDIT))
        need(d["page"] in parents)
        for k in d["order"] + d["templates"]:
            need(page_db(k) == did, "记录所属数据库不正确", 422)
        if did in s.dbs:
            old = raw(db, "dbs", did)
            for k in set(old["order"] + old["templates"]) - set(d["order"] + d["templates"]):
                need(
                    k not in parents or (pending["pages"].get(k) or {}).get("trash"),
                    "不能直接移除记录",
                    422,
                )
            # Allocate a unique sequential record number even after simultaneous inserts.
            seq = old["seq"]
            for record in d["order"]:
                if record in creating["pages"]:
                    seq += 1
                    pending["pages"][record]["num"] = seq
            d["seq"] = max(seq, d["seq"])
            if d["columns"] != old["columns"]:
                policy = True
                types = {c["id"]: c["type"] for c in d["columns"]}
                rule = s.rules.get(did, {})
                if rule.get("person") and rule["person"] != "@creator":
                    need(types.get(rule["person"]) == "person", "需要先解除人员权限规则", 409)
                need(set(rule.get("columns", {})) <= types.keys(), "需要先解除列权限规则", 409)
                previous = {c["id"]: c["type"] for c in old["columns"]}
                changed = [
                    c for c in d["columns"] if c["id"] in previous and previous[c["id"]] != c["type"]
                ]
                if changed:
                    for row, body in db.execute("SELECT id,data FROM pages WHERE dbid=?", (did,)):
                        p = pending["pages"].get(row) if row in pending["pages"] else load(body)
                        if p:
                            for col in changed:
                                cell(col, p["props"].get(col["id"]))
        need(not list(assets(d)), "附件应放在实际页面或记录中", 422)
    for key, d in pending["pages"].items():
        if d is None:
            need(key not in parents.values(), "请同时处理所有子页面", 422)
            continue
        parent = d.get("parent")
        new = key in creating["pages"]
        old = raw(db, "pages", key) if not new else {}
        prev_assets = set(assets(old))
        for asset in set(assets(d)) - prev_assets:
            need(re.fullmatch("[a-f0-9]{64}", asset) and can_download(s, asset), "没有此附件的使用权限")
            if u.public:
                need(s.link["uploads"])
        if new or parent != old.get("parent"):
            if not parent:
                need(u.member and not d.get("db"))
            else:
                need(parent in parents)
                if parent not in creating["pages"]:
                    need(s.role(parent) >= (CONTENT if d.get("db") else EDIT))
                seen = {key}
                dest = parent
                while dest:
                    need(dest not in seen and len(seen) < 128 and dest in parents, "页面循环嵌套", 422)
                    seen.add(dest)
                    dest = parents[dest]
            if u.public:
                need(new and d.get("db") and s.link["records"] and not d.get("template"))
            if new and not u.member:
                need(not d.get("comments") and not d.get("trash") and not d.get("locked"))
        if did := d.get("db"):
            data = database(did)
            need(data and (parent == data["page"] or page_db(parent) == did))
            if new:
                need(did in creating["dbs"] or s.db_role(did) >= CONTENT)
                need(key in data["order"] + data["templates"], "记录缺少数据库索引", 422)
                need(
                    not d.get("template")
                    or did in creating["dbs"]
                    or s.db_role(did) >= EDIT
                    and not u.public
                )
            for k, v in d["props"].items():
                if not new and old["props"].get(k) == v:
                    continue
                col = next((c for c in data["columns"] if c["id"] == k), None)
                need(col and s.column(did, k) >= CONTENT, "没有权限修改这个字段")
                cell(col, v)
                if col["type"] == "person":
                    need(
                        not u.public
                        and isinstance(v, list)
                        and all(
                            ident(i)
                            and db.execute(
                                "SELECT 1 FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'", (i,)
                            ).fetchone()
                            for i in v
                        )
                    )
                if col["type"] == "relation":
                    need(
                        isinstance(v, list)
                        and all(
                            ident(i)
                            and (
                                i in old.get("props", {}).get(k, [])
                                or (s.role(i) or i in creating["pages"])
                                and page_db(i) == col.get("target")
                            )
                            for i in v
                        )
                    )
            if new and did in s.rules and s.db_role(did) < FULL and s.rules[did].get("onlyAssigned"):
                field = s.rules[did].get("person")
                if field:
                    need(not u.public, "此数据库只允许有负责人的记录")
                    if field != "@creator":
                        d["props"][field] = [u.id]
        if new:
            for b in d["blocks"]:
                restore_refs(s, {}, {}, b)
                if u.public:
                    need(b["type"] not in ("database", "page", "link"))
                if b["type"] == "database":
                    need(b["db"] in creating["dbs"] or s.db_role(b["db"]))
                if b["type"] in ("page", "link"):
                    need(b["page"] in creating["pages"] or s.role(b["page"]))
    label = text(m.get("label", "编辑"), 500, True)
    rev = event(db, u.id, label)
    for kind in FIELDS:
        for k, d in pending[kind].items():
            if d is None:
                db.execute("DELETE FROM " + kind + " WHERE id=?", (k,))
                if kind == "pages":
                    for table in (
                        "refs",
                        "version_refs",
                        "creators",
                        "ai_private",
                        "acl",
                        "links",
                        "invites",
                        "watch",
                        "discussion",
                        "requests",
                        "inbox",
                    ):
                        db.execute("DELETE FROM " + table + " WHERE pid=?", (k,))
                else:
                    db.execute("DELETE FROM rules WHERE dbid=?", (k,))
                db.execute("DELETE FROM versions WHERE kind=? AND id=?", (kind, k))
                db.execute("INSERT INTO versions VALUES(?,?,?,NULL)", (kind, k, rev))
                continue
            owner = u.id
            if kind == "pages" and k in creating[kind]:
                parent = d.get("parent")
                while parent in creating["pages"]:
                    parent = parents[parent]
                if parent:
                    owner = s.pages[parent]["owner"]
            if kind == "pages" and k in before:
                update_anchors(db, k, before[k], d)
            save_record(db, kind, k, d, rev, owner)
    for d in pending["pages"].values():
        if d:
            db.executemany(
                "UPDATE media SET stamp=0 WHERE user=? AND asset=?", [(u.id, a) for a in set(assets(d))]
            )
    if "page_order" in changes and u.member:
        order = changes["page_order"]
        need(isinstance(order, list) and all(ident(k) for k in order))
        # Ignore the browser's incidental page_order when appending a record.
        old_roots = [
            k
            for k, r in s.pages.items()
            if r["owner"] == u.id and not r["parent"] and k in parents and not parents[k]
        ]
        mine = set(old_roots)
        requested = [p for p in order if p in mine]
        if requested != old_roots and len(requested) == len(old_roots) and set(requested) == mine:
            db.executemany(
                "UPDATE pages SET sort=? WHERE id=? AND owner=? AND parent IS NULL",
                [(i, p, u.id) for i, p in enumerate(requested)],
            )
            policy = True
    if "name" in changes:
        need(u.admin)
        db.execute("UPDATE meta SET v=? WHERE k='name'", (text(changes["name"], 100),))
    if ("home" in changes or "favorites" in changes) and not u.public:
        prefs = load(db.execute("SELECT prefs FROM users WHERE id=?", (u.id,)).fetchone()[0])
        if "home" in changes:
            k = changes["home"]
            need(k is None or s.role(k) or k in creating["pages"])
            prefs["home"] = k
        if "favorites" in changes:
            need(isinstance(changes["favorites"], list))
            prefs["favorites"] = [k for k in changes["favorites"] if s.role(k) or k in creating["pages"]]
        db.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), u.id))
    if policy:
        access_changed(db)
    if pending["pages"]:
        from .social import notify_edits

        notify_edits(s, pending["pages"], before)
    result = dict(rev=rev)
    if rid:
        db.execute("INSERT INTO receipts VALUES(?,?,?,?)", (u.id, rid, fingerprint, dump(result)))
        db.execute(
            "DELETE FROM receipts WHERE uid=? AND rowid NOT IN (SELECT rowid FROM receipts WHERE uid=? ORDER BY rowid DESC LIMIT 512)",
            (u.id, u.id),
        )
    return result


def history(s, pid, rev=None, limit=200):
    need(not s.u.public and s.role(pid) == FULL)
    if rev is not None:
        return project_page(s, historical(s.db, "pages", pid, rev))
    return [
        dict(r)
        for r in s.db.execute(
            """SELECT v.rev,e.label,e.stamp,u.name FROM versions v JOIN events e ON e.rev=v.rev
        LEFT JOIN users u ON u.id=e.uid WHERE v.id=? AND v.kind='pages' ORDER BY v.rev DESC LIMIT ?""",
            (pid, limit),
        )
    ]


def block_last_edit(s, pid, bid):
    """Return a block's edit only when the retained snapshots show the change."""
    need(not s.u.public and s.role(pid) == FULL)
    need(ident(bid), "区块标识无效", 422)
    revisions = s.db.execute(
        """SELECT v.rev,v.data,e.stamp,u.name FROM versions v JOIN events e ON e.rev=v.rev
           LEFT JOIN users u ON u.id=e.uid WHERE v.kind='pages' AND v.id=?
           ORDER BY v.rev DESC LIMIT 24""",
        (pid,),
    )
    edit = None
    page_rev = None
    remaining = 12 << 20
    for row in revisions:
        if row["data"] is None:
            return edit
        decoded = zlib.decompressobj()
        data = decoded.decompress(row["data"], remaining + 1)
        remaining -= len(data)
        if remaining < 0 or not decoded.eof:
            return None
        block = next((b for b in load(data)["blocks"] if b["id"] == bid), None)
        if edit is None:
            if block is None:
                return None
            selected = block
            page_rev = row["rev"]
        elif block != selected:
            return edit
        edit = dict(stamp=row["stamp"], name=row["name"], pageRev=page_rev)
    return None
