import json

import pytest
from conftest import add, commit, post, public, request

from team.core import Problem
from team.providers import canonical, public_ip


def test_model_visibility(models):
    app, c, site, pid = models
    assert request(c, "models", id=pid)["models"] == ["quill", "quill-audio", "quill-plus"]
    assert request(c, "models", id=pid, secret="demo-research")["models"] == ["atlas", "atlas-pro"]
    assert request(c, "models", id=pid, secret="demo-empty")["models"] == []
    assert request(c, "models", id=pid, secret="demo-pages")["models"] == ["head", "tail"]
    request(c, "models", 502, id=pid, secret="demo-error")
    assert all(call[3] is None for call in site.mock.calls)
    assert "demo-writing" not in str(request(c, "settings"))
    with site.db() as db:
        assert b"demo-writing" not in db.execute("select secret from providers").fetchone()[0]
    request(c, "models", 422, id=pid, base="https://new.example")
    other = add(app, c, "other")
    request(other, "models", 403, id=pid)
    assert request(other, "settings")["providers"] == []
    page = post(c, "sync")["doc"]["home"]
    g, path, s = public(app, c, page)
    request(g, "settings", 401)
    assert g.post(path + "/api/ai", json={"action": "settings"}).status_code == 404


def test_egress():
    for ip in (
        "127.0.0.1",
        "10.0.0.1",
        "::1",
        "169.254.169.254",
        "192.168.1.1",
        "::ffff:127.0.0.1",
        "fc00::1",
        "0.0.0.0",
    ):
        assert not public_ip(ip)
    for url in (
        "http://a.org",
        "https://user:test@a.org",
        "https://a.org#payload",
        "https://a.org/v1?api_key=b",
        "https://localhost/v1",
        "https://a.org/v1/models",
    ):
        with pytest.raises(Problem):
            canonical(url)
    assert canonical("https://demo.example/v1/") == "https://demo.example/v1"
    assert canonical("https://demo.example") == "https://demo.example"
    assert canonical("https://demo.example/") == "https://demo.example"
    assert canonical("https://demo.example/a/v1") == "https://demo.example/a/v1"


def test_edit_requested_selection_only(models):
    app, c, site, id = models
    result = request(c, "generate", skill="proof", selected="在在这里")
    assert "".join(row.get("text", "") for row in result) == "在这里"
    assert result[-1] == {"finished": {"sources": []}}
    payload = site.mock.calls[-1][3].decode()
    assert "在在这里" in payload and "欢迎使用" not in payload
    response = request(c, "generate", prompt="help", remember=True)
    chat = response[-1]["finished"]["chat"]
    assert len(request(c, "chat", id=chat)["messages"]) == 2
    other = add(app, c, "second")
    request(other, "chat", 403, id=chat)
    request(other, "generate", 422, prompt="help")


def test_agent_plan(models):
    app, c, site, id = models
    before = post(c, "sync")
    page = before["doc"]["home"]
    response = request(c, "generate", mode="agent", pages=[page], prompt="新建工作计划", remember=True)
    assert "finished" in response[-1], response
    plan = response[-1]["finished"]["plan"]
    assert plan["operations"][0]["tool"] == "create_page"
    assert post(c, "sync")["rev"] == before["rev"]
    request(c, "approve", id=plan["id"])
    assert len(post(c, "sync")["doc"]["pages"]) == 2
    request(c, "approve", 409, id=plan["id"])


def test_plan_outdated(models):
    app, c, site, id = models
    before = post(c, "sync")
    page = before["doc"]["home"]
    r = request(c, "generate", mode="agent", pages=[page], prompt="追加一个段落")
    assert "finished" in r[-1], r
    proposal = r[-1]["finished"]["plan"]
    before["doc"]["pages"][page]["title"] = "标题已修改"
    commit(c, before, before["doc"]["pages"])
    request(c, "approve", 409, id=proposal["id"])
    assert "追加的内容" not in str(post(c, "sync"))
    r = request(c, "generate", mode="agent", pages=[page], prompt="收集资料", readonly=True)
    assert not r[-1]["finished"]["plan"]


def test_sources_only(models):
    app, c, site, id = models
    other = add(app, c, "other")
    page = post(other, "sync")["doc"]["home"]
    request(c, "generate", 403, pages=[page], prompt="测试")
    assert not site.mock.calls
    asset = c.post("/api/transcribe", content=b"demo", headers={"Content-Type": "audio/webm"})
    assert asset.status_code == 200 and "周五" in asset.json()["text"]


@pytest.mark.parametrize("prompt", ["新建工作计划", "创建一个数据库", "请在当前页面中创建数据库", "追加一行"])
def test_plan_undo(models, prompt):
    app, c, site, id = models
    orig = post(c, "sync")
    pid = orig["doc"]["home"]
    pages = [] if "当前" not in prompt and "追加" not in prompt else [pid]
    answer = request(c, "generate", mode="agent", pages=pages, prompt=prompt, remember=True)[-1]["finished"]
    key = answer["plan"]["id"]
    request(c, "approve", id=key)
    chat = answer["chat"]
    msg = request(c, "chat", id=chat)["messages"][-1]["plan"]
    assert msg["status"] == "已执行" and msg["undoUntil"]
    request(c, "undo", id=key)
    request(c, "undo", 409, id=key)
    assert request(c, "chat", id=chat)["messages"][-1]["plan"]["status"] == "已撤销"
    after = post(c, "sync")["doc"]
    assert after["pages"][pid] == orig["doc"]["pages"][pid]
    assert all(v["trash"] for k, v in after["pages"].items() if k != pid)
    assert all(v.get("trash") or after["pages"][v["page"]].get("trash") for v in after["dbs"].values())


def test_plan_undo_cannot_overwrite_a_later_edit(models):
    app, c, site, id = models
    pid = post(c, "sync")["doc"]["home"]
    answer = request(c, "generate", mode="agent", pages=[pid], prompt="追加一行")[-1]["finished"]
    key = answer["plan"]["id"]
    request(c, "approve", id=key)
    a = post(c, "sync")
    page = a["doc"]["pages"][pid]
    page["title"] = "后续写入"
    commit(c, a, {pid: page})
    request(c, "undo", 409, id=key)
    assert post(c, "sync")["doc"]["pages"][pid]["title"] == "后续写入"


def test_search_fragments_and_private_ai(models):
    from notebook_api import make_block, make_page

    app, c, site, _ = models
    a = post(c, "sync")
    pid = a["doc"]["home"]
    page = a["doc"]["pages"][pid]
    note = make_block("text", "备忘，蓝鸟计划定于周四交付。")
    other = make_block("text", "阔叶树观察日志。")
    page["blocks"].extend([note, other])
    child = make_page("内部", pid, markdown="资料")
    commit(c, a, {pid: page, child["id"]: child})
    result = request(c, "generate", pages=[pid], prompt="蓝鸟计划", search=True)
    card = result[-1]["finished"]
    assert card["citations"] == [{"page": pid, "block": note["id"], "number": 1}]
    payload = site.mock.calls[-1][3].decode()
    assert "周四交付" in payload and "阔叶树" not in payload and "欢迎使用" not in payload
    post(c, "ai-policy", page=pid, deny=True)
    assert post(c, "sync")["aiBlocked"][child["id"]]
    request(c, "generate", 403, originPage=child["id"], prompt="test")
    request(c, "generate", 403, pages=[pid], prompt="test")
    request(c, "generate", 403, pages=[child["id"]], prompt="test", mode="agent")
    assert len(site.mock.calls) == 1
    post(c, "ai-policy", page=pid, deny=False)
    request(c, "generate", 422, pages=[pid], search=True, prompt="MISSINGTOKEN")
    assert len(site.mock.calls) == 1


def test_shared_skill_personal_usage_and_revoke(models):
    app, c, site, provider = models
    g = add(app, c, "colleague")
    person = post(g, "sync")["user"]["id"]
    result = request(c, "skill", name="短句", prompt="保持每句少于二十字", members=[person])
    skill = result["skills"][-1]
    visible = request(g, "settings")
    assert visible["skills"][-1]["id"] == skill["id"] and visible["skills"][-1]["owner"] is False
    assert visible["providers"] == [] and visible["defaults"] == {}
    request(g, "skill", 403, id=skill["id"], name="test", prompt="test")
    request(
        g,
        "provider",
        name="peer",
        base="https://peer.example/v1",
        secret="demo-research",
        models=["atlas"],
        defaults={"chat": {"model": "atlas"}, "dailyLimit": 1},
    )
    request(g, "models", id=request(g, "settings")["providers"][0]["id"])
    answer = request(g, "generate", skill=skill["id"], selected="我的正文")[-1]
    assert "finished" in answer
    assert site.mock.calls[-1][2]["Authorization"] == "Bearer demo-research"
    assert "保持每句少于二十字" in site.mock.calls[-1][3].decode()
    count = len(site.mock.calls)
    failed = request(g, "generate", prompt="more")[-1]
    assert "上限" in failed["error"] and len(site.mock.calls) == count
    assert request(g, "settings")["usage"] == 1 and request(c, "settings")["usage"] == 0
    request(c, "skill", id=skill["id"], name="短句", prompt="更新", members=[])
    request(g, "generate", 403, skill=skill["id"], selected="不能再用")
    assert len(site.mock.calls) == count


def test_job_uses_own_authorized_pages_and_can_pause(models):
    import asyncio

    from team.automation import pickup, work

    app, c, site, provider = models
    pid = post(c, "sync")["doc"]["home"]
    params = dict(
        name="摘要",
        instruction="生成周报",
        provider=provider,
        model="quill",
        trigger="comment",
        pages=[pid],
        enabled=True,
        dailyLimit=6,
    )
    job = request(c, "agent-save", **params)
    key = job["id"]
    g, path, _ = public(app, c, pid)
    post(g, "comment", path=path, page=pid, body="不能消耗别人的额度")
    assert request(c, "agents")["jobs"] == []
    post(c, "comment", page=pid, body="test")
    item = pickup(site)
    if item:
        asyncio.run(work(site, item))
    done = request(c, "agents")["jobs"][0]
    assert done["status"] == "done"
    notice = next(n for n in post(c, "feed")["inbox"] if n["kind"] == "agent")
    assert notice["chat"] == done["info"] and notice["name"] == "自动任务"
    assert request(c, "chat", id=notice["chat"])["messages"][-1]["role"] == "assistant"
    assert 1 <= request(c, "settings")["usage"] <= 6
    request(c, "agent-save", id=key, **(params | {"enabled": False}))
    request(c, "agent-run", 422, id=key)
    post(c, "comment", page=pid, body="no")
    assert len(request(c, "agents")["jobs"]) == 1


