"""User-scoped OpenAI-compatible transport. Only the requested HTTPS origin is contacted."""

import asyncio
import contextlib
import ipaddress
import json
import re
import socket
import ssl
from urllib.parse import urlencode, urlsplit, urlunsplit

import httpcore

from .core import Problem, dump, load, need, now, text, uid

MAX_RESPONSE = 6 << 20
ASTRA = re.compile(r"(?:^|[/:])gpt-6\.[23]-astra(?:-\d{4}-\d{2}-\d{2})?$", re.I)
FIXED_EFFORTS = ("low", "medium", "high", "xhigh", "max")


def reasoning_effort(model, value):
    if value in (None, "auto"):
        return None
    need(
        bool(ASTRA.search(model)) and value in FIXED_EFFORTS,
        "这个模型不支持所选思考强度，请切换到默认",
        422,
    )
    return value


class EndpointMissing(Problem):
    """HTTP route unavailable, before a model returned any output."""


def canonical(raw):
    raw = text(raw, 600).strip().rstrip("/")
    need(
        not any(c in raw for c in ("\\", "?", "#", "@", "%", " ")) and not any(ord(c) < 33 for c in raw),
        "地址中请勿包含凭据、参数或片段",
        422,
    )
    try:
        parts = urlsplit(raw)
        host = (parts.hostname or "").lower().encode("idna").decode("ascii")
        port = parts.port
    except (ValueError, UnicodeError):
        raise Problem("无效的服务地址", 422)
    need(
        parts.scheme == "https"
        and host
        and re.fullmatch(r"[a-z0-9.-]+", host)
        and ".." not in host
        and not host.endswith((".local", ".internal", ".localhost", "."))
        and host != "localhost"
        and port != 0,
        "请填写有效的 HTTPS 服务地址",
        422,
    )
    need(
        re.fullmatch(r"[a-zA-Z0-9_./~-]*", parts.path)
        and ".." not in parts.path
        and not parts.path.endswith(
            ("/chat/completions", "/responses", "/messages", "/models", "/audio/transcriptions")
        ),
        "请填写 API 根地址，例如 https://example.org 或 https://example.org/v1",
        422,
    )
    return urlunsplit(
        ("https", host + (":" + str(port) if port and port != 443 else ""), parts.path, "", "")
    )


def public_ip(raw):
    ip = ipaddress.ip_address(raw)
    if ip.version == 6:
        if ip.ipv4_mapped:
            return public_ip(ip.ipv4_mapped)
        if (
            ip.sixtofour
            or ip.teredo
            or ip in ipaddress.ip_network("64:ff9b::/96")
            or ip in ipaddress.ip_network("64:ff9b:1::/48")
        ):
            return False
    return ip.is_global and not (
        ip.is_multicast or ip.is_unspecified or ip.is_reserved or ip.is_link_local or ip.is_loopback
    )


class PublicNetwork(httpcore.AnyIOBackend):
    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        # Resolve exactly once, reject mixed answers and use the numeric address for TCP.
        # httpcore still uses the original URL's hostname for SNI and certificate validation.
        infos = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM), 6
        )
        need(
            infos and all(public_ip(info[4][0]) for info in infos),
            "此地址不可用，请选择公网 HTTPS 服务",
            422,
        )
        for i, info in enumerate(infos[:3]):
            try:
                return await super().connect_tcp(info[4][0], port, timeout, local_address, socket_options)
            except (httpcore.ConnectTimeout, httpcore.ConnectError):
                if i + 1 == min(len(infos), 3):
                    raise


def auth(secret):
    key = text(secret, 4096).strip()
    need(all(32 < ord(ch) < 127 for ch in key), "密钥格式错误", 422)
    return {"Authorization": "Bearer " + key, "Accept-Encoding": "identity"}


from .usage import count, guard


