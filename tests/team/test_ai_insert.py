"""Current-page append requests, explicit grants and conflict-aware undo."""

import json
from types import SimpleNamespace

import httpcore
import pytest
from conftest import add, commit, post, public, request
from test_agent_graph import Script, call, proposal

from notebook_api import make_block
from team.ai_edits import edit_kind, request_kind


def at_end(pid, value="新写的一句话。"):
    return call(
        "propose", dict(operation="append_markdown", arguments_json={"page_id": pid, "markdown": value})
    )


def example(c):
    state = post(c, "sync")
    pid = state["doc"]["home"]
    page = state["doc"]["pages"][pid]
    page["blocks"] = [make_block("text", "已有内容 " + str(i)) for i in range(80)]
    commit(c, state, {pid: page})
    return pid


def append_req(pid, **overrides):
    return (
        dict(mode="agent", remember=True, pages=[pid], wholePage=pid, prompt="在这个页面最后随便加一句话")
        | overrides
    )


def authorize(site, c, pid, *, remember=True):
    site.mock = Script(at_end(pid), "已准备预览。")
    res = request(c, "generate", **append_req(pid))[-1]["finished"]
    plan = res["plan"]
    assert plan["rememberPage"] == pid
    if plan["audience"] == "public":
        request(c, "approve", 409, id=plan["id"], rememberPage=remember)
    ack = request(c, "approve", id=plan["id"], shared=True, rememberPage=remember)
    assert bool(ack.get("rememberPage")) == remember
    return res["chat"], plan


@pytest.mark.parametrize("shared", [False, True])
def test_request_is_a_real_change_and_followup_respects_choice(models, shared):
    app, c, site, _ = models
    pid = example(c)
    if shared:
        public(app, c, pid)
    chat, card = authorize(site, c, pid)
    assert card["audience"] == ("public" if shared else "private")
    assert request(c, "chat", id=chat)["pageConsent"] == {pid: card["audience"]}
    site.mock = Script(at_end(pid, "接下来的一句。"), "新增预览")
    body = append_req(pid, chat=chat, approval="page", runId="once0099", prompt="再加一行")
    result = request(c, "generate", **body)[-1]["finished"]
    follow = result["plan"]
    assert follow["automatic"] and follow["usedPageConsent"] and follow["status"] == "已执行"
    doc = post(c, "sync")["doc"]
    assert len(doc["pages"][pid]["blocks"]) == 82
    assert doc["pages"][pid]["blocks"][-1]["html"] == "接下来的一句。"
    request(c, "generate", 409, **body)
    request(c, "undo", id=follow["id"])
    assert len(post(c, "sync")["doc"]["pages"][pid]["blocks"]) == 81
    request(c, "forget-edit", chat=chat, page=pid)
    assert not request(c, "chat", id=chat)["pageConsent"]
    site.mock = Script(at_end(pid), "新增预览")
    next_plan = request(c, "generate", **{**body, "runId": "once0011"})[-1]["finished"]["plan"]
    assert not next_plan.get("automatic")
    assert len(post(c, "sync")["doc"]["pages"][pid]["blocks"]) == 81


def test_grant_is_not_transferable_or_retroactive(models):
    app, c, site, _ = models
    pid = example(c)
    child = add(app, c, "separate")
    chat, card = authorize(site, c, pid)
    request(child, "chat", 403, id=chat)
    before = post(c, "sync")["doc"]
    requests = [
        append_req(pid, approval="page", runId="notSameThread"),
        append_req(pid, approval="ask", chat=chat, runId="newAsk"),
        append_req(pid, approval="page", chat=chat, runId="suggest", prompt="不要加，给我建议"),
        append_req(pid, approval="page", chat=chat, runId="retry", prompt="再试试呢"),
        append_req(pid, approval="page", chat=chat, runId="disabled", selected="材料"),
    ]
    for body in requests:
        site.mock = Script(at_end(pid), "准备预览")
        card = request(c, "generate", **body)[-1]["finished"]["plan"]
        assert not card.get("automatic")
    assert post(c, "sync")["doc"] == before
    public(app, c, pid)
    assert not request(c, "chat", id=chat)["pageConsent"]
    site.mock = Script(at_end(pid), "准备预览")
    card = request(c, "generate", **append_req(pid, approval="page", chat=chat, runId="afterSharing"))[-1][
        "finished"
    ]["plan"]
    assert card["audience"] == "public" and not card.get("automatic")


def test_modified_addition_cannot_be_overwritten(models):
    _, c, site, _ = models
    pid = example(c)
    key, plan = authorize(site, c, pid, remember=False)
    assert request(c, "chat", id=key)["pageConsent"] == {}
    state = post(c, "sync")
    page = state["doc"]["pages"][pid]
    page["blocks"][-1]["html"] = "此句后来被编辑过"
    commit(c, state, {pid: page})
    request(c, "undo", 409, id=plan["id"])
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][-1]["html"] == "此句后来被编辑过"


@pytest.mark.parametrize("legacy", [False, True])
def test_undo_append_preserves_all_previous_blocks_and_new_typing(models, legacy):
    app, c, site, _ = models
    pid = example(c)
    public(app, c, pid)
    original = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    key, plan = authorize(site, c, pid)
    state = post(c, "sync")
    page = state["doc"]["pages"][pid]
    assert page["blocks"][:80] == original
    assert page["blocks"][-1]["id"] == plan["operations"][0]["block"]
    if legacy:
        with site.db(True) as db:
            data = site.open(db.execute("SELECT data FROM ai_undo WHERE id=?", (plan["id"],)).fetchone()[0])
            del data["appendStarts"]
            db.execute("UPDATE ai_undo SET data=? WHERE id=?", (site.seal(data), plan["id"]))
    trailing = make_block("text", "" if legacy else "这行保留")
    page["blocks"].append(trailing)
    if not legacy:
        page["blocks"][1]["html"] = "同时改了旧段落"
    commit(c, state, {pid: page})
    request(c, "undo", id=plan["id"])
    updated = post(c, "sync")["doc"]["pages"][pid]
    assert updated["blocks"] == page["blocks"][:80] + [trailing]
    assert request(c, "chat", id=key)["messages"][-1]["plan"]["status"] == "已撤销"
    request(c, "undo", 409, id=plan["id"])