def test_select_independent_records_and_confirm_audience(models):
    from test_policies import group_db

    from team.access import Scope, account
    from team.agents import Proposal

    app, c, site, key = models
    owner = post(c, "sync")["user"]["id"]
    pid, did, *_ = group_db(c, owner)
    post(c, "grant", page=pid, target="members", role=1)
    with site.db(True) as db:
        scope = Scope(db, account(db, owner))
        plan = Proposal(scope, [], [did])
        one = plan.prepare("create_record", dict(database_id=did, title="保留"))
        two = plan.prepare("create_record", dict(database_id=did, title="不选择"))
        card = plan.persist(site, scope)
    assert card["independent"] and card["audience"] == "shared"
    request(c, "approve", 409, id=card["id"])
    request(c, "approve", 422, id=card["id"], selected=[pid], shared=True)
    request(c, "approve", id=card["id"], selected=[one["id"]], shared=True)
    state = post(c, "sync")["doc"]
    assert one["id"] in state["dbs"][did]["order"]
    assert two["id"] not in state["pages"]
    assert state["dbs"][did]["seq"] == 3
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"]["pages"][one["id"]]["trash"]


def test_long_context_is_complete_or_explicitly_rejected(models):
    from test_policies import group_db

    from team.agents import page_slice, record_slice

    app, c, site, _ = models
    a = post(c, "sync")
    pid, did, first, second = group_db(c, a["user"]["id"])
    a = post(c, "sync")
    p = a["doc"]["pages"][first]
    p["props"]["body"] = "段落" * 20100 + "这是结尾"
    commit(c, a, {first: p})
    doc = post(c, "sync")["doc"]
    pieces = []
    offset = 0
    while offset is not None:
        chunk = json.loads(page_slice(doc, first, offset))
        pieces.append(chunk["part"])
        offset = chunk["next_offset"]
    assert len(pieces) > 1
    assert json.loads("".join(pieces))["properties"]["body"] == p["props"]["body"]
    one = record_slice(doc, did)
    assert one["next_offset"] == 1 and "read_page" in one["results"][0]["detail"]
    assert record_slice(doc, did, offset=1)["results"][0]["id"] == second
    request(c, "generate", dbs=[did], prompt="整页")
    assert "这是结尾" in site.mock.calls[-1][3].decode()
    a = post(c, "sync")
    p = a["doc"]["pages"][first]
    p["props"]["body"] = "大" * 270000
    commit(c, a, {first: p})
    before = len(site.mock.calls)
    request(c, "generate", 422, dbs=[did], prompt="整页")
    assert len(site.mock.calls) == before


def test_new_provider_group_resets_old_models_and_pauses_tasks(models):
    app, c, site, key = models
    defaults = request(c, "settings")
    pid = post(c, "sync")["doc"]["home"]
    old = defaults["providers"][0]["updated"]
    request(
        c,
        "agent-save",
        name="编辑后运行",
        instruction="整理",
        provider=key,
        model="quill",
        trigger="change",
        pages=[pid],
        enabled=True,
    )
    same = request(c, "provider", id=key, name="改名", version=old, models=["quill"])
    assert same["agents"][0]["enabled"] and same["defaults"]["audio"]["model"] == "whisper"
    new = request(
        c,
        "provider",
        id=key,
        name="研究",
        version=old,
        secret="demo-research",
        models=["atlas"],
        defaults={"chat": {"model": "atlas"}},
    )
    assert "audio" not in new["defaults"] and new["defaults"]["chat"] == dict(model="atlas", provider=key)
    assert not new["agents"][0]["enabled"]
    assert "quill" not in str(new["providers"])
    request(c, "provider", 409, id=key, name="旧设备", version=old, models=["quill"])
    assert request(c, "settings")["providers"][0]["name"] == "研究"


def test_meeting_rehearsal_never_posts_without_confirmation(models):
    app, c, site, key = models
    s = post(c, "sync")
    pid = s["doc"]["home"]
    transcript = "周五定选题，周末开会。"
    output = request(c, "generate", originPage=pid, skill="meeting", selected=transcript)
    answer = "".join(row.get("text", "") for row in output)
    assert "讨论要点" in answer and "周五定选题" in answer and "- [ ]" in answer
    assert s["rev"] == post(c, "sync")["rev"]
    assert "欢迎使用无界笔记" not in site.mock.calls[-1][3].decode()
    post(c, "ai-policy", page=pid, deny=True)
    sent = len(site.mock.calls)
    request(c, "generate", 403, originPage=pid, skill="meeting", selected=transcript)
    assert len(site.mock.calls) == sent


def test_multi_step_agent_query_insert_review_and_undo(models):
    from test_policies import group_db

    app, c, site, _ = models
    user = post(c, "sync")["user"]["id"]
    pid, did, *_ = group_db(c, user)
    draft = request(c, "generate", mode="agent", dbs=[did], prompt="新增两条记录", remember=True)
    assert "finished" in draft[-1], draft
    result = draft[-1]["finished"]
    plan = result["plan"]
    assert plan["independent"] and len(plan["operations"]) == 2
    assert len(post(c, "sync")["doc"]["dbs"][did]["order"]) == 2
    assert len(site.mock.calls) == 4
    chosen = plan["operations"][1]["record"]
    request(c, "approve", id=plan["id"], selected=[chosen])
    new = post(c, "sync")["doc"]
    assert len(new["dbs"][did]["order"]) == 3
    assert new["pages"][chosen]["title"] == "整理配图"
    msg = request(c, "chat", id=result["chat"])["messages"][-1]["plan"]
    assert msg["status"] == "已执行" and len(msg["operations"]) == 1
    request(c, "undo", id=plan["id"])
    assert post(c, "sync")["doc"]["pages"][chosen]["trash"]


def test_chat_review_defaults_private_undo_and_replay(models):
    _app, c, _site, _ = models
    original = post(c, "sync")
    pid = original["doc"]["home"]
    normal = request(c, "generate", mode="agent", prompt="追加一段文字", pages=[pid])[-1]["finished"]["plan"]
    assert normal["approval"] == "ask" and "status" not in normal
    assert post(c, "sync")["rev"] == original["rev"]
    request(c, "discard", id=normal["id"])
    review = {
        "mode": "agent",
        "approval": "review",
        "prompt": "追加一段文字",
        "pages": [pid],
        "remember": True,
        "runId": "myFirstRun",
    }
    packets = request(c, "generate", **review)
    assert [evt["activity"]["kind"] for evt in packets if "activity" in evt] == [
        "start",
        "read",
        "draft",
        "review",
    ]
    result = packets[-1]["finished"]
    plan = result["plan"]
    assert plan["status"] == "已执行" and plan["automatic"] and plan["undoUntil"]
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][-1]["html"] == "追加的内容"
    request(c, "generate", 409, **review)
    request(c, "approve", 409, id=plan["id"])
    last = request(c, "chat", id=result["chat"])["messages"][-1]
    assert last["plan"] == plan and last["activity"] == result["activity"]
    assert not any("draft" in event for event in result["activity"])
    request(c, "undo", id=plan["id"])
    assert post(c, "sync")["doc"]["pages"][pid] == original["doc"]["pages"][pid]
    auto = request(c, "generate", mode="agent", approval="review", prompt="新建工作计划")[-1]["finished"][
        "plan"
    ]
    doc = post(c, "sync")["doc"]
    assert doc["home"] == pid and len(doc["pages"]) == 2 and auto["automatic"]
    assert request(c, "settings")["defaults"].get("approval", "ask") == "ask"
    request(c, "generate", 422, mode="agent", approval="skip", prompt="新建工作计划")


def test_no_automatic_edits_without_explicit_private_scope(models):
    app, c, _site, _ = models
    pid = post(c, "sync")["doc"]["home"]

    def proposal(**options):
        args = {
            "mode": "agent",
            "approval": "review",
            "pages": [pid],
            "prompt": "追加一段",
            "remember": True,
        }
        args.update(options)
        return request(c, "generate", **args)[-1]["finished"]["plan"]

    assert proposal(approval="readonly") is None
    request(c, "prefs", defaults={"approval": "readonly"})
    assert proposal() is None
    request(c, "prefs", defaults={"approval": "ask"})
    rev = post(c, "sync")["rev"]
    for card in [proposal(selected="外部文件"), proposal(prompt="创建一个数据库")]:
        assert card["reviewReason"] and not card.get("status")
    other = add(app, c, "teammate")
    other_id = post(other, "sync")["user"]["id"]
    post(c, "grant", page=pid, target=other_id, role=1)
    shared = proposal()
    assert shared["audience"] == "shared" and "共享" in shared["reviewReason"]
    assert "已执行" not in str(shared)
    request(c, "approve", 409, id=shared["id"])
    post(c, "grant", page=pid, target=other_id, role=0)
    public(app, c, pid)
    card = proposal()
    assert card["audience"] == "public" and card["reviewReason"]
    assert "追加的内容" not in str(post(c, "sync"))
    request(c, "approve", id=card["id"], shared=True)
    assert "追加的内容" in str(post(c, "sync"))
    assert post(c, "sync")["rev"] > rev


def test_dashboard_stream_is_a_preview_until_accepted(models):
    _app, c, _site, _ = models
    before = post(c, "sync")
    packets = request(
        c, "generate", mode="agent", approval="review", prompt="创建问题跟踪数据库和看板", remember=True
    )
    assert "finished" in packets[-1], packets[-1]
    ops = [r["activity"]["draft"] for r in packets if "activity" in r and "draft" in r["activity"]]
    card = packets[-1]["finished"]["plan"]
    assert card["reviewReason"] and not card.get("automatic")
    assert [op["tool"] for op in ops] == ["create_database", "create_view", *["create_record"] * 3]
    assert ops == card["operations"] and len({op["database"] for op in ops}) == 1
    assert post(c, "sync")["doc"] == before["doc"]
    request(c, "approve", id=card["id"])
    doc = post(c, "sync")["doc"]
    assert doc["home"] == before["doc"]["home"]
    table = doc["dbs"][ops[0]["database"]]
    assert table["order"] == [op["target"] for op in ops[2:]]
    assert len(doc["pages"][table["page"]]["blocks"][0]["views"]) == 2
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"]["pages"][table["page"]]["trash"]


