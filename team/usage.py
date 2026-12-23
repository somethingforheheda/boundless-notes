"""Reserve one unit immediately before an authenticated model request can leave."""

from . import shared_agents
from .access import DAY, Scope, account
from .core import load, meta, need, now


def count(db, user, agent=None):
    sql = "SELECT COUNT(*) FROM model_usage WHERE user=? AND stamp>?"
    params = [user, now() - DAY]
    if agent:
        sql += " AND agent=?"
        params.append(agent)
    return db.execute(sql, params).fetchone()[0]


def guard(
    site,
    db,
    actor,
    provider,
    category,
    *,
    automatic=None,
    version=None,
    check_access=False,
    agent_binding=None,
):
    epoch = meta(db, "access")

    def reserve():
        with site.db(True) as data:
            active = account(data, actor.id)
            if actor.sid:
                need(
                    data.execute(
                        "SELECT 1 FROM sessions WHERE sid=? AND user=? AND expires>?",
                        (actor.sid, actor.id, now()),
                    ).fetchone(),
                    "请重新登录",
                    401,
                )
            if check_access:
                need(epoch == meta(data, "access"), "权限已变化，请重新核对来源", 409)
            if agent_binding:
                # Account, agent grant, provider, and budget all share this transaction.
                shared_agents.recheck(Scope(data, active), agent_binding)
            if provider:
                record = data.execute(
                    "SELECT updated FROM providers WHERE id=? AND user=?", (provider, actor.id)
                ).fetchone()
                need(record and record[0] == version, "模型配置已改变，请重新确认", 409)
            row = data.execute("SELECT data FROM ai_prefs WHERE user=?", (actor.id,)).fetchone()
            limit = load(row[0]).get("dailyLimit") if row else None
            if limit:
                need(count(data, actor.id) < limit, "已达到个人设置的 24 小时模型调用上限", 429)
            task = ""
            if automatic:
                task = automatic["id"]
                saved = data.execute(
                    "SELECT updated,settings FROM agents WHERE id=? AND user=?", (task, actor.id)
                ).fetchone()
                need(
                    active.member and saved and saved["updated"] == automatic["updated"],
                    "自动任务已调整或停用",
                )
                cfg = load(saved["settings"])
                need(cfg["enabled"] and cfg["trigger"] != "manual", "自动任务已暂停")
                need(
                    count(data, actor.id, task) < cfg.get("dailyLimit", 30),
                    "此自动任务已达到 24 小时调用上限",
                    429,
                )
            data.execute("INSERT INTO model_usage VALUES(?,?,?,?)", (actor.id, task, category, now()))
            data.execute("DELETE FROM model_usage WHERE stamp<?", (now() - 2 * DAY,))

    return reserve
