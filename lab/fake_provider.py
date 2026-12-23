"""Deterministic upstream for local UI and integration tests only. No network access."""

import asyncio
import contextlib
import json

import httpcore


def wire(o):
    return json.dumps(o, ensure_ascii=False).encode()


def response(message, finish="stop"):
    return dict(
        id="chatcmpl-local",
        object="chat.completion",
        created=1234567,
        model="study",
        choices=[dict(index=0, finish_reason=finish, message=message)],
        usage={"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30},
    )


def page_operation(current):
    styles = dict(page_id=current["page_id"], full=True, font="serif")
    blocks = current.get("blocks", [])
    if current.get("scope") == "selected_blocks":
        return dict(
            operation="format_page",
            arguments_json=json.dumps(
                dict(
                    page_id=current["page_id"],
                    blocks=[
                        {"block_id": b["block_id"], "color": "blue", "background": True}
                        for b in blocks
                        if b["type"] not in ("database", "divider", "file", "video", "image")
                    ],
                )
            ),
        )
    if blocks and blocks[0]["type"] in ("text", "h1", "h2", "h3"):
        styles["blocks"] = [dict(block_id=blocks[0]["block_id"], type="h2", color="blue", background=True)]
    links = [b["block_id"] for b in blocks if b["type"] in ("page", "link")]
    if len(links) >= 4:
        styles["columns"] = [dict(left=links[:2], right=links[2:4])]
    return dict(operation="format_page", arguments_json=json.dumps(styles, ensure_ascii=False))


class Fake:
    def __init__(self, step_delay=0):
        self.calls = []
        self.write = True
        self.step_delay = step_delay
        self.agent_stream = "sse"
        self.responses_status = 200
        self.read_turn = 0

    def response_reply(self, request):
        if self.responses_status != 200:
            return httpcore.Response(self.responses_status, content=b'{"error":"private upstream details"}')
        step = any(m.get("type") == "function_call_output" for m in request["input"])
        current = None
        for msg in reversed(request["input"]):
            if msg.get("role") == "user" and request.get("tools"):
                with contextlib.suppress(ValueError, TypeError, AttributeError):
                    data = json.loads(msg["content"])
                    if any(word in data.get("task", "") for word in ("排版", "美化", "设计修改", "配色")):
                        current = data.get("current_page")
                break
        final = step or not any(t.get("name") == "propose" for t in request.get("tools", []))
        summary = "整理了一份测试笔记，可以查看操作详情。" if step else "当前为只读模式。"
        if not request.get("tools"):
            summary = "最高强度的测试回答。"
        elif step and current:
            summary = "已整理整页排版预览，保留原文和链接。"
        if (
            self.read_turn
            and not step
            and any(t.get("name") == "read_conversation" for t in request.get("tools", []))
        ):
            item = dict(
                type="function_call",
                id="fc_thread",
                call_id="thread_1",
                name="read_conversation",
                arguments=json.dumps({"turn": self.read_turn}),
                status="completed",
            )
        elif final:
            item = dict(
                id="msg_demo",
                type="message",
                role="assistant",
                status="completed",
                content=[dict(type="output_text", text=summary, annotations=[])],
            )
        else:
            args = dict(
                title="测试笔记",
                markdown="## 今日计划\n- [ ] 梳理重点\n- [ ] 整理资料\n## 随手记\n一次演示。",
            )
            call = dict(
                operation="create_page",
                arguments_json=json.dumps(args, ensure_ascii=False),
            )
            if current:
                call = page_operation(current)
            item = dict(
                type="function_call",
                id="fc_demo",
                call_id="call_demo",
                name="propose",
                arguments=json.dumps(call, ensure_ascii=False),
                status="completed",
            )
        body = dict(
            id="resp_demo_" + str(int(step)),
            object="response",
            created_at=1234567,
            model=request["model"],
            status="completed",
            output=[item],
            error=None,
            incomplete_details=None,
        )
        if self.agent_stream == "incomplete" and final:
            body.update(status="incomplete", incomplete_details={"reason": "max_output_tokens"})
        if not request.get("stream") or self.agent_stream == "plain":
            return httpcore.Response(200, content=wire(body))

        async def frames():
            def event(kind, **data):
                return (
                    b"event: " + kind.encode() + b"\r\ndata: " + wire(dict(type=kind, **data)) + b"\r\n\r\n"
                )

            yield event(
                "response.created",
                response={**body, "status": "in_progress", "output": []},
            )
            if final:
                for start in range(0, len(summary), 4):
                    if self.step_delay:
                        await asyncio.sleep(min(0.06, self.step_delay))
                    chunk = event("response.output_text.delta", delta=summary[start : start + 4])
                    yield chunk[:-6]
                    yield chunk[-6:]
                if self.agent_stream == "broken":
                    return
            else:
                yield event(
                    "response.function_call_arguments.delta",
                    delta=item["arguments"][:10],
                )
                if self.agent_stream == "partial-tool":
                    yield b"data: [DONE]\n\n"
                    return
                yield event(
                    "response.function_call_arguments.delta",
                    delta=item["arguments"][10:],
                )
            yield event("response.output_item.done", output_index=0, item=item)
            if self.agent_stream == "compact":
                body["output"] = []
            yield event("response.completed", response=body)

        return httpcore.Response(200, content=frames())

    @contextlib.asynccontextmanager
    async def __call__(self, method, url, headers, content):
        self.calls.append((method, url, headers, content))
        key = headers["Authorization"]
        if not key.startswith("Bearer demo-") or key == "Bearer demo-error":
            yield httpcore.Response(401)
            return
        if "/models" in url:
            group = key.split("demo-")[-1]
            items = {"research": ["atlas", "atlas-pro"], "empty": []}.get(
                group, ["quill", "quill-plus", "quill-plus", "quill-audio"]
            )
            if group == "pages":
                last = "after=" in url
                yield httpcore.Response(
                    200, content=wire(dict(data=[dict(id="tail" if last else "head")], has_more=not last))
                )
            else:
                yield httpcore.Response(200, content=wire(dict(data=[dict(id=i) for i in items])))
            return
        if "/audio/transcriptions" in url:
            yield httpcore.Response(200, content=wire(dict(text="周五之前整理新一期的选题，周末开会。")))
            return
        obj = json.loads(content)
        if url.endswith("/responses"):
            yield self.response_reply(obj)
            return
        msgs = obj["messages"]
        if obj.get("tools"):
            if self.step_delay:
                await asyncio.sleep(self.step_delay)
            steps = sum(x["role"] == "tool" for x in msgs)
            offered = {x["function"]["name"] for x in obj["tools"]}
            if any(m.get("role") == "system" and "You check evidence in selected notes." in str(m["content"]) for m in msgs):
                yield httpcore.Response(200, content=wire(response({"role":"assistant","content":"已核对页面标题和结构。"})))
                return
            source = json.loads(next(m["content"] for m in reversed(msgs) if m["role"] == "user"))
            prompt = source["task"]
            with contextlib.suppress(ValueError, AttributeError):
                prompt = json.loads(prompt).get("任务", prompt)
            pages = source["selected_sources"]["pages"]
            tables = source["selected_sources"]["databases"]
            insert_rows = 0
            if tables:
                if "新增两条" in prompt or "两条记录" in prompt:
                    insert_rows = 2
                elif "新增一条" in prompt or "一条记录" in prompt:
                    insert_rows = 1
            tool = ""
            args = {}
            dashboard = "数据库" in prompt and ("跟踪" in prompt or "看板" in prompt)
            if "task" in offered and not steps:
                tool = "task"
                args = dict(subagent_type="notes-researcher", description="核对这页的标题和结构。")
            elif "演示分步" in prompt and "write_todos" in offered and steps in (0, 2):
                tool = "write_todos"
                args = dict(todos=[
                    dict(content="梳理项目目标",status="completed"),
                    dict(content="生成工作计划预览",status="completed" if steps else "in_progress"),
                ])
            elif "演示分步" in prompt and steps == 1 and source.get("can_propose"):
                tool = "propose"
                args = dict(operation="create_page",arguments_json=json.dumps({"title":"设计周工作计划","markdown":"## 重点安排\n- [ ] 确定方向\n- [ ] 核对范围\n- [ ] 交付评审"}))
            elif source.get("current_page") and "列表数据库" in prompt:
                if self.write and source.get("can_propose") and steps < 3:
                    page_id = source["current_page"]["page_id"]
                    if not steps:
                        op, params = "rewrite_page", {"page_id": page_id, "markdown": "## 待处理"}
                    elif steps == 1:
                        op, params = "create_database", {
                            "page_id": page_id, "title": "Bug 清单", "title_column": "问题",
                            "columns": [{"name": "状态", "type": "status"}],
                        }
                    else:
                        reply = json.loads(msgs[-1]["content"])
                        op, params = "create_record", {"database_id": reply["database_id"], "title": "示例列表记录"}
                    tool, args = "propose", {"operation": op, "arguments_json": json.dumps(params)}
            elif source.get("current_page") and "第一行插入" in prompt:
                if not steps and self.write and source.get("can_propose"):
                    tool = "propose"
                    page = source["current_page"]
                    args = dict(operation="edit_blocks", arguments_json=json.dumps({
                        "page_id": page["page_id"], "block_ids":[page["blocks"][0]["block_id"]],
                        "action":"before", "markdown":"新增第一行",
                    }))
            elif source.get("current_page") and "改成一个bug清单列表" in prompt:
                if not steps and self.write and source.get("can_propose"):
                    tool = "propose"
                    args = dict(operation="rewrite_page", arguments_json=json.dumps({
                        "page_id": source["current_page"]["page_id"],
                        "markdown": "## Bug 清单\n- [ ] 示例缺陷 A\n- [ ] 示例缺陷 B",
                    }))
            elif source.get("current_page") and any(term in prompt for term in ["排版", "美化", "设计修改"]):
                if not steps and self.write and source.get("can_propose"):
                    tool, args = "propose", page_operation(source["current_page"])
            elif dashboard and self.write and source.get("can_propose"):
                if not steps:
                    op, params = (
                        "create_database",
                        {
                            "title": "问题跟踪",
                            "title_column": "问题描述",
                            "columns": [
                                {
                                    "name": "状态",
                                    "type": "select",
                                    "options": ["待处理", "进行中", "已完成"],
                                },
                                {"name": "优先级", "type": "select", "options": ["高", "中", "低"]},
                            ],
                        },
                    )
                    if pages and "当前" in prompt:
                        params["page_id"] = pages[0]["id"]
                elif steps < 5:
                    did = json.loads(next(m["content"] for m in msgs if m["role"] == "tool"))["database_id"]
                    if steps == 1:
                        op, params = (
                            "create_view",
                            {"database_id": did, "name": "按状态", "layout": "board", "group_by": "状态"},
                        )
                    else:
                        name, status, priority = [
                            ("导出时漏掉封面", "待处理", "高"),
                            ("校对移动端间距", "进行中", "中"),
                            ("补充快捷键说明", "已完成", "低"),
                        ][steps - 2]
                        op, params = (
                            "create_record",
                            {
                                "database_id": did,
                                "title": name,
                                "properties": {"状态": status, "优先级": priority},
                            },
                        )
                if steps < 5:
                    tool, args = (
                        "propose",
                        {"operation": op, "arguments_json": json.dumps(params, ensure_ascii=False)},
                    )
            elif "检索" in prompt or "查找" in prompt:
                if not steps:
                    tool, args = (
                        "search_notes",
                        {"query": prompt.replace("检索", "").replace("查找", "").strip()},
                    )
            elif insert_rows and not steps:
                tool = "query_database"
                args = {"database_id": tables[0]["id"]}
            elif 1 <= steps <= insert_rows and self.write and source.get("can_propose"):
                tool = "propose"
                titles = ["核对选题", "整理配图"]
                args = {
                    "operation": "create_record",
                    "arguments_json": json.dumps(
                        {"database_id": tables[0]["id"], "title": titles[steps - 1]}, ensure_ascii=False
                    ),
                }
            elif insert_rows:
                pass  # Finish after the exact number of requested rows, even in read-only mode.
            elif not steps and pages:
                tool = "read_page"
                args = {"page_id": pages[0]["id"]}
            elif steps < 1 + bool(pages) and self.write and source.get("can_propose"):
                tool = "propose"
                op = "create_page"
                params = {"title": "新一周工作安排", "markdown": "## 准备工作\n- [ ] 确定选题"}
                if "数据库" in prompt:
                    op = "create_database"
                    params = {
                        "title": "内容计划",
                        "columns": [
                            {"name": "类型", "type": "select", "options": ["文章", "视频"]},
                            {"name": "截止日期", "type": "date"},
                        ],
                    }
                    if pages and "当前" in prompt:
                        params["page_id"] = pages[0]["id"]
                elif "改名" in prompt and pages:
                    op = "update_page"
                    params = {"page_id": pages[0]["id"], "title": "更新后的计划"}
                elif "回收站" in prompt and pages:
                    op = "trash_page"
                    params = {"page_id": pages[0]["id"]}
                elif "追加" in prompt and pages:
                    op = "append_markdown"
                    params = {"page_id": pages[0]["id"], "markdown": "追加的内容"}
                args = {"operation": op, "arguments_json": json.dumps(params, ensure_ascii=False)}
            if tool:
                call = {
                    "id": "call_" + str(steps),
                    "type": "function",
                    "function": {"name": tool, "arguments": json.dumps(args)},
                }
                out = response({"role": "assistant", "tool_calls": [call], "content": None}, "tool_calls")
            else:
                summary = (
                    "已整理问题跟踪库，包含两种视图和三条示例记录。"
                    if dashboard and steps
                    else (
                        "已整理所选资料。请查看操作详情。"
                        if any(
                            call["function"]["name"] == "propose"
                            for m in msgs
                            for call in m.get("tool_calls") or []
                        )
                        else "已完成所选资料的阅读。"
                    )
                )
                out = response({"role": "assistant", "content": summary})
            if obj.get("stream") and self.agent_stream != "plain":

                async def tool_chunks():
                    def event(delta, finish=None):
                        return (
                            b"data: "
                            + wire(
                                {
                                    "id": out["id"],
                                    "object": "chat.completion.chunk",
                                    "created": out["created"],
                                    "model": out["model"],
                                    "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
                                }
                            )
                            + b"\r\n\r\n"
                        )

                    yield b": connected\r\n\r\n"
                    if tool:
                        raw = call["function"]["arguments"]
                        half = len(raw) // 2
                        yield event(
                            {
                                "role": "assistant",
                                "tool_calls": [
                                    {
                                        "index": 0,
                                        "id": call["id"],
                                        "type": "function",
                                        "function": {"name": tool, "arguments": raw[:half]},
                                    }
                                ],
                            }
                        )
                        yield event({"tool_calls": [{"index": 0, "function": {"arguments": raw[half:]}}]})
                        yield event({}, "tool_calls")
                    else:
                        yield event({"role": "assistant"})
                        for pos in range(0, len(summary), 4):
                            if self.step_delay:
                                await asyncio.sleep(min(0.06, self.step_delay))
                            yield event({"content": summary[pos : pos + 4]})
                        if self.agent_stream == "broken":
                            return
                        yield event({}, "stop")
                    yield b"data: [DONE]\n\n"

                yield httpcore.Response(200, content=tool_chunks())
            else:
                yield httpcore.Response(200, content=wire(out))
            return
        if not obj.get("stream"):
            yield httpcore.Response(200, content=wire(response({"role": "assistant", "content": "OK"})))
            return
        system = msgs[0]["content"]
        task = json.loads(msgs[-1]["content"]) if isinstance(msgs[-1]["content"], str) else {}
        selected = task.get("选中材料", "")
        if "公式" in system:
            value = "1 + 2"
        elif "单元格" in system:
            prompt = task.get("任务", "")
            if "仅从以下选项中选择：" in prompt:
                value = prompt.split("仅从以下选项中选择：")[-1].split("。")[0].split("、")[0]
            elif "类型 number" in prompt:
                value = "3"
            elif "类型 date" in prompt:
                value = "2027-01-15"
            elif "类型 check" in prompt:
                value = "true"
            else:
                value = "待整理 · " + selected[:20]
        elif "校对" in system or "纠正" in system:
            value = selected.replace("在在", "在").replace("非常非常", "非常")
        elif "翻译" in system:
            value = "A short walk by the river."
        elif "示例排版" in task.get("任务", ""):
            value = (
                "## 本周安排\n\n- [x] 确认选题\n- [ ] 检查初稿\n\n| 项目 | 进度 |\n| --- | --- |\n| 插图 | 已完成 |\n| 文字 | 待校对 |\n\n"
                + "\x60" * 3
                + "text\n周五下午一起复盘\n"
                + "\x60" * 3
            )
        elif "提取明确行动项" in system:
            value = "- [ ] 确认本周目标\n- [ ] 邀请协作者校阅草稿"
        elif "概括重点" in system and selected:
            value = "## 内容概要\n" + selected.strip().split("\n")[0][:96]
        elif "从转录稿提取讨论要点" in system:
            value = (
                "## 讨论要点\n"
                + selected.strip().split("\n")[0][:140]
                + "\n\n## 行动项\n- [ ] 确认下一次会议安排"
            )
        elif "改善行文" in system:
            value = (
                selected.replace("在在", "在")
                .replace("非常非常", "非常")
                .replace("我们将会", "我们会")
                .replace("进行整理", "整理")
            )
        elif "组织成易读" in system:
            value = "## 要点\n" + "\n".join(
                "- " + line.strip() for line in selected.replace("。", "\n").splitlines() if line.strip()
            )
        elif "精简语言" in system:
            value = selected.strip().split("。")[0][:68]
        elif "用简单语言解释" in system:
            value = "这段话的重点是「" + selected.strip()[:65] + "」。"
        elif task.get("已选来源", {}).get("片段"):
            hit = task["已选来源"]["片段"][0]
            value = hit["text"][:100] + " [" + str(hit["number"]) + "]"
        elif "总结" in task.get("任务", "") and task.get("已选来源"):
            material = next(iter(task["已选来源"].values()))
            value = (
                "## "
                + material.get("title", "所选页面")
                + "\n"
                + "\n".join("- " + b["text"][:66] for b in material.get("blocks", [])[:4])
            )
        else:
            value = "这是隔离测试模型的回答。\n\n" + (selected[:120] or "可以从整理写作目标开始。")

        async def chunks():
            for i in range(0, len(value), 5):
                await asyncio.sleep(0.005)
                yield b"data: " + wire({"choices": [{"delta": {"content": value[i : i + 5]}}]}) + b"\n\n"
            yield b"data: [DONE]\n\n"

        yield httpcore.Response(200, content=chunks())
