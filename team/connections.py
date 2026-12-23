"""Account-bound connections. Never reuse a browser session as a tool credential."""

from __future__ import annotations

from .access import Scope
from .core import audit, dump, ident, load, need, now, uid

SCHEMA = """
CREATE TABLE IF NOT EXISTS mcp_grants (
 id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL,
 token_hash TEXT UNIQUE, grant_json TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mcp_grant_user ON mcp_grants(user);
CREATE TRIGGER IF NOT EXISTS mcp_pat_delete AFTER DELETE ON apikeys BEGIN
 DELETE FROM mcp_grants WHERE token_hash=OLD.hash;
END;
"""
RIGHTS = ("read", "search", "create", "update", "delete", "upload")
WRITES = set(RIGHTS[2:])


def normalize(s, spec):
    need(isinstance(spec, dict), "授权范围无效", 422)
    rights = spec.get("rights", [])
    need(
        isinstance(rights, list) and "read" in rights and all(r in RIGHTS for r in rights),
        "请选择读取权限及需要的操作",
        422,
    )
    approval = spec.get("approval", "review")
    need(approval in ("ask", "review"), "请选择审批方式", 422)
    grant = {
        "rights": [r for r in RIGHTS if r in rights],
        "all": spec.get("all") is True,
        "children": spec.get("children") is True,
        "approval": approval,
    }
    for kind in ("pages", "dbs"):
        ids = spec.get(kind, [])
        need(isinstance(ids, list) and len(ids) <= 500 and all(ident(i) for i in ids), "授权目标无效", 422)
        grant[kind] = [] if grant["all"] else list(dict.fromkeys(ids))
    need(grant["all"] or grant["pages"] or grant["dbs"], "请至少选择一个页面或数据库", 422)
    for p in grant["pages"]:
        need(p in s.pages and s.ai_ok(p), "页面不可授权")
    for d in grant["dbs"]:
        need(d in s.dbs and s.db_role(d) and s.ai_ok(s.dbs[d]["page"]), "数据库不可授权")
    return grant


def create_grant(db, u, name, grant, client_id, token_hash=None):
    need(u.member)
    key = uid()
    spec = normalize(Scope(db, u), grant)
    db.execute(
        "INSERT INTO mcp_grants(id,user,name,client,token_hash,grant_json,created) VALUES(?,?,?,?,?,?,?)",
        (key, u.id, name[:120], client_id, token_hash, dump(spec), now()),
    )
    audit(db, u, "mcp-connect", key)
    return key


def valid_grant(db, u, id):
    return bool(
        u.member
        and db.execute(
            "SELECT 1 FROM mcp_grants WHERE id=? AND user=? AND token_hash IS NULL", (id, u.id)
        ).fetchone()
    )


def legacy(row):
    return {
        "id": "pat:" + row["hash"],
        "name": row["name"],
        "all": True,
        "children": True,
        "pages": [],
        "dbs": [],
        "approval": "review",
        "rights": list(RIGHTS if row["scope"] else RIGHTS[:2]),
    }


def policy(db, u, key, *, touch=False):
    if not u.member or not isinstance(key, str):
        return None
    if key.startswith("pat:"):
        row = db.execute(
            "SELECT * FROM apikeys WHERE hash=? AND user=? AND expires>?", (key[4:], u.id, now())
        ).fetchone()
        if not row:
            return None
        rec = db.execute(
            "SELECT id FROM mcp_grants WHERE token_hash=? AND user=?", (row["hash"], u.id)
        ).fetchone()
        if not rec:
            return legacy(row)
        key = rec[0]
    a = db.execute(
        """SELECT g.* FROM mcp_grants g LEFT JOIN apikeys k ON k.hash=g.token_hash AND k.user=g.user
                    WHERE g.id=? AND g.user=? AND (g.token_hash IS NULL OR k.expires>?)""",
        (key, u.id, now()),
    ).fetchone()
    if not a:
        return None
    if (
        not a["token_hash"]
        and not db.execute(
            "SELECT 1 FROM oauth_tokens WHERE connection=? AND user=? AND deadline>? AND used=0",
            (key, u.id, now()),
        ).fetchone()
    ):
        return None
    if touch and a["used"] < now() - 60000:
        db.execute("UPDATE mcp_grants SET used=? WHERE id=?", (now(), key))
    return load(a["grant_json"]) | {"id": key, "name": a["name"]}


