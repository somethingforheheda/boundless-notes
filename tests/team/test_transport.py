"""Exercise real httpcore HTTP/1.1 framing with the network stream replaced. Never use DNS or sockets."""

import asyncio
import json
import socket
import ssl
from unittest.mock import AsyncMock

import httpcore
import pytest

from team.core import Problem
from team.providers import Gateway


class Socket(httpcore.AsyncMockStream):
    def __init__(self, payload, code=200):
        head = f"HTTP/1.1 {code} response\r\nContent-Length: {len(payload)}\r\nConnection: close\r\n\r\n".encode()
        # Deliberately split UTF-8 characters, JSON tokens and SSE boundaries.
        super().__init__([head] + [payload[i : i + 1] for i in range(len(payload))])
        self.written = bytearray()
        self.sni = None

    async def write(self, buffer, timeout=None):
        self.written.extend(buffer)

    async def start_tls(self, ssl_context, server_hostname=None, timeout=None):
        self.sni = server_hostname
        assert ssl_context.verify_mode == ssl.CERT_REQUIRED and ssl_context.check_hostname
        return self


def intercept(monkeypatch, responses, addresses=("8.8.8.8",)):
    resolve = AsyncMock(
        return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", (i, 443)) for i in addresses]
    )
    stream = AsyncMock(side_effect=responses)
    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", resolve)
    monkeypatch.setattr(httpcore.AnyIOBackend, "connect_tcp", stream)
    return resolve, stream


@pytest.mark.asyncio
async def test_http_stream_pagination_and_guard(monkeypatch):
    first = Socket(b'{"data":[{"id":"quill"}],"has_more":true,"last_id":"a=b"}')
    last = Socket(b'{"data":[{"id":"quill"},{"id":"other"}],"has_more":false}')
    sse = Socket(
        ': heartbeat\r\ndata: {"choices":[{"delta":{"content":"协作"}}]}\n\ndata: [DONE]\n'.encode()
    )
    plain = Socket('{\n  "choices":[{"message":{"content":"回复"}}]\n}'.encode())
    resolve, connect = intercept(monkeypatch, [first, last, sse, plain])
    gw = Gateway("https://studio.example/team/v1", "demo-writing", "quill")
    assert await gw.models() == ["other", "quill"]
    assert first.written.startswith(b"GET /team/v1/models HTTP/1.1") and first.written.endswith(b"\r\n\r\n")
    assert last.written.startswith(b"GET /team/v1/models?after=a%3Db HTTP/1.1")
    assert b"Authorization: Bearer demo-writing" in first.written
    assert [item async for item in gw.complete([])] == ["协作"]
    assert [item async for item in gw.complete([], stream=False)] == ["回复"]
    assert json.loads(plain.written.split(b"\r\n\r\n")[1])["stream"] is False
    assert first.sni == sse.sni == "studio.example" and resolve.call_count == 4
    assert all(c.args[0] == "8.8.8.8" for c in connect.call_args_list)


@pytest.mark.asyncio
async def test_mixed_resolution_and_redirect(monkeypatch):
    gw = Gateway("https://api.example", "demo-writing")
    _, connect = intercept(monkeypatch, [], addresses=("8.8.8.8", "127.0.0.1"))
    with pytest.raises(Problem) as ex:
        await gw.models()
    assert ex.value.status == 422 and not connect.called
    _, connect = intercept(monkeypatch, [Socket(b"", 302)])
    with pytest.raises(Problem) as ex:
        await gw.models()
    assert "重定向" in str(ex.value) and connect.call_count == 1


@pytest.mark.asyncio
async def test_abort_and_upstream_error_privacy(monkeypatch):
    gw = Gateway("https://api.example", "demo-writing", "model")
    intercept(monkeypatch, [Socket(b"private response body", 403)])
    with pytest.raises(Problem) as ex:
        await gw.models()
    assert "private" not in str(ex.value) and "demo-writing" not in str(ex.value)
    _, stream = intercept(monkeypatch, [])
    entered = asyncio.Event()

    async def stalled(*a, **kw):
        entered.set()
        await asyncio.Event().wait()

    stream.side_effect = stalled
    task = asyncio.create_task(gw.models())
    await asyncio.wait_for(entered.wait(), 3)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


