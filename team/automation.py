"""Small durable job queue. Background runs are read-only and publish private drafts."""

import asyncio
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from . import shared_agents
from .access import Scope, account
from .agents import Proposal, run_agent
from .chat_trace import expire
from .core import FULL, Problem, audit, dump, ident, load, need, now, text, uid
from .portraits import RECIPE
from .providers import gateway, reasoning_effort
from .social import notify

AVATARS = {"classic", "glasses", "cap", "earphones", "beret", "spark"}


def valid_avatar(value):
    return isinstance(value, str) and (value == "dawn" or value in AVATARS or bool(RECIPE.fullmatch(value)))


def schedule_zone(name):
    need(
        isinstance(name, str) and len(name) <= 96 and not name.startswith(("/", ".")) and ".." not in name,
        "无效的时区",
        422,
    )
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError):
        raise Problem("暂不支持所选时区", 422) from None


def next_schedule(cfg, stamp):
    interval = cfg["interval"]
    when = cfg["next"]
    if not cfg.get("timeZone") or interval not in (1440, 10080):
        step = interval * 60000
        return when + ((stamp - when) // step + 1) * step
    zone = schedule_zone(cfg["timeZone"])
    first = datetime.fromtimestamp(when / 1000, zone)
    today = datetime.fromtimestamp(stamp / 1000, zone)
    days = interval // 1440
    delta = max(0, (today.date() - first.date()).days // days)
    next_at = first + timedelta(days=days * delta)
    while int(next_at.timestamp() * 1000) <= stamp or (cfg.get("weekdays") and next_at.weekday() > 4):
        next_at += timedelta(days=days)
    return int(next_at.timestamp() * 1000)


def available(db, u, key):
    return shared_agents.authorize(db, u, key)


def list_agents(db, u):
    if not u.member:
        return []
    out = []
    scope = None
    for r in db.execute("""SELECT a.* FROM agents a JOIN users u ON a.user=u.id
                          WHERE u.disabled=0 AND u.kind IN ('member','admin','owner') ORDER BY a.updated DESC"""):
        cfg = load(r["settings"])
        if r["user"] == u.id:
            out.append(dict(id=r["id"], owner=True, subject="agent:" + r["id"], name=r["name"], **cfg))
        elif u.id in cfg.get("members", []):
            scope = scope or Scope(db, u)
            out.append(
                dict(
                    id=r["id"],
                    owner=False,
                    name=r["name"],
                    description=cfg.get("description", ""),
                    instruction=cfg["instruction"],
                    avatar=cfg.get("avatar", "classic"),
                    **shared_agents.policy(scope, r, cfg),
                )
            )
    return out


def enqueue(db, key, stamp):
    recent = db.execute(
        "SELECT COUNT(*) FROM jobs WHERE agent=? AND created>?", (key, stamp - 3600000)
    ).fetchone()[0]
    if (
        recent >= 16
        or db.execute(
            "SELECT 1 FROM jobs WHERE agent=? AND status IN ('queued','running')", (key,)
        ).fetchone()
    ):
        return False
    db.execute("INSERT INTO jobs VALUES(?,?,?,'queued','',NULL)", (uid(), key, stamp))
    return True


def manage(site, s, cmd, m):
    db, u = s.db, s.u
    need(u.member)
    key = m.get("id") or uid()
    if m.get("id"):
        r, old = available(db, u, key)
        need(r["user"] == u.id)
    if cmd in ("agent-run", "agent-delete", "agent-pause"):
        need(m.get("id"), "请指定代理", 422)
    if cmd == "agent-pause":
        need(m.get("id") and old["trigger"] != "manual")
        old["enabled"] = False
        db.execute(
            "UPDATE agents SET settings=?,updated=? WHERE id=? AND user=?",
            (dump(old), max(now(), r["updated"] + 1), key, u.id),
        )
        db.execute(
            "UPDATE jobs SET status='failed',info='任务已暂停',done=? WHERE agent=? AND status='queued'",
            (now(), key),
        )
    if cmd == "agent-save":
        name = text(m["name"], 60)
        avatar = m.get("avatar", old.get("avatar", "classic") if m.get("id") else "classic")
        need(valid_avatar(avatar), "请选择有效头像", 422)
        pages = m.get("pages", [])
        dbs = m.get("dbs", [])
        need(isinstance(pages, list) and isinstance(dbs, list) and len(pages) <= 25 and len(dbs) <= 4)
        need(all(ident(pid) and s.role(pid) for pid in pages) and all(ident(i) and s.db_role(i) for i in dbs))
        pages, dbs = list(dict.fromkeys(pages)), list(dict.fromkeys(dbs))
        trigger = m.get("trigger", "manual")
        need(trigger in ("manual", "comment", "record", "change", "schedule", "mention", "meeting"))
        events = m.get("events", [])
        need(
            isinstance(events, list)
            and all(e in ("comment", "mention", "change", "record", "meeting") for e in events),
            "不支持该触发事件",
            422,
        )
        events = list(dict.fromkeys(e for e in events if e != trigger))
        need(not events or (trigger != "manual" and not m.get("routine")), "请为事件选择自动运行方式", 422)
        if trigger != "manual":
            need(pages or dbs, "自动任务需明确指定来源", 422)
            need(
                all(s.role(pid) == FULL for pid in pages) and all(s.db_role(i) == FULL for i in dbs),
                "自动运行仅适用于你有完全访问权限的来源",
            )
        if "record" in [trigger, *events]:
            need(dbs, "请指定一个数据库", 422)
        if {trigger, *events} & {"comment", "mention", "meeting"}:
            need(pages, "请指定一个页面", 422)
        enabled = bool(m.get("enabled", False))
        interval = m.get("interval", 1440)
        need(type(interval) == int and 60 <= interval <= 525600)
        schedule = m.get("next") or now() + interval * 60000
        need(type(schedule) == int and 0 < schedule < 253402300799000)
        members = m.get("members", [])
        need(
            isinstance(members, list) and len(members) <= 500 and all(ident(i) and i != u.id for i in members)
        )
        if members:
            active = {
                r[0]
                for r in db.execute(
                    "SELECT id FROM users WHERE disabled=0 AND kind IN ('owner','admin','member')"
                )
            }
            need(set(members) <= active, "请选择有效的工作区成员")
        members = list(dict.fromkeys(members))
        fixed = m.get("fixed", bool(members and (pages or dbs)))
        need(type(fixed) is bool, "请确认代理的访问范围", 422)
        editors = m.get("editors", [] if fixed else members)
        need(
            isinstance(editors, list) and len(editors) <= len(members) and all(i in members for i in editors),
            "可编辑成员必须在共享名单中",
            422,
        )
        if fixed:
            need(pages or dbs, "请先为代理指定来源", 422)
            need(
                all(s.role(pid) == FULL and s.ai_ok(pid) for pid in pages)
                and all(s.db_role(did) == FULL and s.ai_ok(s.dbs[did]["page"]) for did in dbs),
                "固定来源需有完全访问权限且允许 AI 读取",
            )
        allow_edits = m.get("allowEdits", not fixed) is True
        daily = m.get("dailyLimit", 30)
        need(type(daily) == int and 1 <= daily <= 10000, "自动任务上限应为 1 至 10000 次", 422)
        cfg = dict(
            avatar=avatar,
            version=uid(),
            fixed=fixed,
            allowEdits=allow_edits,
            editors=list(dict.fromkeys(editors)) if allow_edits else [],
            events=events,
            dailyLimit=daily,
            instruction=text(m.get("instruction"), 6000),
            trigger=trigger,
            enabled=enabled,
            interval=interval,
            pages=pages,
            dbs=dbs,
            next=schedule,
            provider=m.get("provider"),
            model=m.get("model"),
            members=members,
            description=text(m.get("description", ""), 500, True),
            access=s.access,
        )
        if m.get("routine") is True:
            need(trigger == "schedule" and not members, "定时任务只能由你本人管理", 422)
            cfg["routine"] = True
        if m.get("reasoningEffort") not in (None, "auto"):
            effort = reasoning_effort(text(cfg["model"], 256), m["reasoningEffort"])
            if effort:
                cfg["reasoningEffort"] = effort
        if trigger == "schedule" and m.get("timeZone"):
            tz = schedule_zone(m["timeZone"])
            cfg["timeZone"] = tz.key
            if m.get("weekdays") is True:
                need(interval == 1440, "工作日只能按天重复", 422)
                cfg["weekdays"] = True
                if datetime.fromtimestamp(schedule / 1000, tz).weekday() > 4:
                    cfg["next"] = next_schedule(cfg, schedule)
        if enabled and trigger != "manual":
            need(
                all(s.ai_ok(pid) for pid in pages) and all(s.ai_ok(s.dbs[did]["page"]) for did in dbs),
                "来源禁止发送给模型",
            )
            need(cfg["provider"] and cfg["model"], "自动任务必须选择供应商和模型", 422)
            gateway(site, db, u, cfg, "agent")
            cfg["provider_ver"] = db.execute(
                "SELECT updated FROM providers WHERE user=? AND id=?", (u.id, cfg["provider"])
            ).fetchone()[0]
        # Never spend the new model budget on a queued job created under a prior policy.
        if m.get("id"):
            db.execute(
                "UPDATE jobs SET status='failed',info='配置已变更，请重新运行',done=? WHERE agent=? AND status='queued'",
                (now(), key),
            )
        db.execute(
            "INSERT OR REPLACE INTO agents VALUES(?,?,?,?,?)",
            (key, u.id, name, dump(cfg), max(now(), r["updated"] + 1) if m.get("id") else now()),
        )
    if cmd == "agent-delete":
        db.execute("DELETE FROM agents WHERE user=? AND id=?", (u.id, key))
        db.execute("DELETE FROM jobs WHERE agent=?", (key,))
        db.execute("DELETE FROM agent_runs WHERE agent=?", (key,))
    if cmd == "agent-run":
        need(old.get("enabled") and old["trigger"] != "manual", "请先开启自动任务", 422)
        need(enqueue(db, key, now()), "任务正在进行或本小时运行次数过多", 429)
    if cmd != "agents":
        audit(db, u, cmd, key)
    jobs = []
    for r in db.execute(
        """SELECT j.*,a.name FROM jobs j JOIN agents a ON j.agent=a.id
                             WHERE a.user=? ORDER BY created DESC LIMIT 60""",
        (u.id,),
    ):
        jobs.append(dict(r))
    return {"agents": list_agents(db, u), "jobs": jobs, "runs": shared_agents.recent(db, u), "id": key}


def fire(db, u, cmd, m):
    # Never let a public visitor, a guest or a different account spend the owner's credits.
    if not u.member:
        return
    delta = m.get("delta", {})
    for row in db.execute("SELECT * FROM agents WHERE user=?", (u.id,)):
        cfg = load(row["settings"])
        if not cfg["enabled"]:
            continue
        events = {cfg["trigger"], *cfg.get("events", [])}
        pids = set(cfg["pages"])
        body_text = m.get("body", "")
        mention_hit = bool(
            "mention" in events
            and row["name"]
            and re.search(
                r"(?:^|[^\w\u4e00-\u9fff])[@＠]" + re.escape(row["name"]) + r"(?=$|[\s,.;:!?，。；：！？、)\]】>])",
                body_text,
            )
        )
        matches = (
            cmd == "comment"
            and m.get("page") in pids
            and ("comment" in events or mention_hit)
        )
        if cmd == "commit":
            if "meeting" in events and m.get("meeting") in pids:
                matches = True
            if "change" in events and set(delta.get("dbs", {})).intersection(cfg["dbs"]):
                matches = True
            for pid, p in delta.get("pages", {}).items():
                if not p:
                    continue
                new = not m.get("versions", {}).get("pages", {}).get(pid)
                if p.get("db") in cfg["dbs"] and (new and "record" in events or "change" in events):
                    matches = True
                if pid in pids and "change" in events:
                    matches = True
        if matches:
            enqueue(db, row["id"], now())


def pickup(site):
    with site.db(True) as db:
        stamp = now()
        if stamp >= getattr(site, "next_diagnostics_cleanup", 0):
            expire(db, stamp)
            site.next_diagnostics_cleanup = stamp + 3600000
        for r in db.execute("SELECT * FROM agents"):
            cfg = load(r["settings"])
            if cfg["trigger"] == "schedule" and cfg["enabled"] and cfg["next"] <= stamp:
                enqueue(db, r["id"], stamp)
                cfg["next"] = next_schedule(cfg, stamp)
                db.execute("UPDATE agents SET settings=? WHERE id=?", (dump(cfg), r["id"]))
        job = db.execute("""SELECT j.id,j.agent,a.user,a.updated FROM jobs j JOIN agents a ON a.id=j.agent
                          WHERE j.status='queued' ORDER BY j.created LIMIT 1""").fetchone()
        if job:
            db.execute("UPDATE jobs SET status='running' WHERE id=?", (job["id"],))
        return job


async def work(site, job):
    try:
        with site.db() as db:
            u = account(db, job["user"])
            row, cfg = available(db, u, job["agent"])
            need(row["updated"] == job["updated"], "任务配置已变化，请重新运行")
            s = Scope(db, u)
            binding = shared_agents.bind(s, row, cfg, automatic=True)
            gw = gateway(site, db, u, cfg, "agent", automatic=row, agent_binding=binding)
            need(
                cfg["provider_ver"]
                == db.execute(
                    "SELECT updated FROM providers WHERE user=? AND id=?", (u.id, cfg["provider"])
                ).fetchone()[0],
                "模型设置已修改，请重新保存自动任务",
            )
            focus = cfg["pages"][0] if cfg.get("routine") and len(cfg["pages"]) == 1 else None
            plan = Proposal(s, cfg["pages"], cfg["dbs"], False, whole=focus)
            plan.attach_agent(binding)
            # Content edited by public visitors must not automatically authorize an external request.
            for group in plan.versions.values():
                for rev in group.values():
                    if db.execute(
                        "SELECT 1 FROM events e JOIN users u ON u.id=e.uid WHERE e.rev=? AND u.kind='anonymous'",
                        (rev,),
                    ).fetchone():
                        raise Problem("来源有匿名编辑，请先手动核对")
        slots = getattr(site, "model_slots", None)
        if slots is not None:
            async with slots:
                answer = await run_agent(gw, plan, cfg["instruction"])
        else:
            answer = await run_agent(gw, plan, cfg["instruction"])
        with site.db(True) as db:
            u = account(db, job["user"])
            latest, check = available(db, u, row["id"])
            need(check["enabled"] and latest["updated"] == row["updated"], "运行期间设置已经变化")
            s = Scope(db, u)
            shared_agents.recheck(s, binding)
            need(plan.access == s.access, "来源权限已变化，请重新运行")
            key = uid()
            db_pages = [s.dbs[d]["page"] for d in cfg["dbs"] if d in s.dbs]
            messages = [
                {"role": "user", "text": cfg["instruction"]},
                {
                    "role": "assistant",
                    "text": answer,
                    "sources": list(dict.fromkeys(plan.read)),
                    "historySources": list(dict.fromkeys([*cfg["pages"], *db_pages])),
                    "agent": row["id"],
                    "agentVersion": binding["version"],
                    "readonly": True,
                },
            ]
            db.execute(
                "INSERT INTO chats VALUES(?,?,?,0,?,?)",
                (key, u.id, row["name"], site.seal(messages), now()),
            )
            db.execute("UPDATE jobs SET status='done',done=?,info=? WHERE id=?", (now(), key, job["id"]))
            pid = cfg["pages"][0] if cfg["pages"] else (db_pages[0] if db_pages else "")
            if pid:
                notify(db, pid, "", [u.id], "agent", msg=row["name"] + " · 运行结果已保存到对话", chat=key)
    except Exception as e:
        with site.db(True) as db:
            db.execute(
                "UPDATE jobs SET status='failed',done=?,info=? WHERE id=?",
                (now(), str(e) if isinstance(e, Problem) else "执行失败，请检查模型和权限", job["id"]),
            )
    site.live.broadcast("discussion")


async def queue(site):
    with site.db(True) as db:
        db.execute("UPDATE agent_runs SET status='interrupted',done=? WHERE status='running'", (now(),))
        db.execute("UPDATE ai_attempts SET status='interrupted' WHERE status='running'")
        db.execute("UPDATE jobs SET status='failed',info='上次运行被中断，未自动重试' WHERE status='running'")
    while True:
        try:
            job = await asyncio.to_thread(pickup, site)
            if job:
                await work(site, job)
            else:
                await asyncio.sleep(4)
        except asyncio.CancelledError:
            raise
        except Exception:
            await asyncio.sleep(4)
