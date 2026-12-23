"""Shared agents use disposable workspaces and an in-process provider."""

import asyncio

from conftest import add, commit, post, request
from test_policies import group_db

from notebook_api import make_block, make_page
from team.automation import pickup, work
from team.core import now


def member(app, owner):
    peer = add(app, owner, "sam")
    request(
        peer,
        "provider",
        name="Sam",
        base="https://provider.example/v1",
        secret="demo-research",
        models=["quill"],
        defaults={"agent": {"model": "quill"}},
    )
    return peer, post(peer, "me")["user"]["id"]


def share(owner, runner, pages, **kw):
    settings = {
        "name": "团队测试",
        "instruction": "只整理相关的计划",
        "fixed": True,
        "pages": pages,
        "members": [runner],
    }
    return request(owner, "agent-save", **{**settings, **kw})["id"]


def generate(peer, key, page, status=200, **kw):
    data = {
        "mode": "agent",
        "agent": key,
        "pages": [page],
        "wholePage": page,
        "prompt": "追加一段文字",
        "remember": True,
    }
    answer = request(peer, "generate", status, **{**data, **kw})
    return answer[-1]["finished"] if status == 200 else answer


def test_templates_and_scoped_agents_use_only_runner_credentials(models):
    app, owner, site, provider = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    key = share(owner, actor, [page], model="quill", provider=provider)
    visible = request(peer, "agents")["agents"][0]
    assert visible["subject"] == "agent:" + key and visible["pages"] == [] and not visible["allowEdits"]
    assert {"members", "editors", "provider", "model", "version"}.isdisjoint(visible)
    generate(peer, key, page, 403)
    post(owner, "grant", page=page, target=actor, role=4)
    assert request(peer, "agents")["agents"][0]["pages"] == [page]
    generate(peer, key, page, 403, provider=provider, model="quill")
    assert not site.mock.calls
    answer = generate(peer, key, page, approval="review", prompt="代理私有会话内容")
    assert answer["plan"] is None
    assert all(call[2]["Authorization"] == "Bearer demo-research" for call in site.mock.calls)
    assert request(owner, "settings")["usage"] == 0
    assert request(peer, "agents")["runs"][0]["chat"] == answer["chat"]
    history = request(owner, "agents")["runs"]
    assert history[0]["status"] == "done" and history[0]["actor"] == "sam" and history[0]["chat"] is None
    assert "代理私有会话内容" not in str(history)
    outsider = add(app, owner, "outsider")
    assert request(outsider, "agents")["agents"] == request(outsider, "agents")["runs"] == []
    request(peer, "agent-delete", 403, id=key)


def test_member_write_rechecks_approval_and_tracks_outcome(models):
    app, owner, _, _ = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=page, target=actor, role=4)
    key = share(owner, actor, [page], allowEdits=True)
    assert generate(peer, key, page)["plan"] is None
    share(owner, actor, [page], id=key, allowEdits=True, editors=[actor])
    card = generate(peer, key, page)["plan"]
    assert not card.get("automatic") and not card.get("rememberPage")
    assert request(peer, "agents")["runs"][0]["status"] == "pending"
    rev = post(owner, "sync")["rev"]
    share(owner, actor, [page], id=key, allowEdits=False)
    request(peer, "approve", 409, id=card["id"], shared=True)
    assert post(owner, "sync")["rev"] == rev
    share(owner, actor, [page], id=key, allowEdits=True, editors=[actor])
    card = generate(peer, key, page)["plan"]
    request(peer, "approve", id=card["id"], shared=True)
    assert request(owner, "agents")["runs"][0]["status"] == "applied"
    request(peer, "undo", id=card["id"])
    assert request(peer, "agents")["runs"][0]["status"] == "undone"
    post(owner, "grant", page=page, target=actor, role=1)
    assert generate(peer, key, page)["plan"] is None
    post(owner, "grant", page=page, target=actor, role=0)
    generate(peer, key, page, 403)


def test_explicit_page_does_not_inherit_subpages_or_prior_agent_history(models):
    app, owner, site, _ = models
    peer, actor = member(app, owner)
    snap = post(owner, "sync")
    pid = snap["doc"]["home"]
    child = make_page("未授权的保密内容", pid)
    parent = snap["doc"]["pages"][pid]
    parent["blocks"].append(make_block("page", page=child["id"]))
    commit(owner, snap, {pid: parent, child["id"]: child})
    post(owner, "grant", page=pid, target=actor, role=4)
    first = share(owner, actor, [child["id"]])
    history = generate(peer, first, child["id"], prompt="未授权的保密内容")
    second = share(owner, actor, [pid])
    generate(peer, second, child["id"], 403)
    generate(peer, second, pid, 403, originPage=child["id"])
    site.mock.calls.clear()
    result = generate(peer, second, pid, chat=history["chat"])
    assert result["historyCount"] == 0
    assert all("未授权的保密内容" not in call[3].decode() for call in site.mock.calls)
    assert generate(peer, second, pid, chat=result["chat"])["historyCount"] == 1
    share(owner, actor, [pid], id=second, members=[])
    generate(peer, second, pid, 403)


