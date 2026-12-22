"""Behavior tests against the real graph with a scripted, local-only provider."""

import asyncio
import contextlib
import json
from types import SimpleNamespace

import httpcore
import pytest
from conftest import post, request

from lab.fake_provider import response, wire
from team.agents import Proposal, run_agent
from team.core import Problem
from team.providers import Gateway


def call(name, args, cid="t1"):
    text = args if isinstance(args, str) else json.dumps(args)
    return dict(id=cid, type="function", function=dict(name=name, arguments=text))


def tools(body):
    return {spec.get("function", spec)["name"] for spec in body.get("tools", [])}


def proposal(title, cid="a"):
    return call("propose", dict(operation="create_page", arguments_json={"title": title}), cid)


class Script:
    def __init__(self, *steps):
        self.steps = iter(steps)
        self.calls = []

    @contextlib.asynccontextmanager
    async def __call__(self, method, url, headers, content):
        body = json.loads(content)
        self.calls.append(body)
        item = next(self.steps)
        if callable(item):
            item = item(body)
        if isinstance(item, httpcore.Response):
            yield item
            return
        message = dict(role="assistant", content=None)
        if isinstance(item, str):
            message["content"] = item
            finish = "stop"
        else:
            message["tool_calls"] = item if isinstance(item, list) else [item]
            finish = "tool_calls"
        yield httpcore.Response(200, content=wire(response(message, finish)))


def new_plan(write=True):
    return Proposal(SimpleNamespace(access=0), [], [], write)


def gateway(mock):
    return Gateway("https://provider.example/v1", "demo-test", "mock", mock)


def test_checklist_preview_commit_and_undo(models):
    _, client, site, _ = models
    before = post(client, "sync")
    todos = [dict(content="核对标题", status="completed"), dict(content="准备正文", status="in_progress")]
    done = [{**item, "status": "completed"} for item in todos]
    mock = site.mock = Script(
        call("write_todos", {"todos": todos}),
        proposal("新项目"),
        call("write_todos", {"todos": done}, "t2"),
        "已生成预览。",
    )
    packets = request(
        client, "generate", mode="agent", prompt="请做一个项目页", remember=True, agentStream=True
    )
    assert "finished" in packets[-1], packets[-1]
    result = packets[-1]["finished"]
    stages = [a for a in result["activity"] if a["kind"] == "checklist"]
    assert [a["label"] for a in stages] == ["任务计划 · 1/2", "任务计划 · 2/2"]
    assert stages[0]["items"][1] == {"name": "准备正文", "status": "in_progress"}
    assert all(
        tools(b) == {"read_page", "search_notes", "query_database", "propose", "write_todos"}
        for b in mock.calls
    )
    assert post(client, "sync")["rev"] == before["rev"]
    assert len(result["plan"]["operations"]) == 1
    plan_id = result["plan"]["id"]
    request(client, "approve", id=plan_id)
    assert any(p["title"] == "新项目" for p in post(client, "sync")["doc"]["pages"].values())
    request(client, "undo", id=plan_id)
    assert all(p["title"] != "新项目" or p["trash"] for p in post(client, "sync")["doc"]["pages"].values())
    stored = request(client, "chat", id=result["chat"])["messages"][-1]
    assert stored["activity"] == result["activity"]


def test_research_only_child_uses_same_sources_and_no_editing(models):
    _, client, site, _ = models
    before = post(client, "sync")
    pid = before["doc"]["home"]
    mock = site.mock = Script(
        call("task", dict(subagent_type="notes-researcher", description="请核对所选页面 " + pid)),
        call("read_page", dict(page_id=pid), "ch1"),
        "子任务核对完成",
        "已综合资料",
    )
    data = dict(
        mode="agent",
        research=True,
        pages=[pid],
        wholePage=pid,
        approval="readonly",
        prompt="交叉核对资料",
        remember=True,
        agentStream=True,
    )
    packets = request(client, "generate", **data)
    assert "finished" in packets[-1], (packets[-1], len(mock.calls))
    assert len(mock.calls) == 4
    assert [tools(b) for b in mock.calls] == [
        {"task", "write_todos", "search_notes", "read_page", "query_database"},
        {"search_notes", "read_page", "query_database"},
        {"search_notes", "read_page", "query_database"},
        {"task", "write_todos", "search_notes", "read_page", "query_database"},
    ]
    assert "子任务核对完成" in str(mock.calls[-1]["messages"][-1])
    assert "欢迎使用" in str(mock.calls[2]["messages"][-1])
    assert "子任务核对完成" not in str(packets) and "已综合资料" in str(packets)
    result = packets[-1]["finished"]
    assert not result.get("plan")
    assert [a for a in result["activity"] if a["kind"] == "research"]
    assert post(client, "sync")["rev"] == before["rev"]
    request(client, "generate", 422, **{**data, "approval": "review"})
    assert len(mock.calls) == 4