class Gateway:
    """All paths including framework tool calls share the same connection policy and output limits."""

    def __init__(self, base, key, model="", mock=None):
        self.base = canonical(base)
        self.headers = auth(key)
        self.model = model
        self.mock = mock
        self.reserve = None
        self.effort = None
        self.protocol = None
        self.request_count = 0
        self.last_status = None

    @contextlib.asynccontextmanager
    async def request(self, path, body=None, media="application/json", timeout=90):
        method = "POST" if body is not None else "GET"
        # Apply the choice at the final transport boundary on every tool turn.
        # Never send an explicit null, nor alter model listing or transcription.
        if self.effort and isinstance(body, dict):
            if path == "/responses":
                body = {**body, "reasoning": {**(body.get("reasoning") or {}), "effort": self.effort}}
            elif path == "/chat/completions":
                need(self.effort != "max", "最高思考强度需要 Responses 接口，请改用超高或更换供应商", 422)
                body = {**body, "reasoning_effort": self.effort}
        content = body if isinstance(body, bytes) else dump(body).encode() if body is not None else None
        headers = {**self.headers, "Content-Type": media}
        if content is not None:
            headers["Content-Length"] = str(len(content))
        url = self.base + path
        try:
            async with asyncio.timeout(timeout):
                if self.reserve:
                    await asyncio.to_thread(self.reserve)
                self.protocol = {"/responses": "responses", "/chat/completions": "chat"}.get(path)
                self.request_count += 1
                self.last_status = None
                if self.mock:
                    async with self.mock(method, url, headers, content) as r:
                        self.status(r.status)
                        yield r
                    return
                ctx = ssl.create_default_context()
                async with httpcore.AsyncConnectionPool(
                    network_backend=PublicNetwork(), ssl_context=ctx
                ) as pool:
                    async with pool.stream(
                        method,
                        url,
                        headers=headers,
                        content=content,
                        extensions={"timeout": {"read": timeout, "write": 25, "connect": 10, "pool": 8}},
                    ) as r:
                        self.status(r.status)
                        yield r
        except Problem:
            raise
        except (TimeoutError, httpcore.TimeoutException):
            raise Problem("模型接口响应超时", 504) from None
        except Exception:
            raise Problem("模型连接失败，请检查地址、协议和密钥", 502) from None

    def status(self, status):
        self.last_status = status
        if 200 <= status <= 299:
            return
        if status in (404, 405, 501):
            if self.effort == "max":
                raise Problem("最高思考强度需要 Responses 接口，请改用超高或更换供应商", 502)
            raise EndpointMissing("供应商没有提供这个接口，请核对地址或手动填写模型", 502)
        if status in (400, 422) and self.effort:
            raise Problem("供应商未接受本次请求，请尝试默认思考强度或缩短输入", 502)
        message = {
            401: "Key 无效或已过期",
            403: "Key 没有该模型或分组的权限",
            429: "供应商额度不足或请求过于频繁",
            400: "模型不支持请求中的部分参数，或上下文过长",
            413: "模型输入过长",
        }
        raise Problem(
            message.get(
                status,
                "模型服务返回异常，未跟随重定向" if 300 <= status < 400 else "模型服务暂时不可用",
            ),
            502,
        )

    async def json(self, path, body=None, media="application/json", timeout=90):
        async with self.request(path, body, media, timeout) as r:
            output = bytearray()
            async for chunk in r.aiter_stream():
                output.extend(chunk)
                need(len(output) <= MAX_RESPONSE, "模型响应过大", 502)
            try:
                value = json.loads(output)
            except ValueError:
                raise Problem("上游没有返回有效的 JSON", 502)
            need(isinstance(value, dict), "响应格式不兼容", 502)
            return value

    async def models(self):
        ids = set()
        after = ""
        seen = set()
        for _ in range(30):
            result = await self.json(
                "/models" + ("?" + urlencode({"after": after}) if after else ""), timeout=15
            )
            data = result.get("data")
            need(isinstance(data, list), "没有返回模型列表，请手动填写模型", 502)
            for item in data:
                name = item.get("id") if isinstance(item, dict) else item
                if isinstance(name, str) and 0 < len(name.strip()) <= 256:
                    ids.add(name.strip())
            if not result.get("has_more"):
                return sorted(ids)
            after = result.get("last_id") or (
                data[-1].get("id") if data and isinstance(data[-1], dict) else None
            )
            need(isinstance(after, str) and after and after not in seen, "模型分页响应无效", 502)
            seen.add(after)
        raise Problem("上游模型分页过多，可手动指定模型", 502)

    async def _complete_responses(self, messages, stream=True):
        parts = []
        for msg in messages:
            content = msg["content"]
            if isinstance(content, list):
                content = [
                    {"type": "input_image", "image_url": item["image_url"]["url"]}
                    if item["type"] == "image_url"
                    else {"type": "input_text", "text": item["text"]}
                    for item in content
                ]
            parts.append(dict(role=msg["role"], content=content))
        answered = False
        async for item in response_output(self, {"model": self.model, "input": parts}, bool(stream)):
            if isinstance(item, str) and item:
                answered = True
                yield item
        need(answered, "该模型没有返回文本", 502)

    async def complete(self, messages, stream=True):
        if self.effort == "max":
            # Chat Completions can reject max. Preserve the explicit choice
            # and don't submit a second paid request at a different effort.
            async for item in self._complete_responses(messages, stream):
                yield item
            return
        payload = {"model": self.model, "messages": messages, "stream": stream}
        content = False
        try:
            async with self.request("/chat/completions", payload, timeout=150) as r:
                pending = bytearray()
                size = 0
                has_sse = False
                async for part in r.aiter_stream():
                    size += len(part)
                    need(size <= MAX_RESPONSE, "模型输出超出限制", 502)
                    pending.extend(part)
                    while b"\n" in pending:
                        line, _, pending = pending.partition(b"\n")
                        line = line.strip()
                        if not line or line.startswith((b":", b"event:")):
                            continue
                        if not line.startswith(b"data:"):
                            if not has_sse:
                                pending = line + b"\n" + pending
                                break
                            continue
                        has_sse = True
                        raw = line[5:].strip()
                        if raw == b"[DONE]":
                            need(content, "该模型没有返回文本", 502)
                            return
                        if not raw:
                            continue
                        try:
                            item = json.loads(raw)
                        except (ValueError, UnicodeDecodeError):
                            raise Problem("模型返回格式不兼容", 502) from None
                        need(isinstance(item, dict) and not item.get("error"), "模型生成失败", 502)
                        choices = item.get("choices")
                        first = choices[0] if isinstance(choices, list) and choices and isinstance(choices[0], dict) else {}
                        delta = (first.get("delta") or {}).get("content") if isinstance(first.get("delta"), dict) else None
                        if isinstance(delta, str) and delta:
                            content = True
                            yield delta
                if not has_sse:
                    try:
                        data = json.loads(pending)
                    except (ValueError, UnicodeDecodeError):
                        raise Problem("上游没有返回有效的 JSON", 502) from None
                    need(isinstance(data, dict) and not data.get("error"), "模型生成失败", 502)
                    choices = data.get("choices")
                    first = choices[0] if isinstance(choices, list) and choices and isinstance(choices[0], dict) else {}
                    msg = (first.get("message") or {}).get("content") if isinstance(first.get("message"), dict) else None
                    if isinstance(msg, str) and msg:
                        content = True
                        yield msg
                else:
                    tail = pending.strip()
                    if tail.startswith(b"data:"):
                        raw_tail = tail[5:].strip()
                        if raw_tail and raw_tail != b"[DONE]":
                            try:
                                item = json.loads(raw_tail)
                            except (ValueError, UnicodeDecodeError):
                                raise Problem("模型返回格式不兼容", 502) from None
                            need(isinstance(item, dict) and not item.get("error"), "模型生成失败", 502)
                            choices = item.get("choices")
                            first = choices[0] if isinstance(choices, list) and choices and isinstance(choices[0], dict) else {}
                            msg = (first.get("delta") or {}).get("content") if isinstance(first.get("delta"), dict) else None
                            if isinstance(msg, str) and msg:
                                content = True
                                yield msg
                need(content, "该模型没有返回文本", 502)
        except EndpointMissing:
            if content:
                raise
            async for item in self._complete_responses(messages, stream):
                yield item