def test_model_reply_without_edit_gets_one_corrective_tool_turn(models):
    _, c, site, _ = models
    pid = example(c)
    site.mock = Script("我没法直接修改。", at_end(pid), "请核对结果")
    packet = request(c, "generate", **append_req(pid, agentStream=True))
    assert "我没法直接修改" not in str(packet)
    assert packet[-1]["finished"]["plan"]["operations"][0]["tool"] == "append_markdown"
    assert site.mock.calls[1]["tool_choice"]["function"]["name"] == "propose"
    assert len(site.mock.calls) == 3
    site.mock = Script("可以手动输入", "已写入")
    result = request(c, "generate", **append_req(pid))
    assert len(site.mock.calls) == 2 and "没有提交修改" in result[-1]["error"]
    assert len(post(c, "sync")["doc"]["pages"][pid]["blocks"]) == 80


def test_explicit_end_request_cannot_change_another_page_or_overwrite(models):
    _, c, site, _ = models
    pid = example(c)
    site.mock = Script(proposal("wrong"), "给你一页")
    res = request(c, "generate", **append_req(pid))
    assert "未写入" in res[-1]["error"]
    assert len(post(c, "sync")["doc"]["pages"]) == 1


def test_response_tool_choice_does_not_repeat_a_successful_call(models):
    _, c, site, _ = models
    pid = example(c)

    def response(output):
        return httpcore.Response(
            200, content=json.dumps({"status": "completed", "output": [output]}).encode()
        )

    msg = response({"type": "message", "content": [{"type": "output_text", "text": "没有加"}]})
    add = response(
        {
            "type": "function_call",
            "call_id": "c1",
            "name": "propose",
            "arguments": at_end(pid)["function"]["arguments"],
        }
    )
    done = response({"type": "message", "content": [{"type": "output_text", "text": "已准备预览"}]})
    site.mock = Script(msg, add, done)
    plan = request(c, "generate", **append_req(pid, model="gpt-6.3-astra"))[-1]["finished"]["plan"]
    assert len(plan["operations"]) == 1
    assert site.mock.calls[1]["tool_choice"] == dict(type="function", name="propose")
    assert "tool_choice" not in site.mock.calls[2]


def test_explicit_requests_are_distinct_from_explanations():
    for query in [
        "加一句“你还有什么问题？”",
        "在这个页面最后随便加一句话",
        "我让你加啊 不是我自己动手",
        "末尾加一行",
        "再加一行",
        "加文字",
    ]:
        assert edit_kind(query) == "append"
    for query in [
        "别给我加字",
        "我上次添加了一段",
        "不要加文字",
        "如何在末尾加一句话",
        "你能不能改写",
        "帮我加密",
        "再试试呢",
    ]:
        assert not edit_kind(query)


@pytest.mark.parametrize("tool", ["edit_block", "replace_text"])
def test_public_edit_grant_allows_one_text_change_and_retains_other_blocks(models, tool):
    app, c, site, _ = models
    pid = example(c)
    public(app, c, pid)
    chat, _ = authorize(site, c, pid)
    original = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    bid = original[-1]["id"]
    args = dict(page_id=pid, block_id=bid)
    if tool == "edit_block":
        args["text"] = "替换后的句子。"
    else:
        args.update(old=original[-1]["html"], new="替换后的句子。")
    site.mock = Script(call("propose", dict(operation=tool, arguments_json=args)), "修改预览")
    body = append_req(
        pid, chat=chat, approval="page", runId="editOneNow", prompt="把刚才那句话改为「替换后的句子。」"
    )
    plan = request(c, "generate", **body)[-1]["finished"]["plan"]
    assert plan.get("usedPageConsent") and plan["status"] == "已执行"
    edited = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    assert original[:-1] == edited[:-1] and edited[-1]["html"] == "替换后的句子。"
    assert request(c, "review-result", runId="editOneNow")["applied"]
    request(c, "undo", id=plan["id"])
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"] == original


def test_permission_does_not_grant_bulk_changes_or_deletion(models):
    _, c, site, _ = models
    pid = example(c)
    chat, _ = authorize(site, c, pid)
    old = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    for i, args in enumerate(
        [{"old": "已有内容", "new": "多处修改", "all": True}, {"old": old[-1]["html"], "new": ""}]
    ):
        site.mock = Script(
            call("propose", dict(operation="replace_text", arguments_json={"page_id": pid, **args})),
            "修改预览",
        )
        req = append_req(pid, chat=chat, approval="page", runId=f"unsafe{i}", prompt="帮我改写最后一句")
        plan = request(c, "generate", **req)[-1]["finished"]["plan"]
        assert not plan.get("automatic") and not plan.get("rememberPage")
        assert post(c, "sync")["doc"]["pages"][pid]["blocks"] == old


def expire_legacy_line(site, key, plan):
    """Only local test data. No rollback snapshot or multi-block metadata survives."""
    with site.db(True) as db:
        db.execute("DELETE FROM ai_undo WHERE id=?", (plan["id"],))
        history = site.open(db.execute("SELECT data FROM chats WHERE id=?", (key,)).fetchone()[0])
        history[-1]["plan"]["undoUntil"] = 5
        history[-1]["plan"]["operations"][0].pop("blocks", None)
        db.execute("UPDATE chats SET data=? WHERE id=?", (site.seal(history), key))