def test_avatar_and_profile_for_shared_agent(models):
    app, c, _site, _ = models
    peer = add(app, c, "profilepeer")
    to = post(peer, "me")["user"]["id"]
    result = request(
        c, "agent-save", name="资料整理师", avatar="glasses", instruction="只提取时间线", members=[to]
    )
    saved = request(peer, "agents")["agents"][0]
    assert saved["avatar"] == "glasses" and saved["name"] == "资料整理师" and not saved["owner"]
    assert "provider" not in saved and "pages" not in saved
    request(c, "agent-save", 422, name="无效", instruction="测试", avatar="https://example.test/badge.svg")
    request(peer, "agent-save", 403, id=result["id"], name="编辑", instruction="改写")
    changed = request(c, "agent-save", id=result["id"], name="校对", instruction="只校对")
    assert changed["agents"][0]["avatar"] == "glasses"
    assert request(peer, "agents")["agents"] == []


def test_real_step_metadata_and_private_search(models):
    _app, c, _site, _ = models
    pid = post(c, "sync")["doc"]["home"]
    result = request(c, "generate", prompt="查找第一条笔记", pages=[pid], mode="agent", approval="readonly")
    events = [r["activity"] for r in result if "activity" in r]
    assert events[1]["kind"] == "search" and events[1]["count"] >= 1
    assert events[1]["pages"] == [pid]
    assert not result[-1]["finished"]["plan"] and result[-1]["finished"]["activity"] == events
    assert "第一条笔记" not in str(events)


def test_review_existing_text_and_trash_are_always_manual(models):
    _app, c, _site, _ = models
    original = post(c, "sync")["doc"]
    pid = original["home"]
    for prompt, kind in [("改名", "update_page"), ("把页面移入回收站", "trash_page")]:
        result = request(c, "generate", mode="agent", approval="review", prompt=prompt, pages=[pid])[-1]
        card = result["finished"]["plan"]
        assert card["reviewReason"] and "status" not in card
        assert card["operations"][0]["tool"] == kind
        request(c, "discard", id=card["id"])
    assert post(c, "sync")["doc"] == original


def test_review_private_database_write_and_shared_record(models):
    _app, c, _site, _ = models
    create = request(c, "generate", mode="agent", prompt="创建一个数据库")[-1]["finished"]["plan"]
    request(c, "approve", id=create["id"])
    did = create["operations"][0]["database"]
    before = post(c, "sync")["doc"]
    assert before["dbs"][did]["order"] == []
    args = {"mode": "agent", "approval": "review", "dbs": [did], "prompt": "新增一条记录"}
    result = request(c, "generate", **args)[-1]["finished"]
    first = result["plan"]
    assert first["automatic"] and first["status"] == "已执行"
    assert result["activity"][1]["kind"] == "query" and result["activity"][1]["total"] == 0
    pid = first["operations"][0]["record"]
    doc = post(c, "sync")["doc"]
    assert doc["dbs"][did]["order"] == [pid] and doc["pages"][pid]["title"] == "核对选题"
    post(c, "grant", page=pid, target="members", role=1)
    blocked = request(c, "generate", **args)[-1]["finished"]
    assert blocked["plan"]["reviewReason"] and "status" not in blocked["plan"]
    assert post(c, "sync")["doc"]["dbs"][did]["order"] == [pid]


def test_review_invite_and_readonly_guest_do_not_auto_execute(models):
    app, c, _site, _ = models
    pid = post(c, "sync")["doc"]["home"]
    post(c, "invite", kind="guest", page=pid, role=2)
    args = {"mode": "agent", "approval": "review", "pages": [pid], "prompt": "追加一段"}
    card = request(c, "generate", **args)[-1]["finished"]["plan"]
    assert card["audience"] == "shared" and card["reviewReason"]
    guest = add(app, c, "reader_a", kind="guest", page=pid, role=4)
    flags = request(
        guest,
        "provider",
        name="demo",
        base="https://provider.example/v1",
        secret="demo-writing",
        models=["quill"],
        defaults={"agent": {"model": "quill"}},
    )
    assert flags["reviewModes"] == ["readonly", "ask"]
    assert request(guest, "generate", **args)[-1]["finished"]["plan"] is None
    assert "追加的内容" not in str(post(c, "sync")["doc"])


def test_only_plain_private_additions_are_eligible(models):
    from team.access import Scope, account
    from team.agents import Proposal
    from team.ai_review import review_reason

    _app, c, site, _ = models
    original = post(c, "sync")
    pid = original["doc"]["home"]
    with site.db(True) as db:
        scope = Scope(db, account(db, original["user"]["id"]))
        for body in (
            "https://example.test",
            "[打开](https://example.test)",
            "~~~\n" + "x\n" * 33,
            "```py\nprint(1)\n```",
            "|a|b|\n|---|---|\n|x|y|",
        ):
            plan = Proposal(scope, [pid], [])
            plan.prepare("append_markdown", {"page_id": pid, "markdown": body})
            assert review_reason(scope, plan, plan.persist(site, scope), {"prompt": "追加一段"})
        plan = Proposal(scope, [pid], [])
        plan.prepare("append_markdown", {"page_id": pid, "markdown": "下一步"})
        card = plan.persist(site, scope)
        assert not review_reason(scope, plan, card, {"prompt": "追加一段"})
        for value in ("看看这段内容", "不要追加到页面", "请帮我看看需要新增吗？", "do not add anything"):
            assert review_reason(scope, plan, card, {"prompt": value})
        for opt in ("selected", "continue", "agent", "skill", "images"):
            assert review_reason(scope, plan, card, {opt: True, "prompt": "追加一段"})
    assert post(c, "sync")["doc"] == original["doc"]


def test_references_are_opt_in_for_inline_writing(models):
    _app, c, site, _ = models
    state = post(c, "sync")
    pid = state["doc"]["home"]
    result = request(
        c, "generate", mode="writing", originPage=pid, selected="这段文字", prompt="校对", pages=[pid]
    )
    assert result[-1]["finished"]["sources"] == [pid]
    assert result[0]["activity"]["pages"] == [pid]
    assert "已选来源" in site.mock.calls[-1][3].decode()
    post(c, "ai-policy", page=pid, deny=True)
    previous = len(site.mock.calls)
    request(c, "generate", 403, mode="writing", selected="摘录", prompt="润色", pages=[pid])
    assert len(site.mock.calls) == previous


def test_docx_attachment_is_extracted_locally_before_model_call(models):
    from io import BytesIO
    from zipfile import ZipFile

    _app, c, site, _ = models
    source = BytesIO()
    with ZipFile(source, "w") as book:
        book.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>隔离的文档示例</w:t></w:r></w:p></w:body></w:document>'.encode(),
        )
    headers = {"Content-Type": "application/octet-stream", "X-Document-Type": "docx"}
    r = c.post("/api/extract", headers=headers, content=source.getvalue())
    assert r.status_code == 200 and r.json() == {"text": "隔离的文档示例"}
    assert not site.mock.calls
    assert c.post("/api/extract", headers=headers, content=b"corrupted").status_code == 422
    assert not site.mock.calls
    result = request(c, "generate", mode="chat", selected=r.json()["text"], prompt="阅读文件")
    assert "隔离的文档示例" in "".join(row.get("text", "") for row in result)
    assert "欢迎使用无界笔记" not in site.mock.calls[-1][3].decode()


@pytest.mark.parametrize("upstream", ["sse", "plain"])
def test_stream_agent_answer_and_tools(models, upstream):
    _, c, site, _ = models
    before = post(c, "sync")
    site.mock.agent_stream = upstream
    args = {
        "mode": "agent",
        "agentStream": True,
        "prompt": "创建问题跟踪数据库和看板",
        "approval": "review",
        "remember": True,
    }
    packets = request(c, "generate", **args)
    assert "finished" in packets[-1], packets[-1]
    assert all(json.loads(row[3])["stream"] is True for row in site.mock.calls)
    assert len(site.mock.calls) == 6  # No extra request even for a provider that returns plain JSON.
    parts = [p["preview"]["answerDelta"] for p in packets if "preview" in p]
    assert len(parts) >= (2 if upstream == "sse" else 1)
    answer = "".join(p.get("text", "") for p in packets)
    assert "".join(parts) == answer
    assert "arguments_json" not in answer and "问题跟踪" in answer
    result = packets[-1]["finished"]
    assert len(result["plan"]["operations"]) == 5 and result["plan"]["reviewReason"]
    assert all("answerDelta" not in task and "draft" not in task for task in result["activity"])
    assert post(c, "sync")["rev"] == before["rev"]
    history = request(c, "chat", id=result["chat"])["messages"]
    assert history[-1]["text"] == answer
    assert "preview" not in history[-1]


def test_interrupted_stream_cannot_commit_a_reviewed_write(models):
    _, c, site, _ = models
    before = post(c, "sync")
    site.mock.agent_stream = "broken"
    packets = request(
        c,
        "generate",
        mode="agent",
        agentStream=True,
        prompt="新建工作计划",
        approval="review",
        remember=True,
    )
    assert any("draft" in p.get("activity", {}) for p in packets)
    assert any("preview" in p for p in packets)
    assert "error" in packets[-1]
    assert post(c, "sync")["doc"] == before["doc"]
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM plans").fetchone()
        assert not db.execute("SELECT 1 FROM chats").fetchone()


