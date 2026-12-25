"""A non-login agent principal. All actions also require the invoking user's current rights."""

from .access import Scope, account
from .core import FULL, ident, load, need, now, uid

STALE = "代理配置或授权已变更，请重新选择代理"
DENIED = "所选来源不在此代理的授权范围内"


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY, agent TEXT NOT NULL, runner TEXT NOT NULL,
        started INTEGER NOT NULL, status TEXT NOT NULL, done INTEGER, chat TEXT, plan TEXT
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS runs_agent ON agent_runs(agent,started)")
    db.execute("CREATE INDEX IF NOT EXISTS runs_runner ON agent_runs(runner,started)")
    db.execute("CREATE INDEX IF NOT EXISTS runs_plan ON agent_runs(plan)")


def authorize(db, u, key):
    need(u.member and ident(key))
    row = db.execute(
        """SELECT a.* FROM agents a JOIN users u ON u.id=a.user
           WHERE a.id=? AND u.disabled=0 AND u.kind IN ('owner','admin','member')""",
        (key,),
    ).fetchone()
    need(row)
    cfg = load(row["settings"])
    need(row["user"] == u.id or u.id in cfg.get("members", []))
    return row, cfg


def policy(s, row, cfg):
    """Explicit grants never elevate the runner or disclose unavailable source ids."""
    owner = row["user"] == s.u.id
    fixed = cfg.get("fixed", False)
    edit = cfg.get("allowEdits", True)
    editors = cfg.get("editors", [] if fixed else cfg.get("members", []))
    view = {
        "subject": "agent:" + row["id"],
        "fixed": fixed,
        "allowEdits": edit and (owner or s.u.id in editors),
    }
    if fixed:
        grantor = s if owner else Scope(s.db, account(s.db, row["user"]), catalog=s)

        def allowed(pid):
            return s.ai_ok(pid) and grantor.ai_ok(pid) and grantor.role(pid) == FULL

        view["pages"] = [pid for pid in cfg["pages"] if allowed(pid)]
        view["dbs"] = [did for did in cfg["dbs"] if s.db_role(did) and allowed(s.dbs[did]["page"])]
    return view


def permits(s, grant, pid):
    return ident(pid) and s.ai_ok(pid) and (pid in grant["pages"] or s.pages[pid]["dbid"] in grant["dbs"])


def bind(s, row, cfg, *, automatic=False):
    # Scheduled runs are always read-only, owner-only and confined to the saved sources.
    if automatic:
        need(row["user"] == s.u.id and cfg["enabled"] and cfg["trigger"] != "manual", "代理已暂停")
        cfg = {**cfg, "fixed": True, "allowEdits": False}
    grant = policy(s, row, cfg)
    if automatic:
        need(grant["pages"] == cfg["pages"] and grant["dbs"] == cfg["dbs"], "访问权限已经变化，请核对来源")
    return dict(id=row["id"], version=cfg.get("version", str(row["updated"])), automatic=automatic, **grant)


def prepare(s, m, prior):
    row, cfg = authorize(s.db, s.u, m["agent"])
    grant = bind(s, row, cfg)
    if grant["fixed"]:
        need(m.get("mode") == "agent", "指定范围的代理仅支持代理模式", 422)
        pages, dbs = m.get("pages", []), m.get("dbs", [])
        need(isinstance(pages, list) and isinstance(dbs, list), DENIED)
        need(all(permits(s, grant, pid) for pid in pages), DENIED)
        need(all(ident(did) and did in grant["dbs"] for did in dbs), DENIED)
        for key in ("wholePage", "originPage"):
            need(not m.get(key) or permits(s, grant, m[key]), DENIED)
        # Replaying a different persona's thread can silently reintroduce excluded pages.
        allowed = []
        roots = {s.dbs[d]["page"] for d in grant["dbs"] if d in s.dbs}
        for i in range(1, len(prior), 2):
            answer = prior[i]
            if answer.get("agent") != row["id"] or answer.get("agentVersion") != grant["version"]:
                continue
            refs = set(answer.get("historySources", [])) | set(answer.get("sources", []))
            if all(pid in roots or permits(s, grant, pid) for pid in refs):
                allowed.extend(prior[i - 1 : i + 1])
        prior = allowed
    if not grant["allowEdits"]:
        m["readonly"] = True
    return grant, cfg["instruction"], prior


def recheck(s, binding, *, write=False):
    if not binding:
        return
    row, cfg = authorize(s.db, s.u, binding["id"])
    need(cfg.get("version", str(row["updated"])) == binding["version"], STALE, 409)
    current = bind(s, row, cfg, automatic=binding["automatic"])
    need(not write or current["allowEdits"], STALE, 409)
    if binding["fixed"]:
        for key in ("pages", "dbs"):
            need(set(binding[key]) <= set(current[key]), STALE, 409)


def record(db, user, agent):
    key = uid()
    db.execute(
        "INSERT INTO agent_runs(id,agent,runner,started,status) VALUES(?,?,?,?,'running')",
        (key, agent, user.id, now()),
    )
    return key


def finish(db, key, status, result=None):
    if key:
        result = result or {}
        card = result.get("plan") or {}
        if card:
            status = "applied" if card.get("automatic") else "pending"
        db.execute(
            "UPDATE agent_runs SET status=?, done=?, chat=?, plan=? WHERE id=? AND status='running'",
            (status, now(), result.get("chat"), card.get("id"), key),
        )


def outcome(s, plan, status):
    s.db.execute("UPDATE agent_runs SET status=? WHERE runner=? AND plan=?", (status, s.u.id, plan))


def recent(db, u):
    # Owners see status and actor of shared runs, never other users' chats/prompts or model choices.
    runs = []
    for r in db.execute(
        """SELECT r.*,a.name,a.user,u.name AS actor, a.settings FROM agent_runs r
           JOIN agents a ON a.id=r.agent JOIN users u ON u.id=r.runner
           WHERE r.runner=? OR a.user=? ORDER BY r.started DESC, r.rowid DESC LIMIT 60""",
        (u.id, u.id),
    ):
        own = r["runner"] == u.id
        active = r["user"] == u.id or u.id in load(r["settings"]).get("members", [])
        status = r["status"]
        if status == "pending" and (r["done"] or 0) < now() - 1800000:
            status = "expired"
        runs.append(
            {
                "name": r["name"] if active else "已取消共享的代理",
                "actor": r["actor"] if not own else "我",
                "status": status,
                "created": r["started"],
                "chat": r["chat"] if own else None,
            }
        )
    return runs