def test_expired_single_line_is_a_new_confirmed_edit_on_current_revision(models):
    app, c, site, _ = models
    pid = example(c)
    public(app, c, pid)
    original = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    chat, plan = authorize(site, c, pid, remember=False)
    state = post(c, "sync")
    body = dict(
        id=plan["id"],
        page=pid,
        revision=state["versions"]["pages"][pid],
        block=plan["operations"][0]["block"],
        confirmed=True,
    )
    request(c, "remove-saved-line", 409, **body)
    expire_legacy_line(site, chat, plan)
    request(c, "undo", 409, id=plan["id"])
    request(c, "remove-saved-line", 422, **{**body, "confirmed": False})
    request(c, "remove-saved-line", 403, **{**body, "block": original[0]["id"]})
    page = state["doc"]["pages"][pid]
    page["blocks"].append(make_block())
    commit(c, state, {pid: page})
    request(c, "remove-saved-line", 409, **body)
    body["revision"] = post(c, "sync")["versions"]["pages"][pid]
    request(c, "remove-saved-line", **body)
    actual = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    assert actual == original + [page["blocks"][-1]]
    assert request(c, "chat", id=chat)["messages"][-1]["plan"]["status"] == "已撤销"
    request(c, "remove-saved-line", 409, **body)


@pytest.mark.parametrize("change", ["edit", "comment", "child", "sharing"])
def test_expired_line_removal_fails_closed(models, change):
    app, c, site, _ = models
    pid = example(c)
    chat, plan = authorize(site, c, pid)
    state = post(c, "sync")
    page = state["doc"]["pages"][pid]
    bid = page["blocks"][-1]["id"]
    if change == "edit":
        page["blocks"][-1]["html"] = "同事有改动"
        commit(c, state, {pid: page})
    elif change == "child":
        page["blocks"].append(make_block("text", "子段落", depth=1))
        commit(c, state, {pid: page})
    elif change == "comment":
        with site.db(True) as db:
            db.execute("INSERT INTO discussion(id,pid,bid) VALUES(?,?,?)", ("reply", pid, bid))
        request(c, "undo", 409, id=plan["id"])
    else:
        public(app, c, pid)
    expire_legacy_line(site, chat, plan)
    current = post(c, "sync")
    body = dict(
        id=plan["id"], page=pid, revision=current["versions"]["pages"][pid], block=bid, confirmed=True
    )
    request(c, "remove-saved-line", 409, **body)
    assert post(c, "sync")["doc"] == current["doc"]


def test_retry_is_confined_to_the_unfinished_edit_in_this_chat():
    prior = [{"role": "user"}, {"sources": ["note"]}, {"role": "user"}, {"sources": ["note"]}]
    history = SimpleNamespace(
        turns={1: ("在这个页面最后随便加一句话", "只能回答"), 2: ("我让你加啊 不是我自己动手", "仍未写入")}
    )
    assert request_kind("再试试呢", prior, history, "note") == "append"
    assert not request_kind("再试试呢", prior, history, "other")
    assert not request_kind("再试试呢", [], SimpleNamespace(turns={}), "note")
    prior[-1]["plan"] = {"status": "已执行"}
    assert not request_kind("再试试呢", prior, history, "note")
    prior[-1] = {"sources": ["note"], "readonly": True}
    assert not request_kind("再试试呢", prior, history, "note")


def test_cannot_silently_restore_a_permission_revoked_in_another_tab(models):
    _, c, site, _ = models
    pid = example(c)
    key, _ = authorize(site, c, pid)
    request(c, "forget-edit", chat=key, page=pid)
    site.mock = Script(at_end(pid, "这条需要重新确认。"), "已准备")
    body = append_req(pid, chat=key, approval="page", runId="afterLostConsent")
    result = request(c, "generate", **body)[-1]["finished"]
    assert result["forgetPage"] == pid and result["plan"]["approval"] == "ask"
    assert not result["plan"].get("automatic")
    assert not request(c, "chat", id=key)["pageConsent"]
    assert len(post(c, "sync")["doc"]["pages"][pid]["blocks"]) == 81


@pytest.mark.parametrize("model", ["quill", "gpt-6.3-astra"])
def test_two_undone_appends_then_page_styling_uses_real_layout_proposal(models, model):
    app, c, site, _ = models
    pid = example(c)
    public(app, c, pid)
    before = post(c, "sync")["doc"]
    key, first = authorize(site, c, pid)
    request(c, "undo", id=first["id"])
    site.mock = Script(at_end(pid), "已准备追加")
    body = append_req(pid, chat=key, approval="page", runId="addLineNext", prompt="然后再加一句")
    second = request(c, "generate", **body)[-1]["finished"]["plan"]
    assert second["usedPageConsent"]
    request(c, "undo", id=second["id"])
    change = call(
        "propose",
        {"operation": "format_page", "arguments_json": {"page_id": pid, "font": "mono", "full": True}},
    )
    if model == "gpt-6.3-astra":

        def frame(output):
            return httpcore.Response(
                200, content=json.dumps({"status": "completed", "output": [output]}).encode()
            )

        def answer(text):
            return frame({"type": "message", "content": [{"type": "output_text", "text": text}]})

        site.mock = Script(
            answer("无法直接修改"),
            frame(
                {
                    "type": "function_call",
                    "name": "propose",
                    "call_id": "q1",
                    "arguments": change["function"]["arguments"],
                }
            ),
            answer("请查看新版式"),
        )
    else:
        site.mock = Script("无法直接修改", change, "请查看新版式")
    body.update(
        prompt="把这个页面做的超级美观规整 直接上手改",
        model=model,
        runId="changeThisLayout",
        agentStream=True,
    )
    packets = request(c, "generate", **body)
    assert "无法直接修改" not in str(packets)
    result = packets[-1]["finished"]
    card = result["plan"]
    assert card["operations"][0]["tool"] == "format_page" and result["historyCount"] == 2
    assert card["audience"] == "public" and not card.get("automatic") and not card.get("rememberPage")
    assert len(site.mock.calls) == 3 and site.mock.calls[1]["tool_choice"]["type"] == "function"
    assert post(c, "sync")["doc"] == before
    request(c, "approve", 409, id=card["id"])
    request(c, "approve", id=card["id"], shared=True)
    modified = post(c, "sync")["doc"]["pages"][pid]
    assert modified["font"] == "mono" and modified["blocks"] == before["pages"][pid]["blocks"]
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"] == before