def test_review_receipt_is_scoped_recoverable_and_does_not_repeat_calls(models):
    app, c, site, _ = models
    other = add(app, c, "independent")
    args = {
        "mode": "agent",
        "agentStream": True,
        "remember": True,
        "approval": "review",
        "prompt": "新建一页日程",
        "runId": "demoTask124",
    }
    assert request(c, "review-result", runId=args["runId"]) == {"applied": False}
    result = request(c, "generate", **args)[-1]["finished"]
    count = len(site.mock.calls)
    claim = request(c, "review-result", runId=args["runId"])
    assert claim["applied"] is True
    assert claim["response"]["plan"] == result["plan"] and claim["response"]["chat"] == result["chat"]
    assert request(other, "review-result", runId=args["runId"]) == {"applied": False}
    request(c, "generate", 409, **args)
    assert len(site.mock.calls) == count
    request(c, "undo", id=result["plan"]["id"])
    assert request(c, "review-result", runId=args["runId"])["response"]["plan"]["status"] == "已撤销"
    request(c, "delete-chat", id=result["chat"])
    assert request(c, "review-result", runId=args["runId"]) == {"applied": True}
    assert len(site.mock.calls) == count


def test_review_rechecks_account_policy_between_preview_and_commit(models, monkeypatch):
    import team.ai as endpoint
    from team.access import account
    from team.providers import prefs

    _app, c, site, _ = models
    before = post(c, "sync")
    user = before["user"]["id"]
    run = endpoint.run_agent

    async def switch_mode(*args, **kwargs):
        output = await run(*args, **kwargs)
        with site.db(True) as db:
            prefs(site, db, account(db, user), "prefs", {"defaults": {"approval": "readonly"}})
        return output

    monkeypatch.setattr(endpoint, "run_agent", switch_mode)
    out = request(
        c,
        "generate",
        prompt="新建一页",
        mode="agent",
        approval="review",
        runId="queuedDemo123",
        remember=True,
    )
    assert "只读" in out[-1]["error"]
    assert post(c, "sync")["doc"] == before["doc"]
    assert request(c, "review-result", runId="queuedDemo123") == {"applied": False}
    assert not request(c, "settings")["chats"]


def test_review_concurrent_duplicate_is_applied_once(models, monkeypatch):
    import team.ai as endpoint
    from team.access import Scope, account
    from team.agents import Proposal, approve
    from team.core import uid

    _app, c, site, _ = models
    snap = post(c, "sync")
    first_result = uid()
    run = endpoint.run_agent

    async def finish_original(*args, **kwargs):
        output = await run(*args, **kwargs)
        with site.db(True) as db:
            user = account(db, snap["user"]["id"])
            scope = Scope(db, user)
            original = Proposal(scope, [], [])
            original.prepare("create_page", {"title": "仅一页"})
            card = original.persist(site, scope)
            db.execute(
                "INSERT INTO receipts VALUES(?,?,?,?)", (user.id, "ai:" + first_result, card["id"], "{}")
            )
            approve(site, scope, card["id"], True, automatic=True)
        return output

    monkeypatch.setattr(endpoint, "run_agent", finish_original)
    result = request(c, "generate", mode="agent", approval="review", runId=first_result, prompt="新建一页")
    assert "error" in result[-1] and "未重复" in result[-1]["error"]
    current = post(c, "sync")["doc"]
    assert len(current["pages"]) == len(snap["doc"]["pages"]) + 1
    assert sum(p["title"] == "仅一页" for p in current["pages"].values()) == 1


def test_history_remembers_readonly_but_not_automatic_permission(models):
    _app, c, _site, _ = models
    for mode in ("readonly", "review", "ask"):
        captured = request(c, "generate", mode="agent", prompt="查找示例", approval=mode, remember=True)[-1][
            "finished"
        ]
        msg = request(c, "chat", id=captured["chat"])["messages"][-1]
        assert msg["mode"] == "agent" and msg["readonly"] is (mode == "readonly")
        assert "approval" not in msg
    request(c, "prefs", 403, defaults={"approval": "review"})


def test_shared_page_uses_callers_provider_and_never_a_visitors(models):
    """Two editors, one link visitor, and a browser with both kinds of session."""
    app, owner, site, first = models
    page = post(owner, "sync")["doc"]["home"]
    editor = add(app, owner, "writing_partner", page=page, role=4)
    anonymous, path, view = public(app, owner, page)
    assert view["roles"][page] == 4
    assert first not in str(view)
    request(editor, "generate", 422, prompt="整理选区", originPage=page)
    config = request(
        editor,
        "provider",
        name="For editor",
        base="https://provider.example/v1",
        secret="demo-research",
        models=["atlas"],
        defaults={"chat": {"model": "atlas"}},
    )
    second = config["providers"][0]["id"]
    assert second != first
    for account, mine, theirs, expected in (
        (owner, first, second, "demo-writing"),
        (editor, second, first, "demo-research"),
    ):
        settings = request(account, "settings")
        assert [p["id"] for p in settings["providers"]] == [mine]
        assert "demo-writing" not in str(settings) and "demo-research" not in str(settings)
        assert theirs not in str(post(account, "sync"))
        request(account, "generate", originPage=page, selected="在在这里", skill="proof")
        assert site.mock.calls[-1][2]["Authorization"] == "Bearer " + expected
        n = len(site.mock.calls)
        request(account, "models", 403, id=theirs)
        request(
            account,
            "generate",
            403,
            originPage=page,
            prompt="编辑",
            provider=theirs,
            model="quill",
        )
        request(
            account,
            "provider",
            403,
            id=theirs,
            name="test",
            secret="demo-empty",
            models=[],
        )
        request(
            account,
            "prefs",
            403,
            defaults={"chat": {"model": "atlas", "provider": theirs}},
        )
        assert len(site.mock.calls) == n
    # Even on the same browser, the shared URL always has a separate temporary actor.
    assert editor.get(path + "/").status_code == 200
    public_actor = post(editor, "sync", path=path)["user"]
    assert public_actor["kind"] == "anonymous"
    assert public_actor["id"] != post(editor, "sync")["user"]["id"]
    before = len(site.mock.calls)
    for action in ("settings", "models", "provider", "generate", "test", "agent-run"):
        request(anonymous, action, 401)
        assert anonymous.post(path + "/api/ai", json={"action": action}).status_code == 404
        assert editor.post(path + "/api/ai", json={"action": action}).status_code == 404
        assert (
            editor.post(
                "/api/ai",
                headers={"X-Actor": public_actor["id"]},
                json={"action": action},
            ).status_code
            == 401
        )
    outdated_actor = post(owner, "sync")["user"]["id"]
    assert (
        editor.post(
            "/api/ai",
            headers={"X-Actor": outdated_actor},
            json={"action": "generate", "prompt": "stale tab", "originPage": page},
        ).status_code
        == 401
    )
    post(owner, "ai-policy", page=page, deny=True)
    request(editor, "generate", 403, originPage=page, selected="test", skill="proof")
    assert len(site.mock.calls) == before


ASTRA_REQUEST = dict(
    mode="agent",
    model="gpt-6.3-astra",
    approval="review",
    agentStream=True,
    remember=True,
    prompt="你能创建一个笔记页面吗 帮我创建一个测试笔记页面 里面加一些测试内容 尽量丰富一些",
)


@pytest.mark.parametrize("transfer", ["sse", "plain", "compact", "nonstream"])
def test_responses_agent_creates_one_private_note_and_can_undo(models, transfer):
    _, c, site, _ = models
    site.mock.agent_stream = transfer
    before = post(c, "sync")
    args = {
        **ASTRA_REQUEST,
        "agentStream": transfer != "nonstream",
        "runId": "newPrivatePage1",
    }
    packets = request(c, "generate", **args)
    assert "finished" in packets[-1], packets[-1]
    result = packets[-1]["finished"]
    card = result["plan"]
    assert card["automatic"] and card["status"] == "已执行"
    assert [o["tool"] for o in card["operations"]] == ["create_page"]
    assert len(site.mock.calls) == 2
    for method, url, headers, raw in site.mock.calls:
        assert (method, url) == ("POST", "https://provider.example/v1/responses")
        assert headers["Authorization"] == "Bearer demo-writing"
        body = json.loads(raw)
        assert body["model"] == args["model"] and body["store"] is False
        assert body["stream"] is args["agentStream"]
        assert "previous_response_id" not in body and "conversation" not in body
        assert "欢迎使用" not in raw.decode()
    second = json.loads(site.mock.calls[1][3])
    assert any(
        x.get("type") == "function_call_output" and x["call_id"] == "call_demo" for x in second["input"]
    )
    answer = "".join(p.get("text", "") for p in packets)
    preview = "".join(p["preview"]["answerDelta"] for p in packets if "preview" in p)
    assert "arguments_json" not in answer + preview
    assert preview == (answer if args["agentStream"] else "")
    updated = post(c, "sync")["doc"]
    key = card["operations"][0]["target"]
    assert updated["home"] == before["doc"]["home"]
    assert len(updated["pages"]) == len(before["doc"]["pages"]) + 1
    assert updated["pages"][key]["title"] == "测试笔记" and len(updated["pages"][key]["blocks"]) >= 5
    assert request(c, "review-result", runId=args["runId"])["applied"]
    request(c, "generate", 409, **args)
    assert len(site.mock.calls) == 2
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"]["pages"][key]["trash"]


@pytest.mark.parametrize("transfer", ["broken", "partial-tool", "incomplete"])
def test_responses_agent_incomplete_never_commits_or_replays(models, transfer):
    _, c, site, _ = models
    before = post(c, "sync")
    site.mock.agent_stream = transfer
    result = request(c, "generate", **ASTRA_REQUEST)
    assert "error" in result[-1] and "未写入" in result[-1]["error"]
    assert len(site.mock.calls) == (1 if transfer == "partial-tool" else 2)
    assert post(c, "sync")["doc"] == before["doc"]
    assert not request(c, "settings")["chats"]
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM plans").fetchone()


@pytest.mark.parametrize("status", [400, 401, 403, 413, 429, 500, 503])
def test_responses_provider_errors_are_sanitized_and_not_retried(models, status):
    _, c, site, _ = models
    site.mock.responses_status = status
    result = request(c, "generate", **ASTRA_REQUEST)
    assert "error" in result[-1]
    assert "private" not in str(result) and "demo-writing" not in str(result)
    assert len(site.mock.calls) == 1
    assert not request(c, "settings")["chats"]


