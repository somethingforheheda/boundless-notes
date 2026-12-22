"""Server-issued support ids are opaque, account-bound and separate from chat permissions."""

import json
import re

from conftest import add, post, public, request

from team.chat_trace import HEADER, RETENTION, inspect_chat
from team.core import now


def start(c, **options):
    payload = dict(action="generate", mode="agent", remember=True, prompt="为密文-18预览新增一页")
    res = c.post("/api/ai", json={**payload, **options})
    assert res.status_code == 200, res.status_code
    ref = res.headers[HEADER]
    assert re.fullmatch("[a-f0-9]{24}", ref)
    return ref, [json.loads(line) for line in res.text.splitlines()][-1]


def test_same_id_across_modes_private_lookup_and_deletion(models):
    app, c, site, _ = models
    key, first = start(c, mode="chat", prompt="不写入日志的短语")
    assert key == first["finished"]["chat"]
    other, second = start(c, chat=key, prompt="把刚才的内容创建为笔记", approval="ask")
    assert key == other == second["finished"]["chat"]
    fresh, _ = start(c)
    assert fresh != key
    info = inspect_chat(site.root, key)
    assert info["saved"] and len(info["attempts"]) == 2
    assert [step["mode"] for step in info["attempts"]] == ["agent", "chat"]
    assert info["attempts"][0]["calls"] == 2
    assert info["attempts"][0]["historyTurns"] == 1
    assert "draft" in info["attempts"][0]["steps"]
    with site.db() as db:
        rows = [dict(r) for r in db.execute("SELECT * FROM ai_attempts")]
        assert len(rows) == 3
        for secret in (
            "demo-writing",
            "provider.example",
            "密文-18",
            "不写入日志的短语",
            "新一周工作安排",
            "plan_id",
        ):
            assert secret not in str(rows)
    # No access via a copied id, not even to another user's diagnostic data.
    stranger = add(app, c, "unrelated")
    request(stranger, "chat", 403, id=key)
    res = stranger.post(
        "/api/ai", json=dict(action="generate", remember=True, mode="chat", chat=key, prompt="a")
    )
    assert res.status_code == 403 and HEADER not in res.headers
    request(stranger, "delete-chat", id=key)
    assert inspect_chat(site.root, key) == info
    request(c, "delete-chat", id=key)
    assert inspect_chat(site.root, key) == dict(chat=key, saved=False, edited=None, attempts=[])
    assert inspect_chat(site.root, fresh)["saved"]


def test_failed_first_turn_has_id_but_no_fake_history_and_retry_keeps_id(models):
    _, c, site, provider = models
    site.mock.responses_status = 429
    key, failed = start(c, model="gpt-6.3-astra")
    assert "error" in failed
    assert not request(c, "settings")["chats"]
    info = inspect_chat(site.root, key)
    assert not info["saved"]
    assert info["attempts"][0]["providerStatus"] == 429
    assert info["attempts"][0]["status"] == "error"
    assert "private upstream" not in str(info)
    site.mock.responses_status = 200
    retry, reply = start(c, model="gpt-6.3-astra", retryChat=key)
    assert key == retry == reply["finished"]["chat"]
    assert len(request(c, "chat", id=key)["messages"]) == 2
    assert [a["status"] for a in inspect_chat(site.root, key)["attempts"]] == ["done", "error"]
    count = len(site.mock.calls)
    # A lost response must not overwrite a previously completed thread.
    request(c, "generate", 409, mode="agent", retryChat=key, remember=True, prompt="duplicate")
    assert len(site.mock.calls) == count


def test_rejected_or_guessed_thread_is_not_a_credential(models):
    app, c, site, _ = models
    starter = c.post(
        "/api/ai",
        json=dict(action="generate", prompt="nope", mode="agent", provider="notmine", remember=True),
    )
    assert starter.status_code == 403
    key = starter.headers[HEADER]
    assert inspect_chat(site.root, key)["attempts"][0]["status"] == "rejected"
    second = add(app, c, "another")
    denied = second.post(
        "/api/ai", json=dict(action="generate", prompt="nope", mode="agent", retryChat=key, remember=True)
    )
    assert denied.status_code == 422 and denied.headers[HEADER] != key
    guessed = "17" * 12
    other, _ = start(c, retryChat=guessed)
    assert other != guessed
    with site.db(True) as db:
        db.execute("UPDATE ai_attempts SET started=? WHERE chat=?", (now() - RETENTION - 2000, key))
    assert inspect_chat(site.root, key)["attempts"] == []
    start(c)
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM ai_attempts WHERE chat=?", (key,)).fetchone()
    guest, path, _ = public(app, c, post(c, "sync")["doc"]["home"])
    res = guest.post(
        path + "/api/ai", json=dict(action="generate", remember=True, chat=other, prompt="nope")
    )
    assert res.status_code == 404 and HEADER not in res.headers


def test_unsaved_writing_creates_no_diagnostic_traces(models):
    _, c, site, _ = models
    res = c.post(
        "/api/ai", json={"action": "generate", "mode": "writing", "skill": "proof", "selected": "示例正文"}
    )
    assert res.status_code == 200 and HEADER not in res.headers
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM ai_attempts").fetchone()