def test_legacy_refusal_can_retry_without_replaying_a_successful_turn(models):
    _, c, site, _ = models
    pid = example(c)
    site.mock = Script("我无法直接修改页面。")
    old = request(c, "generate", **append_req(pid, mode="chat", prompt="帮我弄漂亮些，直接上手改"))[-1][
        "finished"
    ]["chat"]
    site.mock = Script(
        "我只能回答",
        call("propose", {"operation": "format_page", "arguments_json": {"page_id": pid, "small": True}}),
        "请查看预览",
    )
    result = request(c, "generate", **append_req(pid, chat=old, prompt="再试试呢"))[-1]["finished"]
    assert result["plan"]["operations"][0]["tool"] == "format_page"
    assert not result["plan"].get("automatic")


def test_style_request_never_rewrites_text_and_question_does_not_force_edit(models):
    _, c, site, _ = models
    pid = example(c)
    before = post(c, "sync")["doc"]
    site.mock = Script(at_end(pid), "已经更新")
    result = request(c, "generate", **append_req(pid, prompt="帮我把这页变好看一些"))
    assert "未写入" in result[-1]["error"]
    assert post(c, "sync")["doc"] == before
    for question in ["怎么把这页变好看？", "只要排版建议，不要改页面", "你好", "这个页面上都有什么？"]:
        site.mock = Script("正常回答")
        result = request(c, "generate", **append_req(pid, prompt=question))[-1]["finished"]
        assert not result.get("plan") and len(site.mock.calls) == 1


def test_snippet_agent_has_no_page_or_write_tools(models):
    _, c, site, _ = models
    state = post(c, "sync")
    pid = state["doc"]["home"]
    page = state["doc"]["pages"][pid]
    page["blocks"] = [make_block("text", "草莓工坊的菜单是甜点。"), make_block("text", "不相关的隐私笔记。")]
    commit(c, state, {pid: page})
    site.mock = Script("甜点 [1]")
    result = request(
        c,
        "generate",
        mode="agent",
        remember=True,
        pages=[pid],
        search=True,
        approval="page",
        prompt="草莓工坊",
    )[-1]["finished"]
    assert result["citations"] and result["sources"] == [pid] and not result.get("plan")
    body = site.mock.calls[0]
    assert not {"read_page", "query_database", "search_notes", "propose"}.intersection(
        t["function"]["name"] for t in body["tools"]
    )
    assert "不相关的隐私笔记" not in json.dumps(body, ensure_ascii=False)
    assert "草莓工坊的菜单" in json.dumps(body, ensure_ascii=False)


@pytest.mark.parametrize("model", ["quill", "gpt-6.3-astra"])
def test_image_turn_is_agent_scoped_and_no_image_in_later_turn(models, model):
    _, c, site, _ = models

    def answer():
        if model == "quill":
            return "一张图"
        return httpcore.Response(
            200,
            content=json.dumps(
                {
                    "status": "completed",
                    "output": [{"type": "message", "content": [{"type": "output_text", "text": "一张图"}]}],
                }
            ).encode(),
        )

    photo = "data:image/png;base64,QUJD"
    site.mock = Script(answer(), answer(), answer())
    body = dict(
        mode="agent", prompt="看一下", approval="readonly", model=model, remember=True, transientReadOnly=True
    )
    key = request(c, "generate", **body)[-1]["finished"]["chat"]
    request(c, "generate", **body, chat=key, images=[photo])
    wire = site.mock.calls[1]
    assert photo in str(wire) and "propose" not in [
        item.get("function", item)["name"] for item in wire["tools"]
    ]
    messages = wire.get("input", wire.get("messages"))
    assert messages[-1]["content"][1]["type"] == ("input_image" if model != "quill" else "image_url")
    assert photo not in str(messages[:-1])
    stored = request(c, "chat", id=key)["messages"]
    assert photo not in str(stored) and stored[-1]["transientReadOnly"]
    request(c, "generate", **body, chat=key)
    assert photo not in str(site.mock.calls[2])
    request(c, "generate", 422, **body, images=["https://images.invalid/remote.png"])


def test_expanded_dashboard_scoped_tools_and_remember_page(models):
    from test_ai import sample_dashboard

    _, c, site, _ = models
    pid, did, child, rows = sample_dashboard(c)
    args = append_req(pid, pages=[pid, *child], dbs=[did])
    site.mock = Script("我无法直接修改", at_end(pid), "准备好了")
    finished = request(c, "generate", **args)[-1]["finished"]
    assert len(site.mock.calls) == 3
    assert finished["plan"]["rememberPage"] == pid
    assert rows[0] not in str(site.mock.calls) and "子页面私密正文" not in str(site.mock.calls)
    state = post(c, "sync")
    sibling = state["doc"]["pages"][child[-1]]
    sibling["title"] = "不相关的更新"
    commit(c, state, {child[-1]: sibling})
    request(c, "approve", id=finished["plan"]["id"], shared=True, rememberPage=True)
    site.mock = Script(at_end(pid, "下一句。"), "写入")
    result = request(c, "generate", **args, approval="page", chat=finished["chat"], runId="reuse0001")[-1][
        "finished"
    ]
    assert result["plan"]["usedPageConsent"] and result["plan"]["automatic"]
    assert post(c, "sync")["doc"]["pages"][child[-1]]["title"] == "不相关的更新"
    site.mock = Script(at_end(child[0]), "请确认")
    result = request(
        c,
        "generate",
        **(
            args
            | dict(
                prompt="在第一个子页面末尾加一句", approval="page", chat=finished["chat"], runId="child0002"
            )
        ),
    )[-1]["finished"]
    assert result["plan"]["operations"][0]["target"] == child[0]
    assert not result["plan"].get("automatic")
    site.mock = Script(at_end(child[0]), "已准备")
    rejected = request(c, "generate", **args, approval="review", runId="wrong0003")[-1]
    assert "error" in rejected