@pytest.mark.parametrize("status", [404, 405, 501])
def test_responses_route_missing_falls_back_once_on_same_provider(models, status):
    _, c, site, _ = models
    site.mock.responses_status = status
    result = request(c, "generate", **{**ASTRA_REQUEST, "approval": "ask"})
    assert "finished" in result[-1], result[-1]
    plan = result[-1]["finished"]["plan"]
    assert len(plan["operations"]) == 1 and not plan.get("automatic")
    assert [row[1] for row in site.mock.calls] == [
        "https://provider.example/v1/responses",
        *["https://provider.example/v1/chat/completions"] * 2,
    ]
    assert all(row[2]["Authorization"] == "Bearer demo-writing" for row in site.mock.calls)
    assert all(json.loads(row[3])["model"] == "gpt-6.3-astra" for row in site.mock.calls)


def test_responses_readonly_and_no_shared_autowrite(models):
    _, c, site, _ = models
    page = post(c, "sync")["doc"]["home"]
    readonly = request(c, "generate", **{**ASTRA_REQUEST, "approval": "readonly"})[-1]["finished"]
    assert not readonly.get("plan")
    public(models[0], c, page)
    before = post(c, "sync")
    result = request(c, "generate", **ASTRA_REQUEST, pages=[page])[-1]["finished"]
    assert result["plan"]["reviewReason"] and not result["plan"].get("automatic")
    assert before["doc"] == post(c, "sync")["doc"]


def test_responses_missing_after_tool_call_must_not_replay(models):
    _, c, site, _ = models
    original = site.mock.response_reply

    def after_step(body):
        if any(m.get("type") == "function_call_output" for m in body["input"]):
            site.mock.responses_status = 404
        return original(body)

    site.mock.response_reply = after_step
    before = post(c, "sync")
    result = request(c, "generate", **ASTRA_REQUEST)
    assert any("draft" in p.get("activity", {}) for p in result)
    assert "error" in result[-1]
    assert len(site.mock.calls) == 2
    assert all(row[1].endswith("/responses") for row in site.mock.calls)
    assert before["doc"] == post(c, "sync")["doc"]


@pytest.mark.parametrize("effort", ["auto", "low", "medium", "high", "xhigh", "max"])
def test_astra_effort_on_every_tool_turn_and_chat(models, effort):
    _, c, site, pid = models
    opt = dict(provider=pid, model="gpt-6.3-astra", reasoningEffort=effort)
    result = request(c, "generate", **{**ASTRA_REQUEST, **opt, "approval": "ask"})[-1]
    assert result["finished"]["plan"]["operations"][0]["tool"] == "create_page"
    assert len(site.mock.calls) == 2
    for _, url, _, raw in site.mock.calls:
        body = json.loads(raw)
        assert url.endswith("/responses") and body["store"] is False
        assert (body.get("reasoning") or {}).get("effort") == (effort if effort != "auto" else None)
        assert "reasoning_effort" not in body
    for mode in ["writing", "chat"]:
        for stream in [True, False]:
            packets = request(
                c, "generate", **opt, mode=mode, stream=stream, prompt="请整理", selected="示例"
            )
            assert "finished" in packets[-1] and "".join(e.get("text", "") for e in packets)
            _, url, _, raw = site.mock.calls[-1]
            body = json.loads(raw)
            if effort == "max":
                assert url.endswith("/responses") and body["store"] is False
                assert body["reasoning"]["effort"] == "max" and "reasoning_effort" not in body
                assert "示例" in str(body["input"])
            else:
                assert url.endswith("/chat/completions") and "reasoning" not in body
                if effort != "auto":
                    assert body["reasoning_effort"] == effort
                else:
                    assert "reasoning_effort" not in body


def test_reasoning_preference_user_scene_and_model_boundaries(models):
    app, c, site, pid = models
    opt = dict(provider=pid, model="gpt-6.3-astra", reasoningEffort="high")
    request(c, "prefs", defaults={"chat": opt})
    assert request(c, "settings")["defaults"]["chat"] == opt
    assert "reasoningEffort" not in request(c, "settings")["defaults"]["agent"]
    assert "chat" not in request(add(app, c, "otherprefs"), "settings")["defaults"]
    request(c, "generate", mode="chat", prompt="测试")
    assert json.loads(site.mock.calls[-1][-1])["reasoning_effort"] == "high"
    for changed in [dict(model="quill"), dict(reasoningEffort="auto")]:
        request(c, "generate", mode="chat", prompt="测试", **changed)
        assert "reasoning_effort" not in json.loads(site.mock.calls[-1][-1])
    request(c, "prefs", defaults={"chat": {**opt, "reasoningEffort": "auto"}})
    assert "reasoningEffort" not in request(c, "settings")["defaults"]["chat"]
    site.mock.calls.clear()
    for effort in ["super", "none", False, {"effort": "high"}]:
        request(c, "generate", 422, mode="chat", prompt="测试", reasoningEffort=effort)
        request(c, "prefs", 422, defaults={"chat": {**opt, "reasoningEffort": effort}})
    request(c, "generate", 422, mode="chat", model="quill", reasoningEffort="high", prompt="测试")
    assert not site.mock.calls


def test_max_never_replays_at_a_lower_effort_and_preserves_image_input(models):
    _, c, site, _ = models
    for missing in [404, 400]:
        for mode in ["agent", "chat"]:
            site.mock.calls.clear()
            site.mock.responses_status = missing
            extra = {} if mode == "agent" else {"images": ["data:image/png;base64,QUJD"]}
            answer = request(
                c, "generate", mode=mode, prompt="整理", model="gpt-6.3-astra", reasoningEffort="max", **extra
            )
            assert "思考强度" in answer[-1]["error"] and len(site.mock.calls) == 1
            body = json.loads(site.mock.calls[0][-1])
            assert body["reasoning"]["effort"] == "max"
            if mode == "chat":
                assert body["input"][-1]["content"][-1] == {
                    "type": "input_image",
                    "image_url": "data:image/png;base64,QUJD",
                }
    site.mock.calls.clear()
    site.mock.responses_status = 404
    result = request(c, "generate", **ASTRA_REQUEST, reasoningEffort="xhigh")
    assert result[-1]["finished"]["plan"]
    assert all(json.loads(r[-1])["reasoning_effort"] == "xhigh" for r in site.mock.calls[1:])


def sample_dashboard(c):
    from notebook_api import make_block, make_page
    from test_policies import group_db

    pid, did, r1, r2 = group_db(c, post(c, "sync")["user"]["id"])
    snap = post(c, "sync")
    page = snap["doc"]["pages"][pid]
    dbblock = page["blocks"][-1]
    links = [make_page("快捷入口" + str(i), pid, markdown="子页面私密正文" + str(i)) for i in range(4)]
    page["blocks"] = [
        make_block("h2", "<strong>常用入口</strong>"),
        *(make_block("page", page=p["id"]) for p in links),
        make_block("divider"),
        dbblock,
        make_block(
            "image",
            media={"name": "架构草图", "url": "https://cdn.example/private-binary?x=hidden"},
            caption="示意图",
        ),
        make_block("text", "结尾标志"),
    ]
    commit(c, snap, {pid: page, **{p["id"]: p for p in links}})
    return pid, did, [p["id"] for p in links], (r1, r2)


@pytest.mark.parametrize("model", ["gpt-6.3-astra", "quill"])
def test_whole_dashboard_preview_requires_confirmation_and_undo_is_lossless(models, model):
    _, c, site, _ = models
    pid, did, links, records = sample_dashboard(c)
    post(c, "ai-policy", page=links[-1], deny=True)
    before = post(c, "sync")["doc"]
    args = {
        **ASTRA_REQUEST,
        "model": model,
        "pages": [pid],
        "wholePage": pid,
        "layoutOnly": True,
        "prompt": "把整个页面重新排版",
    }
    packets = request(c, "generate", **args)
    result = packets[-1]["finished"]
    assert result["sources"] == [pid]
    assert any(msg.get("activity", {}).get("kind") == "read" for msg in packets)
    plan = result["plan"]
    assert not plan.get("automatic") and plan["reviewReason"]
    assert plan["operations"][0]["tool"] == "format_page"
    for _, _, _, raw in site.mock.calls:
        wire = json.dumps(json.loads(raw), ensure_ascii=False)
        assert all(ok in wire for ok in ["常用入口", "快捷入口0", "清单", "全部", "结尾标志", "示意图"])
        for secret in [
            "子页面私密正文",
            "保密",
            "快捷入口3",
            "private-binary",
            "初始值",
            *records,
            *links,
            did,
        ]:
            assert secret not in wire
    assert post(c, "sync")["doc"] == before
    request(c, "approve", id=plan["id"])
    doc = post(c, "sync")["doc"]
    current = doc["pages"][pid]
    assert current["font"] == "serif" and current["full"]
    assert doc["dbs"] == before["dbs"]
    assert [b["id"] for b in current["blocks"]] == [b["id"] for b in before["pages"][pid]["blocks"]]
    assert [b.get("html") for b in current["blocks"]] == [
        b.get("html") for b in before["pages"][pid]["blocks"]
    ]
    assert [b["side"] for b in current["blocks"][1:5]] == [0, 0, 1, 1]
    assert current["blocks"][6:] == before["pages"][pid]["blocks"][6:]
    request(c, "undo", id=plan["id"])
    assert post(c, "sync")["doc"] == before


def test_whole_dashboard_chat_requires_named_source_and_respects_ai_restriction(models):
    app, c, site, _ = models
    pid, did, links, records = sample_dashboard(c)
    args = dict(mode="chat", prompt="整个页面啊")
    request(c, "generate", **args)
    assert "常用入口" not in site.mock.calls[-1][-1].decode()
    request(c, "generate", **args, pages=[pid], wholePage=pid)
    payload = site.mock.calls[-1][-1].decode()
    assert "快捷入口1" in payload and "结尾标志" in payload and "清单" in payload
    assert "子页面私密正文" not in payload and "保密" not in payload
    site.mock.calls.clear()
    request(c, "generate", 422, **args, wholePage=pid)
    request(c, "generate", 422, **args, pages=[pid], wholePage=links[0])
    request(c, "generate", 422, **args, pages=[pid], wholePage=pid, search=True)
    request(c, "generate", 403, **args, pages=[pid], wholePage=pid, layoutOnly=True)
    request(
        c,
        "generate",
        403,
        mode="agent",
        prompt="排版",
        pages=[pid],
        wholePage=pid,
        layoutOnly=True,
        approval="readonly",
    )
    other = add(app, c, "otherdesign")
    private = post(other, "sync")["doc"]["home"]
    request(c, "generate", 403, **args, pages=[private], wholePage=private)
    post(c, "ai-policy", page=pid, deny=True)
    request(c, "generate", 403, **args, pages=[pid], wholePage=pid)
    assert not site.mock.calls