@pytest.mark.parametrize(
    "unknown",
    ["execute", "write_file", "read_file", "ls", "grep", "task", "propose", "read_conversation", "delete"],
)
@pytest.mark.asyncio
async def test_denied_tools_never_execute(unknown):
    mock = Script(call(unknown, {}))
    plan = new_plan(False)
    with pytest.raises(Problem, match="范围以外"):
        await run_agent(gateway(mock), plan, "请分析页面")
    assert not plan.operations
    assert unknown not in tools(mock.calls[0])
    assert len(mock.calls) == 1


def test_bad_plan_cannot_commit_or_repeat(models):
    # Do not hand partial tool-call payloads to the graph.
    _, client, site, _ = models
    before = post(client, "sync")
    for calls in (
        [proposal("one"), proposal("two")],
        [proposal("one"), call("propose", '{"operation":', "b")],
    ):
        site.mock = Script(calls)
        result = request(client, "generate", mode="agent", prompt="新增新页面", approval="review")
        assert "error" in result[-1]
        assert len(site.mock.calls) == 1
        assert post(client, "sync")["rev"] == before["rev"]


@pytest.mark.asyncio
async def test_parallel_runs_share_no_credentials_sources_or_drafts():
    async def one(i):
        title = "第" + str(i) + "个样本"
        mock = Script(proposal(title), "核对完成")
        plan = new_plan()
        gw = Gateway("https://provider.example/v1", "demo-token-" + str(i), "quill", mock)
        await run_agent(gw, plan, title)
        assert len(plan.operations) == 1 and plan.operations[0]["arguments"]["title"] == title
        assert all("demo-token" not in str(req) for req in mock.calls)
        assert all(str(j) + "个样本" not in str(mock.calls) for j in range(6) if j != i)

    await asyncio.gather(*(one(i) for i in range(6)))


@pytest.mark.asyncio
async def test_ten_request_budget_blocks_runaway_model():
    mock = Script(*(call("search_notes", {"query": "演示"}, f"r{i}") for i in range(12)))
    with pytest.raises(Problem, match="步骤上限"):
        await run_agent(gateway(mock), new_plan(False), "查找演示")
    assert len(mock.calls) == 10


@pytest.mark.asyncio
async def test_cancel_while_streaming_drops_proposal_and_releases_gateway():
    entered, closed = asyncio.Event(), asyncio.Event()

    async def stall():
        entered.set()
        try:
            await asyncio.Event().wait()
            yield b""
        finally:
            closed.set()

    mock = Script(proposal("草稿"), httpcore.Response(200, content=stall()))
    plan = new_plan()
    task = asyncio.create_task(
        run_agent(gateway(mock), plan, "新建", stream_text=True, status=asyncio.Queue().put)
    )
    await asyncio.wait_for(entered.wait(), 5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await asyncio.wait_for(closed.wait(), 2)
    assert len(mock.calls) == 2


def test_invalid_operation_cannot_be_claimed_as_done_or_trigger_partial_writes(models):
    _, client, site, _ = models
    before = post(client, "sync")
    bad = call(
        "propose",
        dict(
            operation="create_page", arguments_json={"parent_id": "not_an_attached_page", "title": "extra"}
        ),
        "bad",
    )
    site.mock = Script(proposal("pending"), bad, "已处理")
    packets = request(client, "generate", mode="agent", prompt="新建资料", approval="review", remember=True)
    assert "未写入" in packets[-1]["error"]
    assert not request(client, "settings")["chats"]
    assert post(client, "sync")["doc"] == before["doc"]
    site.mock = Script(bad, proposal("corrected"), "已修正")
    packets = request(client, "generate", mode="agent", prompt="新建资料", approval="review", remember=True)
    card = packets[-1]["finished"]["plan"]
    assert "修正" in card["reviewReason"] and not card.get("automatic")
    assert post(client, "sync")["doc"] == before["doc"]