def test_selected_blocks_and_layout_do_not_send_unpicked_rows(models):
    from test_ai import sample_dashboard

    _, c, site, _ = models
    pid, did, child, rows = sample_dashboard(c)
    block = post(c, "sync")["doc"]["pages"][pid]["blocks"][-1]["id"]
    for opts in (dict(blockIds=[block]), dict(layoutOnly=True)):
        site.mock = Script("完成")
        request(c, "generate", mode="agent", pages=[pid], dbs=[did], wholePage=pid, prompt="看看", **opts)
        sent = str(site.mock.calls[0])
        assert did not in sent and rows[0] not in sent and "confidential" not in sent


def test_lazy_row_window_and_protected_records(models):
    from test_ai import sample_dashboard
    from team.access import Scope, account
    from team.agents import Proposal
    from notebook_api import make_page

    _, c, site, _ = models
    pid, did, child, rows = sample_dashboard(c)
    snap = post(c, "sync")
    table = snap["doc"]["dbs"][did]
    extra = [make_page("记录" + str(i), pid, db=did, num=i + 3) for i in range(65)]
    table["order"].extend(p["id"] for p in extra)
    table["seq"] += len(extra)
    commit(c, snap, {p["id"]: p for p in extra}, {did: table})
    post(c, "ai-policy", page=rows[1], deny=True)
    with site.db() as db:
        scope = Scope(db, account(db, snap["user"]["id"]))
        plan = Proposal(scope, [pid, *child], [did], whole=pid)
        assert set(plan.doc["pages"]) == {pid}
        assert plan.outline()["databases"][0]["records"] == 66
        assert len(plan.outline()["pages"]) == 5
    assert rows[1] not in plan.visible and plan.skipped == 1
    page = plan.query(did, "", 0)
    assert len(page["results"]) == 30 and page["next_offset"] == 30
    assert rows[1] not in str(page) and "不公开" not in str(page)
    assert len(plan.used_pages) == 31
    assert len(plan.doc["pages"]) == 1
    assert plan.query(did, "", 60)["next_offset"] is None
    assert plan.query(did, "记录61", 0)["total"] == 1
    assert not plan.search("不公开")
    assert "子页面私密正文" in plan.read_slice(child[0], 0)
    site.mock = Script(call("query_database", dict(database_id=did)), "已查询")
    out = request(c, "generate", mode="agent", pages=[pid], wholePage=pid, dbs=[did], prompt="查询清单")[-1]
    assert out["finished"]["skippedRecords"] == 1
    assert rows[1] not in str(site.mock.calls) and "不公开" not in str(site.mock.calls)
    post(c, "ai-policy", page=child[0], deny=True)
    from team.core import Problem

    with pytest.raises(Problem):
        plan.read_slice(child[0], 0)


def test_live_guest_blocks_only_their_active_block(models):
    from conftest import ORIGIN
    from test_agent_graph import tools

    app, c, site, _ = models
    pid = example(c)
    state = post(c, "sync")
    first, second = state["doc"]["pages"][pid]["blocks"][:2]
    _, path, _ = public(app, c, pid)
    assert c.get(path + "/").status_code == 200
    visitor = post(c, "sync", path=path)["user"]["id"]
    with c.websocket_connect("/live", headers={"origin": ORIGIN}) as own:
        own.send_json(dict(page=pid, user=state["user"]["id"], block=second["id"]))
        assert own.receive_json()["presence"]
        with c.websocket_connect(path + "/live", headers={"origin": ORIGIN}) as guest:
            guest.send_json(dict(page=pid, user=visitor, block=first["id"]))
            assert len(guest.receive_json()["presence"]) == 2
            request(c, "check-ai-write", pages=[pid])
            site.mock = Script(at_end(pid), "准备好了")
            out = request(c, "generate", **append_req(pid))[-1]["finished"]
            assert "propose" in tools(site.mock.calls[0])
            request(c, "approve", id=out["plan"]["id"], shared=True)
            snap = post(c, "sync")
            page = snap["doc"]["pages"][pid]
            page["blocks"][0]["html"] = "新内容"

            def inline(status):
                return post(
                    c,
                    "commit",
                    status,
                    delta={"pages": {pid: page}},
                    label="AI · 替换选区",
                    versions=snap["versions"],
                    since=snap["rev"],
                    access=snap["access"],
                )

            inline(409)
            page["blocks"][0] = first
            page["blocks"][1]["html"] = "替换第二段"
            inline(200)
            assert post(c, "sync")["doc"]["pages"][pid]["blocks"][0] == first


@pytest.mark.parametrize("change", ["same", "other", "append"])
def test_real_second_member_block_conflict_at_approval(models, change):
    same_block = change == "same"
    from conftest import ORIGIN

    app, c, site, _ = models
    pid = example(c)
    member = add(app, c, "participant")
    mid = post(member, "me")["user"]["id"]
    post(c, "grant", page=pid, target=mid, role=4)
    first, second = post(c, "sync")["doc"]["pages"][pid]["blocks"][:2]
    args = dict(page_id=pid, block_id=first["id"], text="代理写入")
    site.mock = Script(call("propose", dict(operation="edit_block", arguments_json=args)), "待确认")
    card = request(c, "generate", **append_req(pid, prompt="修改第一段为代理写入"))[-1]["finished"]["plan"]
    with member.websocket_connect("/live", headers={"origin": ORIGIN}) as other:
        other.send_json(dict(page=pid, user=mid, block=first["id"]))
        assert other.receive_json()["presence"]
        request(c, "approve", 409, id=card["id"], shared=True)
        other.send_json(dict(page=pid, user=mid, block=second["id"]))
        assert other.receive_json()["presence"]
        snap = post(member, "sync")
        page = snap["doc"]["pages"][pid]
        if change == "append":
            page["blocks"].append(make_block("text", "协作者新增区块"))
        else:
            page["blocks"][0 if same_block else 1]["html"] = "协作者写入"
        commit(member, snap, {pid: page})
        request(c, "approve", 409 if same_block else 200, id=card["id"], shared=True)
        updated = post(c, "sync")["doc"]["pages"][pid]["blocks"]
        assert updated[0]["html"] == ("协作者写入" if same_block else "代理写入")
        assert updated[1]["html"] == ("协作者写入" if change == "other" else second["html"])
        if change == "append":
            assert updated[-1]["html"] == "协作者新增区块"