def test_layout_tool_cannot_rewrite_content_or_escape_scope(models):
    from team.access import Scope, account
    from team.agents import Proposal
    from notebook_api import APIError

    _, c, site, _ = models
    pid, did, links, records = sample_dashboard(c)
    state = post(c, "sync")
    ids = [b["id"] for b in state["doc"]["pages"][pid]["blocks"]]
    with site.db() as db:
        scope = Scope(db, account(db, state["user"]["id"]))
        plan = Proposal(scope, [pid, links[0]], [], whole=pid, layout_only=True)
        for operation, opts in [
            ("update_page", {"title": "unauthorized"}),
            ("append_markdown", {"markdown": "unauthorized"}),
            ("trash_page", {}),
            ("edit_block", {"block_id": ids[0], "text": "unauthorized"}),
            ("format_page", {"page_id": links[0], "full": True}),
            ("format_page", {"font": "url(bad)"}),
            ("format_page", {"blocks": [{"block_id": ids[0], "html": "<script>"}]}),
            ("format_page", {"blocks": [{"block_id": ids[1], "type": "text"}]}),
            ("format_page", {"blocks": [{"block_id": ids[0], "color": "other"}]}),
            ("format_page", {"columns": [{"left": [ids[1]], "right": [ids[3]]}]}),
            ("format_page", {"columns": [{"left": [ids[1]], "right": [ids[1]]}]}),
            ("reorder_blocks", {"block_ids": ids[1:]}),
        ]:
            with pytest.raises((Problem, APIError)):
                plan.prepare(operation, {"page_id": pid, **opts})
            assert not plan.operations and plan.original == plan.doc
        plan.prepare("reorder_blocks", {"page_id": pid, "block_ids": [ids[0], ids[2], ids[1], *ids[3:]]})
        assert plan.doc["pages"][pid]["blocks"][1]["id"] == ids[2]
        assert plan.original != plan.doc


@pytest.mark.parametrize("mode,model", [("chat", "quill"), ("agent", "quill"), ("agent", "gpt-6.3-astra")])
def test_dragged_scope_projections_plans_and_safe_undo(models, mode, model):
    _, c, site, _ = models
    pid, did, links, records = sample_dashboard(c)
    before = post(c, "sync")["doc"]
    blocks = before["pages"][pid]["blocks"]
    ids = [blocks[i]["id"] for i in (0, 1)]
    args = dict(mode=mode, model=model, prompt="请美化选中的区块", pages=[pid], wholePage=pid, blockIds=ids)
    answer = request(c, "generate", **args)[-1]["finished"]
    assert site.mock.calls
    for msg in site.mock.calls:
        wire = msg[-1].decode()
        assert "常用入口" in wire and "快捷入口0" in wire
        assert all(
            x not in wire
            for x in ("子页面私密正文", "快捷入口1", "结尾标志", "示意图", blocks[-1]["id"], did, *records)
        )
    if mode == "agent":
        plan = answer["plan"]
        assert not plan.get("automatic")
        assert post(c, "sync")["doc"] == before
        request(c, "approve", id=plan["id"])
        actual = post(c, "sync")["doc"]["pages"][pid]["blocks"]
        assert all(b["color"] == "blue" and b["bg"] for b in actual[:2])
        assert actual[2:] == blocks[2:]
        request(c, "undo", id=plan["id"])
        assert post(c, "sync")["doc"] == before
    site.mock.calls.clear()
    for invalid, status in [([], 422), ([ids[0], ids[0]], 422), ([pid], 409), (None, 422)]:
        request(c, "generate", status, **{**args, "blockIds": invalid})
    assert not site.mock.calls


def test_selection_is_a_write_boundary_even_for_other_attached_pages_and_replace_all(models):
    from notebook_api import APIError, make_block
    from team.access import Scope, account
    from team.agents import Proposal

    _, c, site, _ = models
    pid, _, links, _ = sample_dashboard(c)
    state = post(c, "sync")
    page = state["doc"]["pages"][pid]
    first = make_block("text", "测试重复")
    table = make_block("table", widths=[160, 160], cells=[["示例", "原文"], ["内容", "保留"]])
    last = make_block("text", "测试重复")
    page["blocks"].extend([first, table, last])
    commit(c, state, {pid: page})
    with site.db() as db:
        scope = Scope(db, account(db, state["user"]["id"]))
        plan = Proposal(scope, [pid, links[0]], [], whole=pid, block_ids=[first["id"], table["id"]])
        for operation, opts in [
            ("append_markdown", {"markdown": "追加"}),
            ("edit_block", {"block_id": last["id"], "text": "hidden"}),
            ("update_page", {"title": "forbidden"}),
            ("format_page", {"font": "serif"}),
            ("trash_page", {}),
            ("replace_text", {"page_id": links[0], "old": "A", "new": "B"}),
            ("reorder_blocks", {"block_ids": [last["id"], first["id"]]}),
            ("update_table", {"block_id": table["id"], "header": True}),
        ]:
            with pytest.raises((Problem, APIError)):
                plan.prepare(operation, {"page_id": pid, **opts})
            assert plan.original == plan.doc
        plan.prepare("replace_text", dict(page_id=pid, old="测试", new="改动", all=True))
        plan.prepare(
            "update_table",
            dict(page_id=pid, block_id=table["id"], cells=[dict(row=1, column=0, text="单元格")]),
        )
        applied = plan.doc["pages"][pid]["blocks"]
        assert "改动" in applied[-3]["html"]
        assert applied[-2]["cells"][1] == ["单元格", "保留"]
        assert applied[-1]["html"] == "测试重复"


def test_weekday_routines_keep_local_clock_across_dst_and_skip_missed_runs():
    from datetime import datetime
    from team.automation import next_schedule, schedule_zone

    zone = schedule_zone("America/New_York")
    stamp = lambda date: int(datetime.fromisoformat(date).replace(tzinfo=zone).timestamp() * 1000)
    config = dict(timeZone=zone.key, interval=1440, next=stamp("2026-03-06T09:05"), weekdays=True)
    assert next_schedule(config, config["next"]) == stamp("2026-03-09T09:05")
    assert next_schedule(config, stamp("2026-03-22T18:12")) == stamp("2026-03-23T09:05")
    assert next_schedule({**config, "interval": 10080, "weekdays": False}, config["next"]) == stamp(
        "2026-03-13T09:05"
    )
    assert next_schedule({"interval": 60, "next": 13}, 13 + 60100000) == 13 + 17 * 3600000
    with pytest.raises(Problem):
        schedule_zone("NoSuch/Place")


def test_routine_pause_owner_and_weekdays(models):
    from datetime import datetime
    from team.automation import pickup, schedule_zone

    app, c, site, provider = models
    pid = post(c, "sync")["doc"]["home"]
    other = add(app, c, "jobvisitor")
    zone = schedule_zone("Asia/Shanghai")
    weekend = int(datetime(2030, 1, 5, 9, tzinfo=zone).timestamp() * 1000)
    fields = dict(
        name="周报",
        instruction="总结此页",
        provider=provider,
        model="quill",
        enabled=False,
        trigger="schedule",
        pages=[pid],
        timeZone=zone.key,
        weekdays=True,
        interval=1440,
        next=weekend,
    )
    item = request(c, "agent-save", **fields)
    cfg = item["agents"][0]
    assert cfg["next"] == weekend + 2 * 86400000 and not cfg["enabled"]
    request(c, "agent-run", 422, id=item["id"])
    request(c, "agent-save", 422, **{**fields, "timeZone": "Invalid/NotFound"})
    request(c, "agent-save", 422, **{**fields, "interval": 60})
    fields.update(id=item["id"], enabled=True)
    request(c, "agent-save", **fields)
    request(other, "agent-pause", 403, id=item["id"])
    request(c, "agent-run", id=item["id"])
    paused = request(c, "agent-pause", id=item["id"])
    assert not paused["agents"][0]["enabled"] and paused["jobs"][0]["status"] == "failed"
    assert not pickup(site)
    assert not site.mock.calls


def test_individual_record_text_without_database_scope_preserves_siblings_and_parent(models):
    _, c, site, _ = models
    pid, did, links, (r1, r2) = sample_dashboard(c)
    before = post(c, "sync")["doc"]
    bid = before["pages"][r1]["blocks"][0]["id"]
    answer = request(
        c,
        "generate",
        mode="agent",
        prompt="美化选中区块",
        pages=[r1],
        wholePage=r1,
        blockIds=[bid],
        layoutOnly=True,
    )[-1]["finished"]
    for item in site.mock.calls:
        data = item[-1].decode()
        assert all(value not in data for value in (r2, did, pid, "常用入口", "保密", "初始值"))
    key = answer["plan"]["id"]
    request(c, "approve", id=key)
    after = post(c, "sync")["doc"]
    assert after["dbs"] == before["dbs"]
    assert after["pages"][r1]["blocks"][0]["color"] == "blue"
    assert after["pages"][r1]["props"] == before["pages"][r1]["props"]
    assert all(p == after["pages"][i] for i, p in before["pages"].items() if i != r1)
    request(c, "undo", id=key)
    assert post(c, "sync")["doc"] == before