def pat_policy(db, u, touch=False):
    need(u.sid.startswith("api:") and u.member)
    p = policy(db, u, "pat:" + u.sid.split(":", 2)[2], touch=touch)
    need(p, "授权已撤销", 401)
    return p


def disconnect(db, u, key):
    from .oauth import disconnect as revoke

    rec = db.execute("SELECT * FROM mcp_grants WHERE id=? AND user=?", (key, u.id)).fetchone()
    need(rec, "连接不存在", 404)
    if rec["token_hash"]:
        db.execute("DELETE FROM apikeys WHERE user=? AND hash=?", (u.id, rec["token_hash"]))
    else:
        revoke(db, key)
    db.execute("DELETE FROM mcp_grants WHERE id=? AND user=?", (key, u.id))
    audit(db, u, "mcp-disconnect", key)


def manage(site, s, cmd, m):
    from .tool_policy import activity, resolve

    u, db = s.u, s.db
    need(u.member and not u.sid.startswith("api:"))
    if cmd == "mcp-options":
        # Project only eligible titles, never page bodies, into the consent screen.
        items = []
        for kind in ("pages", "dbs"):
            for obj in db.execute(
                "SELECT id,json_extract(data,'$.title') AS title FROM "
                + kind
                + " WHERE COALESCE(json_extract(data,'$.trash'),0)=0"
            ):
                k = obj["id"]
                if kind == "pages":
                    if not s.ai_ok(k):
                        continue
                elif not (s.db_role(k) and s.ai_ok(s.dbs[k]["page"])):
                    continue
                items.append({"id": k, "kind": kind, "title": (obj["title"] or "未命名")[:150]})
        return {"items": items}
    if cmd == "mcp-review":
        return resolve(site, s, m.get("id"), m.get("decision"), lambda k: policy(db, u, k))
    if cmd == "mcp-disconnect":
        disconnect(db, u, m.get("id"))
        return {"ok": True}
    if cmd == "mcp-restrict":
        key = m.get("id")
        old = policy(db, u, key)
        need(old and old["id"] == key and not key.startswith("pat:"))
        new = normalize(s, m.get("grant"))
        need(
            set(new["rights"]) <= set(old["rights"])
            and (
                old["all"]
                or (
                    not new["all"]
                    and (not new["children"] or old["children"])
                    and all(set(new[k]) <= set(old[k]) for k in ("pages", "dbs"))
                )
            )
            and (old["approval"] == "review" or new["approval"] == "ask"),
            "扩大授权请重新连接",
            403,
        )
        db.execute("UPDATE mcp_grants SET grant_json=? WHERE id=? AND user=?", (dump(new), key, u.id))
        audit(db, u, "mcp-restrict", key)
        return {"ok": True}
    need(cmd == "mcp-connections", "未知操作", 404)
    grants = []
    for a in db.execute(
        """SELECT g.*,coalesce(k.expires,
        (SELECT max(deadline) FROM oauth_tokens t WHERE t.connection=g.id AND t.used=0),
        (SELECT max(expires) FROM oauth_codes c WHERE c.connection=g.id AND c.used=0)) AS expires FROM mcp_grants g LEFT JOIN apikeys k ON k.hash=g.token_hash
                           WHERE g.user=? ORDER BY g.created DESC""",
        (u.id,),
    ):
        grants.append(
            {
                "id": a["id"],
                "name": a["name"],
                "grant": load(a["grant_json"]),
                "used": a["used"],
                "created": a["created"],
                "kind": "pat" if a["token_hash"] else "oauth",
                "expires": a["expires"],
            }
        )
    keys = [
        {"id": a["hash"], "name": a["name"], "expires": a["expires"], "write": bool(a["scope"])}
        for a in db.execute(
            "SELECT * FROM apikeys WHERE user=? AND NOT EXISTS(SELECT 1 FROM mcp_grants WHERE token_hash=apikeys.hash)",
            (u.id,),
        )
    ]
    return {
        "connections": grants,
        "legacy": keys,
        "endpoint": site.origin + "/mcp" if site.remote_mcp else "",
        "activity": activity(site, s)["items"],
    }