def test_review_depends_on_pages_actually_read(models):
    from test_ai import sample_dashboard

    _, c, site, _ = models
    pid, did, links, rows = sample_dashboard(c)
    site.mock = Script(call("read_page", dict(page_id=links[0])), at_end(pid), "请确认")
    out = request(c, "generate", **append_req(pid, pages=[pid, *links], dbs=[did]))[-1]["finished"]
    assert links[0] in out["sources"]
    snap = post(c, "sync")
    child = snap["doc"]["pages"][links[0]]
    child["title"] = "来源已更新"
    commit(c, snap, {child["id"]: child})
    request(c, "approve", 409, id=out["plan"]["id"], shared=True)


def rewrite(pid, md="## Bug 清单\n- [ ] 登录页按钮无响应\n- [x] 修复导出"):
    return call("propose", {"operation": "rewrite_page", "arguments_json": {"page_id": pid, "markdown": md}})


@pytest.mark.parametrize("shared", [False, True])
def test_rewrite_with_styling_preserves_dashboard(models, shared):
    from test_ai import sample_dashboard

    app, c, site, _ = models
    pid, _, links, records = sample_dashboard(c)
    if shared:
        public(app, c, pid)
    before = post(c, "sync")["doc"]
    old = before["pages"][pid]
    styling = call(
        "propose", {"operation": "format_page", "arguments_json": {"page_id": pid, "font": "mono"}}
    )
    site.mock = Script(styling, rewrite(pid), "已提交新正文供核对。")
    packets = request(
        c,
        "generate",
        **append_req(pid, prompt="把整个页面改成一个bug清单列表吧", approval="review", runId="whole001"),
    )
    assert "finished" in packets[-1], packets[-1]
    card = packets[-1]["finished"]["plan"]
    assert "rewrite_page" in json.dumps(site.mock.calls[0]["messages"])
    assert not card.get("rememberPage") and not card.get("automatic")
    style, op = card["operations"]
    assert style["tool"] == "format_page"
    assert op["tool"] == "rewrite_page" and op["replaced"] == len(old["blocks"])
    assert post(c, "sync")["doc"] == before
    if shared:
        request(c, "approve", 409, id=card["id"])
    request(c, "approve", id=card["id"], shared=shared)
    after = post(c, "sync")["doc"]
    page = after["pages"][pid]
    assert page["title"] == old["title"] and page["font"] == "mono"
    assert after["dbs"] == before["dbs"]
    assert all(after["pages"][key] == before["pages"][key] for key in (*links, *records))
    blocks = page["blocks"]
    assert [x["type"] for x in blocks] == ["h2", "todo", "todo"]
    assert blocks[2]["checked"] and not blocks[1]["checked"]
    versions = post(c, "history", page=pid)["history"]
    assert post(c, "history", page=pid, rev=versions[1]["rev"])["history"]["blocks"] == old["blocks"]
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"] == before


@pytest.mark.parametrize(
    "query",
    [
        "把整个页面改成一个bug清单列表吧",
        "把左侧的个人工作台全改成bug列表",
        "重写当前页为待办清单",
        "turn this page into a bug list",
    ],
)
def test_rewrite_intent(query):
    from team.ai_edits import rewrite_request

    assert rewrite_request(query, "个人工作台") == "checklist"


@pytest.mark.parametrize(
    "query",
    [
        "把整页改成红色风格",
        "重写当前页面的第一行",
        "我刚才让你把整个页面改成清单",
        "追加一句“把整个页面改成清单”",
        "把整个页面的标题改为Bug清单",
        "为什么不能重写整页",
        "不要重写整个页面",
        "把第一个区块改成清单",
        "给这页再加一行",
        "只读这页",
        "把整个页面改成数据库",
        "帮我美化整页",
    ],
)
def test_not_rewrite_intent(query):
    from team.ai_edits import rewrite_request

    assert not rewrite_request(query, "个人工作台")


@pytest.mark.parametrize(
    "case", ["wrong_page", "not_checklist", "selection", "no_intent", "layout", "styling"]
)
def test_rewrite_is_exclusive_and_fails_closed(models, case):
    _, c, site, _ = models
    pid = example(c)
    before = post(c, "sync")["doc"]
    req = append_req(pid, prompt="把整个页面改成一个bug清单列表吧")
    action = rewrite(pid)
    if case == "wrong_page":
        action = rewrite("another")
    if case == "not_checklist":
        action = rewrite(pid, "## Bug 清单")
    if case == "selection":
        req.update(blockIds=[before["pages"][pid]["blocks"][0]["id"]])
    if case == "no_intent":
        req.update(prompt="概括一下这页")
    if case == "layout":
        req.update(layoutOnly=True)
    if case == "styling":
        action = call(
            "propose", {"operation": "format_page", "arguments_json": {"page_id": pid, "font": "mono"}}
        )
    site.mock = Script(action, "已完成。")
    packets = request(c, "generate", **req)
    assert "error" in packets[-1], packets[-1]
    assert post(c, "sync")["doc"] == before


def block_change(pid, ids, action, **options):
    return call(
        "propose",
        {
            "operation": "edit_blocks",
            "arguments_json": {"page_id": pid, "block_ids": ids, "action": action, **options},
        },
    )