def test_scheduled_routine_one_private_result_and_no_writes(models):
    import asyncio
    from team.automation import pickup, work
    from team.core import now

    app, c, site, provider = models
    other = add(app, c, "noroutine")
    pid, did, links, records = sample_dashboard(c)
    before = post(c, "sync")["doc"]
    args = dict(
        name="工作台汇总",
        instruction="汇总当前页面",
        provider=provider,
        model="gpt-6.3-astra",
        reasoningEffort="high",
        enabled=True,
        trigger="schedule",
        routine=True,
        pages=[pid],
        timeZone="Asia/Shanghai",
        interval=1440,
        next=now() - 6000,
    )
    request(c, "agent-save", 422, **args, members=[post(other, "sync")["user"]["id"]])
    request(c, "agent-save", **args)
    job = pickup(site)
    assert job and not pickup(site)
    asyncio.run(work(site, job))
    status = request(c, "agents")
    assert status["agents"][0]["next"] > now()
    assert len(status["jobs"]) == 1 and status["jobs"][0]["status"] == "done"
    assert request(other, "agents")["jobs"] == [] and request(other, "agents")["agents"] == []
    request(other, "chat", 403, id=status["jobs"][0]["info"])
    assert post(c, "sync")["doc"] == before
    assert site.mock.calls
    data = json.loads(site.mock.calls[-1][-1])
    assert data["reasoning"]["effort"] == "high"
    assert all(tool["name"] != "propose" for tool in data["tools"])
    wire = json.dumps(data, ensure_ascii=False)
    assert "常用入口" in wire and all(
        s not in wire for s in ("子页面私密正文", "保密", "private-binary", *records)
    )


def test_site_icon_is_served_to_logged_out_visitors_without_note_access(models):
    from conftest import connect
    from pathlib import Path

    app, _, _, _ = models
    visitor = connect(app)
    entry = visitor.get("/")
    assert entry.status_code == 200
    for asset in ("boundless.svg", "apple-touch-icon.png", "favicon.ico"):
        path = "/" + asset + "?v=2"
        assert path in entry.text
        response = visitor.get(path)
        assert response.status_code == 200 and response.headers["content-type"].startswith("image/")
        assert response.content == (Path(__file__).resolve().parents[2] / "public" / asset).read_bytes()
    assert visitor.get("/other.png").status_code == 404
    request(visitor, "settings", 401)


@pytest.mark.parametrize(
    "mode,model,effort",
    [
        ("chat", "quill", None),
        ("agent", "quill", None),
        ("agent", "gpt-6.3-astra", "high"),
        ("chat", "gpt-6.3-astra", "max"),
    ],
)
def test_thread_remembers_the_first_instruction_and_answer_when_modes_change(models, mode, model, effort):
    app, c, site, _ = models
    pid = post(c, "sync")["doc"]["home"]
    first = "整页方案的第一条要求是保持孔雀蓝"
    result = request(c, "generate", mode="chat", prompt=first, remember=True, pages=[pid], wholePage=pid)[-1][
        "finished"
    ]
    key = result["chat"]
    response = request(c, "chat", id=key)["messages"][-1]["text"]
    assert response
    for i in range(6):
        result = request(c, "generate", mode="chat", prompt=f"补充第{i}次要求", chat=key, remember=True)[-1][
            "finished"
        ]
        assert result["chat"] == key and result["historyCount"] == i + 1
    site.mock.calls.clear()
    opts = dict(
        mode=mode,
        model=model,
        reasoningEffort=effort,
        remember=True,
        chat=key,
        prompt="我最开始怎么说的？",
        approval="readonly",
    )
    result = request(c, "generate", **opts)[-1]["finished"]
    assert result["historyCount"] == 7 and not result["historyCompacted"] and not result["historyRestricted"]
    assert site.mock.calls
    for call in site.mock.calls:
        wire = call[3].decode()
        assert (
            first in wire
            and json.dumps(response, ensure_ascii=False)[1:-1] in wire
            and "补充第5次要求" in wire
        )
        data = json.loads(wire)
        messages = data.get("messages", data.get("input"))
        roles = [msg.get("role") for msg in messages if msg.get("role") in {"user", "assistant"}]
        assert roles[:15] == ["user", "assistant"] * 7 + ["user"]
        assert "对话记录" not in wire
    site.mock.calls.clear()
    result = request(c, "generate", mode="chat", prompt="另开一个话题", remember=True)[-1]["finished"]
    assert not result["historyCount"] and result["chat"] != key
    assert first not in site.mock.calls[0][-1].decode()
    post(c, "ai-policy", page=pid, deny=True)
    result = request(c, "generate", mode="chat", prompt="现在呢", chat=key)[-1]["finished"]
    assert result["historyRestricted"] and first not in site.mock.calls[-1][-1].decode()


def test_thread_long_storage_tool_lookup_and_private_boundary(models):
    from team.ai import store_chat
    from team.access import account, Scope
    from team.conversation import Conversation

    app, c, site, _ = models
    identity = post(c, "sync")["user"]["id"]
    key = None
    first = "首轮的不可丢失目标：" + ("开头" * 8200) + "第一个目标终点"
    with site.db(True) as db:
        u = account(db, identity)
        for i in range(72):
            key = store_chat(
                site,
                db,
                u,
                key,
                first if i == 0 else f"问题标识{i}" + ("例" * 370),
                dict(
                    role="assistant",
                    text=f"第{i}次结论"
                    + ("答" * 800)
                    + ("金盏花标记" if i == 41 else "")
                    + ("答" * 800)
                    + f"回复末尾{i}",
                ),
            )
        assert first.encode() not in db.execute("SELECT data FROM chats WHERE id=?", (key,)).fetchone()[0]
    history = request(c, "chat", id=key)["messages"]
    assert len(history) == 144 and history[0]["text"] == first
    with site.db() as db:
        scope = Scope(db, account(db, identity))
        mem = Conversation(history, scope, "第19轮和最开始的目标")
        assert mem.compacted and len(mem.turns) == 72
        assert sum(len(x["content"]) for x in mem.context) < 96000
        assert mem.context[0]["content"] == first and "回复末尾71" in mem.context[-1]["content"]
        assert "问题标识18" in json.dumps(mem.context, ensure_ascii=False)
        assert "回复末尾41" in mem.read(42)
        assert "问题标识39" in mem.read(query="问题标识39")
        assert "error" in mem.read(73)
    site.mock.read_turn = 42
    result = request(
        c,
        "generate",
        mode="agent",
        chat=key,
        model="gpt-6.3-astra",
        approval="readonly",
        prompt="对照整段对话最先的指令",
        remember=True,
    )[-1]["finished"]
    data = json.loads(site.mock.calls[-1][-1])
    assert first in json.dumps(data, ensure_ascii=False)
    assert result["historyCompacted"] and result["historyCount"] == 72
    assert "read_conversation" in [t["name"] for t in data["tools"]]
    assert len(site.mock.calls) == 2 and "金盏花标记" not in site.mock.calls[0][3].decode()
    assert any(
        "金盏花标记" in str(msg.get("output"))
        for msg in data["input"]
        if msg.get("type") == "function_call_output"
    )
    assert len(request(c, "chat", id=key)["messages"]) == 146
    other = add(app, c, "otherthread")
    second = request(
        other,
        "provider",
        name="demo",
        base="https://provider.example/v1",
        secret="demo-writing",
        models=["quill"],
    )
    site.mock.calls.clear()
    request(
        other,
        "generate",
        403,
        mode="chat",
        provider=second["providers"][0]["id"],
        model="quill",
        chat=key,
        prompt="读第一句",
    )
    assert not site.mock.calls


def test_thread_includes_plan_status_but_not_approval_or_old_tool_arguments(models):
    _, c, site, _ = models
    first = request(c, "generate", mode="agent", model="gpt-6.3-astra", remember=True, prompt="创建测试笔记")[
        -1
    ]["finished"]
    again = dict(mode="chat", prompt="完成了吗？", chat=first["chat"])
    request(c, "generate", **again)
    body = site.mock.calls[-1][-1].decode()
    assert "等待用户确认" in body and first["plan"]["id"] not in body
    request(c, "approve", id=first["plan"]["id"])
    request(c, "generate", **again)
    assert "已执行" in site.mock.calls[-1][-1].decode()
    request(c, "undo", id=first["plan"]["id"])
    request(c, "generate", **again)
    assert "已撤销" in site.mock.calls[-1][-1].decode()


def test_iter8_delete_chat_cleans_page_consent_invalid_chat_id_and_silent_transcribe(models):
    _, c, site, _ = models
    # Invalid / missing chat id returns clean 422 instead of 500 KeyError
    request(c, "chat", 422)

    # Create a chat and insert a page consent row, then delete-chat -> consent row must be cleaned up
    first = request(c, "generate", mode="chat", prompt="你好", remember=True)[-1]["finished"]
    cid = first["chat"]
    state = post(c, "sync")
    pid = state["doc"]["home"]
    uid = state["user"]["id"]
    with site.db(True) as db:
        db.execute(
            "INSERT INTO ai_page_consent(user,chat,pid,access,audience) VALUES(?,?,?,?,?)",
            (uid, cid, pid, state["access"], "private"),
        )
        assert db.execute("SELECT COUNT(*) FROM ai_page_consent WHERE chat=?", (cid,)).fetchone()[0] == 1

    request(c, "delete-chat", id=cid)
    with site.db() as db:
        assert db.execute("SELECT COUNT(*) FROM ai_page_consent WHERE chat=?", (cid,)).fetchone()[0] == 0

    # Silent/empty audio transcription with uppercase/spaced Content-Type succeeds with empty text instead of 422
    import asyncio, contextlib, httpcore
    orig_mock = site.mock
    @contextlib.asynccontextmanager
    async def silent_mock(method, url, headers, content):
        if "/audio/transcriptions" in url:
            yield httpcore.Response(200, content=b'{"text":""}')
            return
        async with orig_mock(method, url, headers, content) as resp:
            yield resp
    site.mock = silent_mock
    try:
        tr = c.post(
            "/api/transcribe",
            content=b"RIFF0000WAVEfmt ",
            headers={"Origin": "http://testserver", "X-Boundless": "1", "Content-Type": " AUDIO/WAV ; charset=binary"},
        )
        assert tr.status_code == 200, tr.text
        assert tr.json() == {"text": ""}
    finally:
        site.mock = orig_mock
