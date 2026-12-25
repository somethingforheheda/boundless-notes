"""LangGraph's model adapter. Only the account's metered Gateway may perform IO."""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import PrivateAttr

from .core import Problem, dump, need
from .providers import ASTRA, EndpointMissing, GatewayEvents, response_json


def message_text(message):
    if isinstance(message.content, str):
        return message.content
    return "\n".join(
        part if isinstance(part, str) else part.get("text", "")
        for part in message.content
        if isinstance(part, str) or (isinstance(part, dict) and part.get("type") in ("text", "output_text"))
    )


def wire_messages(messages, responses, images=()):
    """Rebuild one stateless call. Never forward graph state, internal ids or credentials."""
    out = []
    for m in messages:
        content = message_text(m)
        if m.type == "tool":
            out.append(
                dict(type="function_call_output", call_id=m.tool_call_id, output=content)
                if responses
                else dict(role="tool", tool_call_id=m.tool_call_id, content=content)
            )
        elif m.type == "ai":
            calls = m.tool_calls
            if responses:
                # Stateless reasoning models need the matching reasoning items with their tool calls.
                out.extend(m.additional_kwargs.get("boundless_reasoning", []))
                if content:
                    out.append(dict(role="assistant", content=content))
                for c in calls:
                    out.append(
                        dict(type="function_call", call_id=c["id"], name=c["name"], arguments=dump(c["args"]))
                    )
            else:
                entry = dict(role="assistant", content=content or None)
                if calls:
                    entry["tool_calls"] = [
                        dict(
                            id=c["id"],
                            type="function",
                            function=dict(name=c["name"], arguments=dump(c["args"])),
                        )
                        for c in calls
                    ]
                    if reasoning := m.additional_kwargs.get("reasoning_content"):
                        entry["reasoning_content"] = reasoning
                out.append(entry)
        else:
            need(m.type in ("human", "system"), "代理消息格式不兼容", 502)
            out.append(dict(role="user" if m.type == "human" else "system", content=content))
    # Keep binary inputs out of graph state, persistence, and delegated tasks.
    if images:
        current = next((item for item in reversed(out) if item.get("role") == "user"), None)
        need(current and isinstance(current["content"], str), "图片缺少本次指令", 422)
        if responses:
            parts = [{"type": "input_text", "text": current["content"]}]
            parts.extend({"type": "input_image", "image_url": image} for image in images)
        else:
            parts = [{"type": "text", "text": current["content"]}]
            parts.extend({"type": "image_url", "image_url": {"url": image}} for image in images)
        current["content"] = parts
    return out


async def chat_turn(gateway, body, preview):
    """Join partial JSON only after a validated end of stream, never inside the UI."""
    calls, output, reasoning = {}, [], []
    size = 0
    async for frame in GatewayEvents(gateway, body):
        if frame.startswith(b"data: [DONE]"):
            continue
        choices = json.loads(frame[6:])["choices"]
        if not choices:
            continue
        need(len(choices) == 1 and choices[0]["index"] == 0, "代理返回了多个候选结果，未写入笔记", 502)
        delta = choices[0].get("delta") or {}
        if part := delta.get("content"):
            need(isinstance(part, str), "模型返回的文本格式不兼容", 502)
            size += len(part)
            need(size <= 100000, "代理回答过长", 502)
            if preview:
                await preview({"answerDelta": part, "fresh": not output})
            output.append(part)
        if isinstance(delta.get("reasoning_content"), str):
            reasoning.append(delta["reasoning_content"])
        for i, part in enumerate(delta.get("tool_calls") or ()):
            index = part.get("index", i)
            need(type(index) is int and 0 <= index < 36, "工具编号无效", 502)
            item = calls.setdefault(index, dict(id="", name="", arguments=""))
            fn = part.get("function") or {}
            for key, value in (
                ("id", part.get("id")),
                ("name", fn.get("name")),
                ("arguments", fn.get("arguments")),
            ):
                if value:
                    need(isinstance(value, str), "工具参数格式不兼容", 502)
                    if key != "arguments" and item[key] == value:
                        continue
                    item[key] += value
    need(sorted(calls) == list(range(len(calls))), "模型返回的操作不完整", 502)
    extra = {"reasoning_content": "".join(reasoning)} if reasoning and calls else {}
    return "".join(output), [calls[k] for k in sorted(calls)], extra


async def responses_turn(gateway, body, preview):
    result = await response_json(gateway, body, preview)
    output, calls, reasoning = [], [], []
    for item in result["output"]:
        if item["type"] == "function_call":
            calls.append(dict(id=item["call_id"], name=item["name"], arguments=item["arguments"]))
        elif item["type"] == "message":
            output.extend(p["text"] for p in item["content"] if p.get("type") == "output_text")
        elif item["type"] == "reasoning" and item.get("encrypted_content"):
            reasoning.append(dict(type="reasoning", summary=[], encrypted_content=item["encrypted_content"]))
    extra = {"boundless_reasoning": reasoning} if reasoning and calls else {}
    return "".join(output), calls, extra