@pytest.mark.parametrize("action", ["before", "after", "replace", "delete", "move_before", "move_after"])
def test_edit_block_range_is_reviewed_scoped_and_reversible(models, action):
    _, c, site, _ = models
    pid = example(c)
    chat, _ = authorize(site, c, pid)
    before = post(c, "sync")["doc"]
    old = before["pages"][pid]["blocks"]
    start = 2 if action == "move_before" else 0
    ids = [b["id"] for b in old[start : start + 2]]
    body = {}
    if action.startswith("move"):
        body["anchor_id"] = old[0 if start else 3]["id"]
    elif action != "delete":
        body["markdown"] = "- [ ] 需要复查"
    site.mock = Script(block_change(pid, ids, action, **body), "已提交预览")
    result = request(
        c,
        "generate",
        **append_req(
            pid,
            chat=chat,
            approval="page",
            runId="range001",
            prompt="修改选中区块",
            blockIds=[b["id"] for b in old[:4]],
        ),
    )[-1]
    assert "finished" in result, result
    card = result["finished"]["plan"]
    assert not card.get("automatic") and not card.get("rememberPage")
    assert post(c, "sync")["doc"] == before
    request(c, "approve", id=card["id"])
    changed = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    if action.startswith("move"):
        assert changed == old[2:4] + old[:2] + old[4:]
    elif action == "delete":
        assert changed == old[2:]
    else:
        index = 2 if action == "after" else 0
        assert changed[index]["type"] == "todo"
        assert changed[:index] + changed[index + 1 :] == (old[2:] if action == "replace" else old)
    request(c, "undo", id=card["id"])
    assert post(c, "sync")["doc"] == before


@pytest.mark.parametrize("role", [2, 3, 4])
def test_registered_guest_uses_actual_page_rights(models, role):
    from test_agent_graph import tools

    app, c, site, _ = models
    pid = example(c)
    guest = add(app, c, "guest_edit", kind="guest", page=pid, role=role)
    request(
        guest,
        "provider",
        name="demo",
        base="https://provider.example/v1",
        secret="demo-writing",
        models=["quill"],
        defaults={"agent": {"model": "quill"}},
    )
    before = post(c, "sync")["doc"]
    bid = before["pages"][pid]["blocks"][0]["id"]
    site.mock = (
        Script(block_change(pid, [bid], "before", markdown="首行"), "预览") if role == 4 else Script("只读")
    )
    result = request(guest, "generate", **append_req(pid, prompt="在第一行插入一句", approval="review"))[-1]
    assert "finished" in result, result
    plan = result["finished"]["plan"]
    assert ("propose" in tools(site.mock.calls[0])) == (role == 4)
    assert post(c, "sync")["doc"] == before
    if role != 4:
        assert not plan
        return
    assert plan["approval"] == "ask" and not plan.get("automatic") and not plan.get("rememberPage")
    request(guest, "approve", id=plan["id"], shared=True)
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][0]["html"] == "首行"
    request(guest, "undo", id=plan["id"])
    assert post(c, "sync")["doc"] == before
    site.mock = Script(database_call(pid, layout="list", replace_body=True), "预览")
    combined = request(guest, "generate", **append_req(pid, prompt="把本页换成一个列表数据库"))[-1][
        "finished"
    ]["plan"]
    assert not combined.get("automatic")
    request(guest, "approve", id=combined["id"], shared=True)
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][0]["type"] == "database"
    request(guest, "undo", id=combined["id"])
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"] == before["pages"][pid]["blocks"]
    before = post(c, "sync")["doc"]
    site.mock = Script(rewrite(pid), "预览")
    card = request(guest, "generate", **append_req(pid, prompt="把整页改成清单"))[-1]["finished"]["plan"]
    post(c, "grant", page=pid, target=post(guest, "me")["user"]["id"], role=2)
    request(guest, "approve", 409, id=card["id"], shared=True)
    assert post(c, "sync")["doc"] == before


def test_media_edits_and_protected_block_guards(models):
    from test_ai import sample_dashboard
    from team.access import Scope, account
    from team.agents import Proposal
    from team.core import Problem

    _, c, site, _ = models
    pid, _, _, _ = sample_dashboard(c)
    before = post(c, "sync")
    b = before["doc"]["pages"][pid]["blocks"]
    img = b[-2]["id"]
    with site.db() as db:
        s = Scope(db, account(db, before["user"]["id"]))
        plan = Proposal(s, [pid], [], whole=pid, block_ids=[img])
        with pytest.raises(Problem):
            plan.prepare("edit_blocks", {"page_id": pid, "block_ids": [b[-1]["id"]], "action": "delete"})
        plan.prepare("update_block", {"page_id": pid, "block_id": img, "caption": "新图注", "alt": "说明"})
        changed = plan.doc["pages"][pid]["blocks"][-2]
        assert changed == {**b[-2], "caption": "新图注", "alt": "说明"}
        for i in [1, 6]:
            whole = Proposal(s, [pid], [], whole=pid)
            with pytest.raises(Problem):
                whole.prepare("edit_blocks", {"page_id": pid, "block_ids": [b[i]["id"]], "action": "delete"})
            assert whole.doc == whole.original


def test_unclassified_explicit_rewrite_not_limited_to_keywords(models):
    _, c, site, _ = models
    pid = example(c)
    site.mock = Script(rewrite(pid, "## 行程\n- 集合"), "已提交")
    packet = request(c, "generate", **append_req(pid, prompt="左边这份，整体换一版旅行计划"))[-1]
    assert packet["finished"]["plan"]["operations"][0]["tool"] == "rewrite_page"
    assert "rewrite_page" in json.dumps(site.mock.calls[0]["messages"])


def test_first_line_insert_does_not_replace_heading(models):
    _, c, site, _ = models
    pid = example(c)
    original = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    bid = original[0]["id"]
    wrong = call(
        "propose",
        {"operation": "edit_block", "arguments_json": {"page_id": pid, "block_id": bid, "text": "覆盖"}},
    )
    site.mock = Script(wrong, block_change(pid, [bid], "before", markdown="新第一行"), "已提交")
    packets = request(c, "generate", **append_req(pid, prompt="你在第一行随便加点东西"))
    assert "finished" in packets[-1], packets[-1]
    plan = packets[-1]["finished"]["plan"]
    assert [op["tool"] for op in plan["operations"]] == ["edit_blocks"]
    request(c, "approve", id=plan["id"])
    blocks = post(c, "sync")["doc"]["pages"][pid]["blocks"]
    assert blocks[0]["html"] == "新第一行" and blocks[1:] == original