class GatewayEvents:
    """Stream Chat Completions through the same metered network path as JSON requests."""

    def __init__(self, gateway, payload):
        self.events = self.iter_events(gateway, payload)

    def __aiter__(self):
        return self.events

    async def aclose(self):
        await self.events.aclose()

    @staticmethod
    def normalize(raw):
        # Some compatible gateways ignore stream=true and send a complete message.
        try:
            obj = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            raise Problem("代理收到的流式数据格式不兼容", 502) from None
        need(
            isinstance(obj, dict) and not obj.get("error") and isinstance(obj.get("choices"), list),
            "代理没有收到可用内容",
            502,
        )
        done = False
        for i, choice in enumerate(obj["choices"]):
            if choice.get("message") is not None and not choice.get("delta"):
                obj["object"] = "chat.completion.chunk"
                delta = choice["delta"] = choice.pop("message")
                for index, call in enumerate(delta.get("tool_calls") or []):
                    call.setdefault("index", index)
                if not choice.get("finish_reason"):
                    choice["finish_reason"] = "tool_calls" if delta.get("tool_calls") else "stop"
            choice.setdefault("index", i)
            finish = choice.get("finish_reason")
            if finish:
                need(finish in ("stop", "tool_calls", "function_call"), "代理回复不完整，未写入笔记", 502)
                done = True
        return b"data: " + dump(obj).encode() + b"\n\n", done

    async def iter_events(self, gateway, payload):
        size = 0
        pending = bytearray()
        plain = None
        finished = False
        async with gateway.request("/chat/completions", payload, timeout=150) as response:
            async for chunk in response.aiter_stream():
                size += len(chunk)
                need(size <= MAX_RESPONSE, "代理响应过大", 502)
                pending.extend(chunk)
                if plain is None:
                    if not pending.strip():
                        continue
                    plain = pending.lstrip().startswith(b"{")
                if plain:
                    continue
                while b"\n" in pending:
                    line, _, pending = pending.partition(b"\n")
                    if not line.startswith(b"data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw:
                        continue
                    if raw == b"[DONE]":
                        need(finished, "代理响应中断，未写入笔记", 502)
                        yield b"data: [DONE]\n\n"
                        return
                    event, done = self.normalize(raw)
                    finished = finished or done
                    yield event
            if plain:
                event, finished = self.normalize(pending)
                yield event
            else:
                tail = pending.strip()
                if tail.startswith(b"data:"):
                    raw_tail = tail[5:].strip()
                    if raw_tail and raw_tail != b"[DONE]":
                        event, done = self.normalize(raw_tail)
                        finished = finished or done
                        yield event
            need(finished, "代理响应中断，未写入笔记", 502)
            yield b"data: [DONE]\n\n"


async def response_packets(response):
    """One JSON reply or bounded UTF-8 server-sent events, including split characters."""
    size = 0
    pending = bytearray()
    plain = None

    def parse(raw):
        try:
            item = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            raise Problem("Responses 接口返回的内容无法解析，未写入笔记", 502) from None
        need(isinstance(item, dict), "Responses 接口返回格式不兼容", 502)
        return item

    async for chunk in response.aiter_stream():
        size += len(chunk)
        need(size <= MAX_RESPONSE, "代理响应过大", 502)
        pending.extend(chunk)
        if plain is None:
            if not pending.strip():
                continue
            plain = pending.lstrip().startswith(b"{")
        if plain:
            continue
        while b"\n" in pending:
            line, _, pending = pending.partition(b"\n")
            if not line.startswith(b"data:"):
                continue
            raw = line[5:].strip()
            if raw == b"[DONE]":
                return
            if raw:
                yield parse(raw)
    if plain:
        yield {"type": "response.completed", "response": parse(pending)}
    elif pending.strip().startswith(b"data:"):
        raw = pending.strip()[5:].strip()
        if raw and raw != b"[DONE]":
            yield parse(raw)


async def response_output(gateway, payload, streaming):
    """Stream only visible answer text to the UI. Hand the graph a complete
    response so fragmented or interrupted tool arguments can never execute.
    The transcript stays in this task and never uses a hosted conversation.
    """
    body = {**payload, "stream": streaming, "store": False}
    need(
        not body.get("previous_response_id") and not body.get("conversation"),
        "代理上下文无效",
        422,
    )
    finished = None
    items = {}
    size = 0
    async with gateway.request("/responses", body, timeout=150) as response:
        async for event in response_packets(response):
            kind = event.get("type")
            need(
                not event.get("error")
                and kind
                not in (
                    "error",
                    "response.failed",
                    "response.incomplete",
                    "response.cancelled",
                ),
                "模型未完成本次响应，未写入笔记",
                502,
            )
            if kind == "response.output_text.delta" and streaming:
                delta = event.get("delta")
                if isinstance(delta, str) and delta:
                    size += len(delta)
                    need(size <= 100000, "代理回答过长", 502)
                    yield delta
            elif kind == "response.output_item.done":
                index = event.get("output_index")
                need(
                    type(index) is int and index >= 0 and index not in items,
                    "模型返回了无效的操作顺序",
                    502,
                )
                items[index] = event.get("item")
            elif kind == "response.completed":
                finished = event.get("response")
                break
    need(
        isinstance(finished, dict)
        and finished.get("status") == "completed"
        and not finished.get("error")
        and not finished.get("incomplete_details"),
        "Responses 接口响应中断或未完成，未写入笔记",
        502,
    )
    # Some gateways return only the final envelope after output_item.done.
    if not finished.get("output") and items:
        need(sorted(items) == list(range(len(items))), "模型返回的操作不完整", 502)
        finished["output"] = list(map(items.get, range(len(items))))
    output = finished.get("output")
    need(isinstance(output, list) and output, "模型没有返回可用的回答或操作", 502)
    call_ids = set()
    streamed = size > 0
    for item in output:
        need(
            isinstance(item, dict) and item.get("status") in (None, "completed"),
            "模型输出不完整",
            502,
        )
        if item.get("type") == "function_call":
            cid = item.get("call_id")
            need(
                isinstance(cid, str) and cid and cid not in call_ids,
                "模型返回了重复或缺失编号的操作",
                502,
            )
            call_ids.add(cid)
            need(
                isinstance(item.get("arguments"), str) and item.get("name"),
                "模型返回的操作参数不完整",
                502,
            )
        if item.get("type") == "message" and not streamed:
            for part in item.get("content", []):
                if part.get("type") == "output_text" and isinstance(part.get("text"), str) and part["text"]:
                    size += len(part["text"])
                    need(size <= 100000, "回答过长", 502)
                    yield part["text"]
    yield finished


async def response_json(gateway, payload, preview=None):
    fresh = True
    async for item in response_output(gateway, payload, bool(preview)):
        if isinstance(item, dict):
            return item
        if preview:
            await preview({"answerDelta": item, "fresh": fresh})
            fresh = False
    raise Problem("没有收到完整的模型回答", 502)


def lists(db, user):
    return [
        dict(id=r["id"], name=r["name"], base=r["base"], models=load(r["models"]), updated=r["updated"])
        for r in db.execute(
            "SELECT id,name,base,models,updated FROM providers WHERE user=? ORDER BY rowid", (user,)
        )
    ]


def settings(db, user):
    row = db.execute("SELECT data FROM ai_prefs WHERE user=?", (user,)).fetchone()
    return load(row[0]) if row else {}


def credentials(site, db, u, m):
    existing = None
    if key := m.get("id"):
        existing = db.execute("SELECT * FROM providers WHERE id=? AND user=?", (key, u.id)).fetchone()
        need(existing)
    base = canonical(m.get("base") or (existing["base"] if existing else ""))
    secret = m.get("secret")
    if not secret:
        need(existing and base == existing["base"], "请输入此地址对应的 API Key", 422)
        secret = site.open(existing["secret"])
    auth(secret)
    if site.lab:
        need(
            getattr(site, "mock", None)
            and secret in {"demo-writing", "demo-research", "demo-empty", "demo-error", "demo-pages"},
            "本地示例环境只接受演示 Key",
            422,
        )
    return base, secret


def reset_binding(db, user, key):
    # Model availability and permission to run a job belong to one credential and endpoint.
    choices = settings(db, user)
    for mode in ("chat", "writing", "agent", "audio"):
        if choices.get(mode, {}).get("provider") == key:
            choices.pop(mode)
    db.execute("INSERT OR REPLACE INTO ai_prefs VALUES(?,?)", (user, dump(choices)))
    for r in db.execute("SELECT id,settings FROM agents WHERE user=?", (user,)).fetchall():
        data = load(r["settings"])
        if data.get("provider") == key:
            data["enabled"] = False
            db.execute("UPDATE agents SET settings=?,updated=? WHERE id=?", (dump(data), now(), r["id"]))


def prefs(site, db, u, cmd, m):
    if cmd == "provider":
        base, secret = credentials(site, db, u, m)
        name = text(m.get("name"), 70)
        id = m.get("id") or uid()
        models = m.get("models") if m.get("models") is not None else []
        need(
            isinstance(models, list)
            and len(models) <= 10000
            and all(isinstance(k, str) and len(k) <= 256 for k in models),
            "模型列表太大",
            422,
        )
        prev = db.execute("SELECT * FROM providers WHERE user=? AND id=?", (u.id, id)).fetchone()
        version = now()
        if prev:
            if m.get("version") is not None:
                need(m["version"] == prev["updated"], "模型设置已被其他设备修改，请重新打开设置", 409)
            if base != prev["base"] or site.open(prev["secret"]) != secret:
                reset_binding(db, u.id, id)
                version = max(version, prev["updated"] + 1)
            else:
                version = prev["updated"]
        db.execute(
            "INSERT OR REPLACE INTO providers VALUES(?,?,?,?,?,?,?)",
            (id, u.id, name, base, site.seal(secret), dump(sorted(set(models))), version),
        )
        m["id"] = id
    if cmd == "delete-provider":
        pid = m.get("id")
        need(isinstance(pid, str) and pid, "请指定要删除的供应商", 422)
        db.execute("DELETE FROM providers WHERE user=? AND id=?", (u.id, pid))
        reset_binding(db, u.id, pid)
    if cmd in ("prefs", "provider") and "defaults" in m:
        need(isinstance(m["defaults"], dict), "默认配置格式无效", 422)
        previous = settings(db, u.id)
        for which, v in m["defaults"].items():
            if which == "dailyLimit":
                need(type(v) == int and 0 <= v <= 100000, "请求上限需要是 0 至 100000 的整数", 422)
                previous[which] = v
                continue
            if which == "instructions":
                previous[which] = text(v, 5000, True)
                continue
            if which == "approval":
                need(v in ("ask", "readonly"))
                previous[which] = v
                continue
            if which == "tools":
                previous[which] = bool(v)
                continue
            if which == "order":
                need(isinstance(v, list) and all(isinstance(x, str) for x in v))
                previous[which] = v
                continue
            need(which in ("writing", "chat", "agent", "audio"))
            if v is None:
                previous.pop(which, None)
                continue
            need(isinstance(v, dict), "模型配置格式无效", 422)
            provider = v.get("provider") or m.get("id")
            if not v.get("model"):
                previous.pop(which, None)
                continue
            need(db.execute("SELECT 1 FROM providers WHERE id=? AND user=?", (provider, u.id)).fetchone())
            previous[which] = dict(provider=provider, model=text(v["model"], 256))
            if which != "audio" and (effort := reasoning_effort(v["model"], v.get("reasoningEffort"))):
                previous[which]["reasoningEffort"] = effort
        db.execute("INSERT OR REPLACE INTO ai_prefs VALUES(?,?)", (u.id, dump(previous)))
    return dict(providers=lists(db, u.id), defaults=settings(db, u.id), usage=count(db, u.id))


def gateway(site, db, u, m, kind="chat", automatic=None, *, agent_binding=None):
    cfg = settings(db, u.id)
    default = cfg.get(kind) or ((cfg.get("chat") or cfg.get("agent")) if kind != "audio" else None) or {}
    pid = m.get("provider") or default.get("provider")
    model = m.get("model") or default.get("model")
    need(pid and model, "请先在「AI 与模型」设置自己的模型", 422)
    base, secret = credentials(site, db, u, {"id": pid})
    gw = Gateway(base, secret, text(model, 256), getattr(site, "mock", None))
    if kind in ("agent", "chat", "writing"):
        same = pid == default.get("provider") and model == default.get("model")
        effort = m.get("reasoningEffort", default.get("reasoningEffort") if same else None)
        gw.effort = reasoning_effort(gw.model, effort)
    version = db.execute("SELECT updated FROM providers WHERE id=? AND user=?", (pid, u.id)).fetchone()[0]
    gw.reserve = guard(
        site,
        db,
        u,
        pid,
        kind,
        automatic=automatic,
        agent_binding=agent_binding,
        version=version,
        check_access=bool(
            automatic or m.get("chat") or m.get("originPage") or m.get("pages") or m.get("dbs")
        ),
    )
    return gw