@dataclass
class Turn:
    """One shared budget, even when a read-only research helper is used."""

    gateway: object = field(repr=False)
    preview: object = field(repr=False)
    progress: object = field(repr=False)
    requests: int = 0
    tool_count: int = 0
    research_calls: int = 0
    delegated: int = 0
    missing_edit: object = field(default=None, repr=False)
    images: tuple = field(default=(), repr=False)
    corrected: bool = False
    responses: bool = field(init=False)

    def __post_init__(self):
        self.responses = bool(ASTRA.search(self.gateway.model))

    async def invoke(self, messages, schemas, researcher, *, force=False):
        need(self.requests < 10, "已达到代理步骤上限，没有写入任何内容", 422)
        if researcher:
            need(self.research_calls < 3 and self.requests < 9, "已达到资料核对上限，请缩小资料范围", 422)
            self.research_calls += 1
        self.requests += 1
        gw = self.gateway
        preview = None if researcher else self.preview
        images = () if researcher else self.images
        def responses_body():
            tools = [dict(type="function", **t["function"]) for t in schemas]
            body = dict(model=gw.model, input=wire_messages(messages, True, images), tools=tools)
            if force:
                body["tool_choice"] = {"type": "function", "name": "propose"}
            return body

        tried_responses = False
        if self.responses:
            tried_responses = True
            try:
                return await responses_turn(gw, responses_body(), preview)
            except EndpointMissing:
                # Only an absent route, before any result or side effect, permits one fallback.
                if self.requests != 1 or self.tool_count or researcher:
                    raise
                self.responses = False
        body = dict(
            model=gw.model,
            messages=wire_messages(messages, False, images),
            tools=schemas,
            stream=bool(preview),
        )
        if force:
            body["tool_choice"] = {"type": "function", "function": {"name": "propose"}}
        try:
            return await chat_turn(gw, body, preview)
        except EndpointMissing:
            if tried_responses or self.requests != 1 or self.tool_count or researcher:
                raise
            self.responses = True
            return await responses_turn(gw, responses_body(), preview)

    async def decode(self, result, offered):
        answer, calls, extra = result
        need(isinstance(answer, str) and (answer.strip() or calls), "模型没有返回可用的回答或操作", 502)
        need(len(answer) <= 100000, "代理回答过长", 502)
        self.tool_count += len(calls)
        need(self.tool_count <= 36, "已达到工具调用上限，未写入笔记", 422)
        parsed, ids = [], set()
        for call in calls:
            name, cid = call["name"], call["id"]
            need(name in offered, "模型请求了当前范围以外的工具，未写入笔记", 422)
            need(
                isinstance(cid, str) and 0 < len(cid) <= 256 and cid not in ids,
                "模型返回了重复或缺失编号的操作",
                502,
            )
            ids.add(cid)
            try:
                args = json.loads(call["arguments"])
            except (TypeError, ValueError):
                raise Problem("模型返回的工具参数不完整，未写入笔记", 502) from None
            need(isinstance(args, dict), "模型返回的工具参数无效", 502)
            if name == "propose" and isinstance(args.get("arguments_json"), dict):
                args["arguments_json"] = dump(args["arguments_json"])
            if name == "task":
                need(
                    not self.delegated and args.get("subagent_type") == "notes-researcher",
                    "资料核对范围已达到上限",
                    422,
                )
                self.delegated += 1
                await self.progress("research", "交叉核对所选资料")
            parsed.append(dict(id=cid, name=name, args=args))
        return AIMessage(content=answer, tool_calls=parsed, additional_kwargs=extra)


class NotebookModel(BaseChatModel):
    """Keep the provider, keys and mutable per-request state out of model serialization."""

    _turn: Turn = PrivateAttr()
    _allowed: frozenset = PrivateAttr()
    _researcher: bool = PrivateAttr()

    def __init__(self, turn, allowed, *, researcher=False):
        super().__init__(cache=False, disable_streaming=True)
        self._turn = turn
        self._allowed = frozenset(allowed)
        self._researcher = researcher

    @property
    def _llm_type(self):
        return "boundless"

    def _get_ls_params(self, **kwargs):
        return {"ls_provider": "boundless", "ls_model_type": "chat"}

    def bind_tools(self, tools, **kwargs):
        # Explicit capabilities only. A new built-in tool cannot silently become available.
        schemas = [convert_to_openai_tool(t) for t in tools]
        allowed = [s for s in schemas if s["function"]["name"] in self._allowed]
        return self.bind(boundless_tools=allowed)

    def _generate(self, *args, **kwargs):
        raise RuntimeError("Only asynchronous notebook requests are supported")

    async def _agenerate(self, messages, *, boundless_tools, **kwargs):
        offered = {s["function"]["name"] for s in boundless_tools}
        need(offered and offered <= self._allowed, "未授权的代理工具", 403)
        result = await self._turn.invoke(messages, boundless_tools, self._researcher)
        # A fluent answer is not a write. Retry a missing proposal once, on the
        # same user turn, with tool_choice and the original request budget.
        if (
            not self._researcher
            and "propose" in offered
            and not result[1]
            and self._turn.missing_edit
            and self._turn.missing_edit()
        ):
            if not self._turn.corrected:
                self._turn.corrected = True
                await self._turn.progress("retry", "正在生成实际修改")
                result = await self._turn.invoke(messages, boundless_tools, False, force=True)
            need(result[1], "模型只生成了回复，没有提交修改。页面保持原样。", 502)
        message = await self._turn.decode(result, offered)
        return ChatResult(generations=[ChatGeneration(message=message)])