@pytest.mark.asyncio
async def test_tool_stream_split_unicode_metering_and_plain_fallback(monkeypatch):
    from team.providers import GatewayEvents

    text = json.dumps({"choices": [{"delta": {"content": "草稿"}}]}, ensure_ascii=False)
    stream = Socket(
        (
            ": alive\r\n\r\ndata: "
            + text
            + '\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
        ).encode()
    )
    plain = Socket('{"choices":[{"message":{"role":"assistant","content":"完整回复"}}]}\n'.encode())
    _, connect = intercept(monkeypatch, [stream, plain])
    gw = Gateway("https://studio.example/v1", "demo-writing", "quill")
    calls = []
    gw.reserve = lambda: calls.append(True)
    for expected in ("草稿", "完整回复"):
        body = b"".join([chunk async for chunk in GatewayEvents(gw, {"stream": True})])
        assert body.endswith(b"data: [DONE]\n\n") and expected in body.decode()
        assert b'"delta"' in body and b'"message"' not in body
    assert calls == [True, True] and connect.call_count == 2
    assert stream.sni == plain.sni == "studio.example"
    assert b"Authorization: Bearer demo-writing" in stream.written


@pytest.mark.asyncio
async def test_stream_adapter_rejects_partial_invalid_and_unfinished_tool_calls(monkeypatch):
    from team.providers import GatewayEvents

    samples = [
        b'data: {"choices":[{"delta":{"content":"text"}}]}\n\n',
        b'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
        b"data: [DONE]\n\n",
        b'data: {"error":"upstream private response"}\n\n',
        b"not valid JSON\n\n",
    ]
    intercept(monkeypatch, [Socket(sample) for sample in samples])
    gw = Gateway("https://studio.example/v1", "demo-writing", "quill")
    for _ in samples:
        with pytest.raises(Problem) as raised:
            _ = [chunk async for chunk in GatewayEvents(gw, {"stream": True})]
        assert "private" not in str(raised.value)
        assert "demo-writing" not in str(raised.value)
@pytest.mark.asyncio
async def test_responses_transport_uses_the_bound_provider_and_keeps_preview_text_only(monkeypatch):
    from team.providers import response_json

    final = {
        "status": "completed",
        "output": [
            {"type": "message", "content": [{"type": "output_text", "text": "已生成预览"}]},
        ],
    }
    frames = [
        {"type": "response.created"},
        {"type": "response.reasoning_summary_text.delta", "delta": "private metadata"},
        {"type": "response.function_call_arguments.delta", "delta": "private arguments"},
        {"type": "response.output_text.delta", "delta": "已生成"},
        {"type": "response.output_text.delta", "delta": "预览"},
        {"type": "response.completed", "response": final},
    ]
    data = "\r\n\r\n".join("data: " + json.dumps(x, ensure_ascii=False) for x in frames)
    stream = Socket(data.encode())
    _, connect = intercept(monkeypatch, [stream])
    gw = Gateway("https://studio.example/group/v1", "demo-research", "gpt-6.3-astra")
    reserved = []
    gw.reserve = lambda: reserved.append(True)
    preview = []

    async def show(chunk):
        preview.append(chunk)

    response = await response_json(gw, {"model": gw.model, "input": [], "store": True}, show)
    assert response == final
    assert preview == [{"answerDelta": "已生成", "fresh": True}, {"answerDelta": "预览", "fresh": False}]
    assert stream.written.startswith(b"POST /group/v1/responses HTTP/1.1")
    assert b"Authorization: Bearer demo-research" in stream.written
    body = json.loads(stream.written.split(b"\r\n\r\n", 1)[1])
    assert body["stream"] and body["store"] is False
    assert stream.sni == "studio.example" and reserved == [True] and connect.call_count == 1
    for forbidden in ["conversation", "previous_response_id"]:
        with pytest.raises(Problem):
            await response_json(gw, {forbidden: "other-session"})
    assert connect.call_count == 1 and reserved == [True]


@pytest.mark.asyncio
async def test_responses_invalid_and_repeated_operations_are_never_accepted(monkeypatch):
    from team.providers import response_json

    operation = dict(type="function_call", name="propose", arguments="{}", call_id="call_a")
    bad = [
        {"status": "completed", "output": [operation, operation]},
        {"status": "completed", "output": [{**operation, "status": "incomplete"}]},
        {"status": "completed", "output": [{**operation, "call_id": ""}]},
        {"status": "failed", "output": [operation], "error": {"message": "private upstream body"}},
        {"status": "in_progress", "output": [operation]},
        {"status": "completed", "output": []},
    ]
    sockets = [Socket(json.dumps(r).encode()) for r in bad]
    _, connect = intercept(monkeypatch, sockets)
    gw = Gateway("https://studio.example/v1", "demo-writing", "gpt-6.3-astra")
    for _ in bad:
        with pytest.raises(Problem) as ex:
            await response_json(gw, {})
        assert "private" not in str(ex.value) and "demo-writing" not in str(ex.value)
    assert connect.call_count == len(bad)