def test_removing_entire_selection_never_widens_next_read(models):
    from team.access import Scope, account
    from team.agents import Proposal

    _, c, site, _ = models
    pid = example(c)
    state = post(c, "sync")
    block = state["doc"]["pages"][pid]["blocks"][0]["id"]
    with site.db() as db:
        s = Scope(db, account(db, state["user"]["id"]))
        plan = Proposal(s, [pid], [], whole=pid, block_ids=[block])
        plan.prepare("edit_blocks", {"page_id": pid, "action": "delete", "block_ids": [block]})
        assert json.loads(plan.read_slice(pid, 0))["blocks"] == []


def database_call(pid, **overrides):
    args = {
        "page_id": pid,
        "title": "Bug 列表",
        "title_column": "问题",
        "columns": [{"name": "状态", "type": "status"}],
        **overrides,
    }
    return call("propose", {"operation": "create_database", "arguments_json": args})


@pytest.mark.parametrize("mode", ["rewrite_first", "db_first", "only_db", "corrected", "extended"])
def test_inline_database_rewrite_as_one_plan(models, mode):
    from test_ai import sample_dashboard
    from team.chat_trace import inspect_chat

    app, c, site, _ = models
    pid, did, children, records = sample_dashboard(c)
    public(app, c, pid)
    state = post(c, "sync")
    old = state["doc"]["pages"][pid]["blocks"]
    old.append(make_block())
    commit(c, state, {pid: state["doc"]["pages"][pid]})
    before = post(c, "sync")["doc"]
    body = rewrite(pid, "## 缺陷")
    db = database_call(pid)

    def insert_row(payload):
        result = next(
            json.loads(m["content"])
            for m in payload["messages"]
            if m["role"] == "tool" and "database_id" in m["content"]
        )
        return call(
            "propose",
            {
                "operation": "create_record",
                "arguments_json": {"database_id": result["database_id"], "title": "示例问题"},
            },
        )

    steps = {
        "rewrite_first": [body, db],
        "db_first": [db, body],
        "only_db": [database_call(pid, replace_body=True, layout="list")],
        "corrected": [body, database_call(pid, layout="bad"), db],
        "extended": [body, db, insert_row, at_end(pid, "补充说明")],
    }[mode]
    site.mock = Script(*steps, "请核对")
    packets = request(
        c,
        "generate",
        **append_req(pid, prompt="一个简单的列表数据库就行 别搞那么多", approval="review", runId="plan00001"),
    )
    assert "finished" in packets[-1], packets[-1]
    result = packets[-1]["finished"]
    plan = result["plan"]
    created = next(op for op in plan["operations"] if op["tool"] == "create_database")
    assert created["view"]["layout"] == "list"
    assert not plan.get("automatic") and not plan.get("rememberPage")
    assert post(c, "sync")["doc"] == before
    request(c, "approve", 409, id=plan["id"])
    request(c, "approve", id=plan["id"], shared=True)
    after = post(c, "sync")["doc"]
    blocks = after["pages"][pid]["blocks"]
    expected = ["database"] if mode == "only_db" else ["h2", "database"]
    if mode == "extended":
        expected.append("text")
    assert [b["type"] for b in blocks] == expected
    assert not {b["id"] for b in old}.intersection(b["id"] for b in blocks)
    assert after["dbs"][did] == before["dbs"][did]
    assert all(after["pages"][k] == before["pages"][k] for k in [*children, *records])
    table = after["dbs"][created["database"]]
    assert len(table["order"]) == int(mode == "extended")
    (view,) = blocks[expected.index("database")]["views"]
    assert view["layout"] == "list" and view["id"] == created["view"]["id"]
    trace = inspect_chat(site.root, result["chat"])["attempts"][0]
    assert "create_database" in trace["operations"]
    assert trace["corrections"] == (["create_database"] if mode == "corrected" else [])
    request(c, "undo", id=plan["id"])
    restored = post(c, "sync")["doc"]
    assert restored["pages"][pid]["blocks"] == old
    assert restored["dbs"][did] == before["dbs"][did]


def test_failed_create_preserves_page_and_reports_database(models):
    _, c, site, _ = models
    pid = example(c)
    before = post(c, "sync")["doc"]
    site.mock = Script(
        rewrite(pid), database_call(pid, columns=[{"name": "invalid", "type": "invalid"}]), "已经建好"
    )
    packets = request(c, "generate", **append_req(pid, prompt="一个简单的列表数据库就行 别搞那么多"))
    assert "新建数据库" in packets[-1]["error"] and "未写入" in packets[-1]["error"]
    assert post(c, "sync")["doc"] == before


@pytest.mark.parametrize("prompt", ["在末尾加一行", "把这页美化一下", "重写当前页面"])
def test_edit_hints_never_exclude_followup_tools(models, prompt):
    _, c, site, _ = models
    pid = example(c)
    initial = post(c, "sync")["doc"]["pages"][pid]
    first = {
        "重写当前页面": rewrite(pid, "# 本周"),
        "把这页美化一下": call(
            "propose", {"operation": "format_page", "arguments_json": {"page_id": pid, "full": True}}
        ),
    }.get(prompt, at_end(pid, "一"))
    site.mock = Script(
        first,
        database_call(pid, layout="list", columns=[{"type": "title", "name": "问题"}]),
        at_end(pid, "二"),
        "预览",
    )
    packet = request(c, "generate", **append_req(pid, prompt=prompt, approval="review", runId="edits123"))[-1]
    assert "finished" in packet, packet
    card = packet["finished"]["plan"]
    assert len(card["operations"]) == 3 and not card.get("automatic")
    assert post(c, "sync")["doc"]["pages"][pid] == initial
    request(c, "approve", id=card["id"])
    page = post(c, "sync")["doc"]["pages"][pid]
    at = next(i for i, b in enumerate(page["blocks"]) if b["type"] == "database")
    assert page["blocks"][at + 1]["html"] == "二"
    if prompt == "重写当前页面":
        assert len(page["blocks"]) == at + 2