def test_wave18_ai_sse_null_error_trailing_chunk_and_responses_fallback(models):
    _, c, site, pid = models
    import asyncio, contextlib, httpcore
    from team.providers import Gateway, GatewayEvents
    from team.conversation import excerpt

    # 1. Conversation excerpt never doubles or leaks full text for tiny/zero/negative budgets
    sample = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    assert excerpt(sample, 0) == ""
    assert excerpt(sample, -5) == ""
    assert len(excerpt(sample, 10)) <= 10
    assert len(excerpt(sample, 14)) <= 14
    assert len(excerpt(sample, 16)) <= 16
    assert excerpt(sample, 14) == sample[:14]

    # 2. Gateway.complete tolerates "error": null, "delta": null, and leading-whitespace trailing SSE line
    @contextlib.asynccontextmanager
    async def sse_quirk_mock(method, url, headers, content):
        chunks = [
            b'data: {"choices":[{"index":0,"delta":null}],"error":null}\n\n',
            b'data: {"choices":[{"index":0,"delta":{"content":"hello "}}],"error":null}\n\n',
            b'\r\ndata: {"choices":[{"index":0,"delta":{"content":"world"}}],"error":null}',
        ]
        async def gen():
            for ch in chunks:
                yield ch
        yield httpcore.Response(200, content=gen())

    gw = Gateway("https://relay.example/v1", "demo-writing", "gpt-5", mock=sse_quirk_mock)
    async def collect():
        return "".join([part async for part in gw.complete([{"role": "user", "content": "hi"}], True)])
    assert asyncio.run(collect()) == "hello world"

    # 3. GatewayEvents.iter_events handles leading-whitespace trailing SSE frame cleanly
    @contextlib.asynccontextmanager
    async def events_tail_mock(method, url, headers, content):
        async def gen():
            yield b'\r\ndata: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}'
        yield httpcore.Response(200, content=gen())

    gw2 = Gateway("https://relay.example/v1", "demo-writing", "gpt-5", mock=events_tail_mock)
    async def collect_events():
        return [frame async for frame in GatewayEvents(gw2, {"model": "gpt-5", "messages": [], "stream": True})]
    frames = asyncio.run(collect_events())
    assert any(b'"ok"' in f for f in frames) and frames[-1] == b"data: [DONE]\n\n"

    # 4. Responses-only gateway (404 on /chat/completions) works for action="test", chat/writing, and agent mode
    orig_mock = site.mock
    seen_urls = []
    @contextlib.asynccontextmanager
    async def responses_only_mock(method, url, headers, content):
        seen_urls.append(url)
        if url.endswith("/chat/completions"):
            yield httpcore.Response(404, content=b'{"error":"not found"}')
            return
        if url.endswith("/responses"):
            body = json.loads(content)
            resp = {
                "id": "resp_1",
                "status": "completed",
                "output": [{"type": "message", "status": "completed", "content": [{"type": "output_text", "text": "OK from responses"}]}],
            }
            if body.get("stream"):
                payload_bytes = (
                    b'data: {"type":"response.output_text.delta","delta":"OK from responses"}\n\n'
                    + b"data: " + json.dumps({"type": "response.completed", "response": resp}).encode() + b"\n\n"
                )
                yield httpcore.Response(200, content=payload_bytes)
            else:
                yield httpcore.Response(200, content=json.dumps(resp).encode())
            return
        async with orig_mock(method, url, headers, content) as r:
            yield r

    site.mock = responses_only_mock
    try:
        # test endpoint falls back from /chat/completions -> /responses
        seen_urls.clear()
        res = request(c, "test", id=pid, model="gpt-5-codex")
        assert res == {"ok": True}
        assert seen_urls == ["https://provider.example/v1/chat/completions", "https://provider.example/v1/responses"]

        # chat/writing complete() falls back from /chat/completions -> /responses
        seen_urls.clear()
        packets = request(c, "generate", provider=pid, model="gpt-5-codex", mode="writing", prompt="你好", selected="测试")
        assert "finished" in packets[-1]
        assert "OK from responses" in "".join(p.get("text", "") for p in packets)
        assert seen_urls == ["https://provider.example/v1/chat/completions", "https://provider.example/v1/responses"]

        # agent mode Turn.invoke() falls back once from /chat/completions -> /responses
        seen_urls.clear()
        apackets = request(c, "generate", provider=pid, model="gpt-5-codex", mode="agent", approval="readonly", prompt="总结一下")
        assert "finished" in apackets[-1]
        assert "OK from responses" in "".join(p.get("text", "") for p in apackets)
        assert seen_urls == ["https://provider.example/v1/chat/completions", "https://provider.example/v1/responses"]
    finally:
        site.mock = orig_mock


def test_wave18_ai_prefs_validation_review_result_and_automation_mentions(models):
    _, c, site, pid = models
    state = post(c, "sync")
    home_id = state["doc"]["home"]
    uid = state["user"]["id"]

    # 1. delete-provider missing id returns 422 instead of 500 KeyError
    request(c, "delete-provider", 422)
    # models: null is accepted cleanly and defaults slot null clears cleanly
    request(c, "provider", id=pid, name="demo", models=None, defaults={"writing": None})

    # 2. review-result returns applied: True gracefully when chat row is missing/evicted
    with site.db(True) as db:
        db.execute("INSERT INTO receipts VALUES(?,?,?,?)", (uid, "ai:run_evicted_1234", "plan_evicted", "{}"))
        db.execute("INSERT INTO plan_chat VALUES(?,?,?)", ("plan_evicted", uid, "missing_chat_id_12345678"))
    assert request(c, "review-result", runId="run_evicted_1234") == {"applied": True}

    # 3. Manual agent with model=None and reasoningEffort="auto" saves cleanly without 422
    saved_manual = request(
        c,
        "agent-save",
        name="手册助手",
        instruction="协助整理手册",
        trigger="manual",
        provider=None,
        model=None,
        reasoningEffort="auto",
    )
    assert any(a["id"] == saved_manual["id"] for a in saved_manual["agents"])

    # 4. Automation @mention trigger supports full-width ＠ and avoids prefix substring false positives
    a_short = request(
        c,
        "agent-save",
        name="AI",
        instruction="处理评论",
        trigger="mention",
        enabled=True,
        pages=[home_id],
        provider=pid,
        model="writer-1",
    )
    # Substring "@AI助手" must NOT trigger agent named "AI"
    post(c, "comment", page=home_id, body="请 @AI助手 看一下")
    assert not any(j["agent"] == a_short["id"] for j in request(c, "agents")["jobs"])

    # Full-width "＠AI" MUST trigger agent named "AI"
    post(c, "comment", page=home_id, body="请 ＠AI 帮忙整理一下")
    assert any(j["agent"] == a_short["id"] for j in request(c, "agents")["jobs"])
def test_wave19_ai_native_charts_page_design_and_shared_agents_guards(models):
    _, c, site, pid = models
    import notebook_api as api
    from team.access import Scope, account
    from team.agents import Proposal
    from team.ai_edits import edit_kind
    from team.page_design import format_page
    from team import shared_agents

    # 1. Chart creation wording is classified as an explicit edit (not discuss/append)
    assert edit_kind("帮我给这个页面做一个柱状图") == "edit"
    assert edit_kind("请给当前页画一个条形图") == "edit"
    assert edit_kind("在页面里添加一个折线图") == "edit"
    assert edit_kind("请把数据整理成环形图") == "edit"

    state = post(c, "sync")
    home_id = state["doc"]["home"]
    uid_val = state["user"]["id"]

    # 2. Proposal.prepare supports create_database with layout="chart", chart="column"|"bar", group_by, chart_value
    with site.db() as db:
        u = account(db, uid_val)
        s = Scope(db, u)
        plan = Proposal(s, [home_id], [], True, whole=home_id)
        plan.prefer_chart = "column"
        created = plan.prepare(
            "create_database",
            {
                "page_id": home_id,
                "title": "月度销售额",
                "title_column": "月份",
                "columns": [{"name": "销售额", "type": "number"}],
            },
        )
        assert created["view"]["layout"] == "chart"
        assert created["view"]["chart"] == "column"
        assert created["view"]["name"] == "柱状图"
        assert created["view"]["group"] == "title"
        num_col_id = next(col["id"] for col in created["columns"] if col["name"] == "销售额")
        assert created["view"]["chartValue"] == num_col_id

        # Explicit horizontal bar chart + create_record populates real chart data
        r1 = plan.prepare("create_record", {"database_id": created["database_id"], "title": "1月", "properties": {"销售额": 120}})
        r2 = plan.prepare("create_record", {"database_id": created["database_id"], "title": "2月", "properties": {"销售额": 240}})
        assert r1["properties"]["销售额"] == 120 and r2["properties"]["销售额"] == 240

        v_bar = plan.prepare(
            "create_view",
            {"database_id": created["database_id"], "name": "横向条形图", "layout": "chart", "chart": "bar", "group_by": "月份", "chart_value": "销售额"},
        )
        assert v_bar["view"]["layout"] == "chart" and v_bar["view"]["chart"] == "bar" and v_bar["view"]["chartValue"] == num_col_id

    # 3. format_page protects embedded agentId callout blocks and clears stale columnRatio
    agent_block = api.make_block("callout", "嵌入代理", emoji="✦", agentId="ag_123")
    b1 = api.make_block("text", "左栏", columns="grp1", side=0, columnRatio=0.35)
    b2 = api.make_block("text", "右栏", columns="grp1", side=1, columnRatio=0.65)
    fake_doc = {
        "pages": {
            "p1": {
                "id": "p1",
                "title": "测试页",
                "blocks": [agent_block, b1, b2],
                "updated": 1,
            }
        },
        "dbs": {},
    }
    with pytest.raises(Problem):
        format_page(fake_doc, {"page_id": "p1", "blocks": [{"block_id": agent_block["id"], "type": "text"}]})
    format_page(fake_doc, {"page_id": "p1", "columns": []})
    assert "columns" not in b1 and "side" not in b1 and "columnRatio" not in b1
    assert "columns" not in b2 and "side" not in b2 and "columnRatio" not in b2

    # 4. shared_agents.recent tolerates pending run with NULL done timestamp
    saved_agent = request(c, "agent-save", name="图表助手", instruction="做图", trigger="manual")
    with site.db(True) as db:
        db.execute(
            "INSERT INTO agent_runs(id,agent,runner,started,status,done) VALUES(?,?,?,?,?,?)",
            ("run_null_done_1", saved_agent["id"], uid_val, 1000, "pending", None),
        )
        rows = shared_agents.recent(db, account(db, uid_val))
        hit = next(r for r in rows if r["name"] == "图表助手")
        assert hit["status"] == "expired"