def test_database_grant_intersects_record_and_property_rights(models):
    app, owner, site, _ = models
    peer, actor = member(app, owner)
    page, did, yes, no = group_db(owner, actor)
    post(owner, "grant", page=page, target=actor, role=1)
    post(
        owner,
        "rules",
        page=page,
        db=did,
        rules={
            "person": "assignee",
            "onlyAssigned": True,
            "assigned": 3,
            "columns": {"confidential": {"default": 0}},
        },
    )
    key = share(owner, actor, [], dbs=[did])
    generate(peer, key, page, 403, dbs=[did])
    generate(peer, key, no, 403)
    generate(peer, key, yes, dbs=[did])
    body = site.mock.calls[0][3].decode()
    assert "可见" in body and "不公开" not in body and "保密" not in body
    key = share(owner, actor, [page])
    generate(peer, key, page, 403, dbs=[did])


def test_schedule_and_event_coexist_but_only_charge_the_owner(models):
    app, owner, site, provider = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=page, target=actor, role=4)
    key = share(
        owner,
        actor,
        [page],
        trigger="schedule",
        events=["comment", "mention"],
        next=now() + 3600000,
        enabled=True,
        provider=provider,
        model="quill",
    )
    request(peer, "agent-run", 403, id=key)
    post(peer, "comment", page=page, body="@团队测试")
    assert request(owner, "agents")["jobs"] == []
    post(owner, "comment", page=page, body="@团队测试")
    job = pickup(site)
    if job:
        asyncio.run(work(site, job))
    result = request(owner, "agents")
    assert result["agents"][0]["trigger"] == "schedule" and result["agents"][0]["events"] == [
        "comment",
        "mention",
    ]
    assert len(result["jobs"]) == 1 and result["jobs"][0]["status"] == "done"
    assert request(peer, "agents")["jobs"] == []
    assert request(peer, "settings")["usage"] == 0
    request(owner, "agent-pause", id=key)
    post(owner, "comment", page=page, body="暂停后")
    assert len(request(owner, "agents")["jobs"]) == 1


def test_agent_revocation_stops_first_unbilled_round(models, monkeypatch):
    from team import ai

    app, owner, site, _ = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=page, target=actor, role=4)
    key = share(owner, actor, [page])
    run = ai.run_agent

    async def cancel_before_request(*args, **kwargs):
        await asyncio.to_thread(share, owner, actor, [page], id=key, members=[])
        return await run(*args, **kwargs)

    monkeypatch.setattr(ai, "run_agent", cancel_before_request)
    result = request(peer, "generate", mode="agent", agent=key, pages=[page], prompt="请总结", remember=True)
    assert result[-1].get("error") and not site.mock.calls
    assert not request(peer, "settings")["usage"]
    assert request(owner, "agents")["runs"][0]["status"] != "done"


def test_automatic_jobs_recheck_snapshot_and_owner_access(models, monkeypatch):
    from team import automation

    app, owner, site, provider = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    options = {
        "trigger": "schedule",
        "next": now() + 3600000,
        "enabled": True,
        "provider": provider,
        "model": "quill",
    }
    key = share(owner, actor, [page], **options)
    request(owner, "agent-run", id=key)
    original = pickup(site)
    assert original
    share(owner, actor, [page], id=key, **options)
    asyncio.run(work(site, original))
    assert not site.mock.calls and request(owner, "agents")["jobs"][0]["status"] == "failed"
    request(owner, "agent-run", id=key)
    job = pickup(site)
    run = automation.run_agent

    async def revoke(gateway, plan, *args, **kw):
        assert plan.agent_binding["subject"] == "agent:" + key and not plan.can_write
        await asyncio.to_thread(post, owner, "ai-policy", page=page, deny=True)
        return await run(gateway, plan, *args, **kw)

    monkeypatch.setattr(automation, "run_agent", revoke)
    asyncio.run(work(site, job))
    result = request(owner, "agents")
    assert all(item["status"] == "failed" for item in result["jobs"])
    assert not site.mock.calls and not request(owner, "settings")["usage"]
    assert not request(peer, "agents")["jobs"]


def test_copied_site_clears_live_approvals(models, tmp_path):
    import sqlite3

    from team.maintenance import copy_site

    app, owner, site, _ = models
    peer, actor = member(app, owner)
    page = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=page, target=actor, role=4)
    key = share(owner, actor, [page], allowEdits=True, editors=[actor])
    assert generate(peer, key, page)["plan"]
    target = tmp_path / "safe-copy"
    copy_site(site.root, target)
    with sqlite3.connect(target / "team.sqlite3") as db:
        assert db.execute("SELECT status,plan FROM agent_runs").fetchone() == ("interrupted", None)
    assert request(peer, "agents")["runs"][0]["status"] == "pending"
