"""Describe tool output for a local preview and enforce the per-request approval boundary."""

from __future__ import annotations

import re

from .core import FULL, dump, need, now

NAMES = {
    "create_page": "新建页面",
    "update_page": "更新页面",
    "append_markdown": "追加段落",
    "edit_blocks": "调整页面区块",
    "update_block": "修改区块属性",
    "edit_block": "编辑段落",
    "rewrite_page": "重写整页正文",
    "format_page": "调整页面排版",
    "reorder_blocks": "调整区块顺序",
    "update_table": "编辑简单表格",
    "replace_text": "替换文字",
    "create_database": "新建数据库",
    "create_record": "新增记录",
    "update_record": "更新记录",
    "create_view": "新建视图",
    "update_view": "调整视图",
    "trash_page": "移入回收站",
    "add_property": "新增属性",
}


BUSY = "其他人正在此页协作，AI 暂时只读。等对方离开后再试。"


def busy_page(site, scope, pages):
    targets = {key for key in pages if key and key in scope.pages}
    # Editing a row may also affect the table visible on the parent page.
    targets.update(
        scope.dbs[did]["page"] for did in [scope.pages[key]["dbid"] for key in targets] if did in scope.dbs
    )
    live = getattr(site, "live", None)
    return bool(
        targets
        and live
        and any(p["page"] in targets and p["u"].id != scope.u.id for p in list(live.peers.values()))
    )


def guard_write(site, scope, delta, whole=None):
    targets = set(delta.get("pages", {}))
    if whole:
        targets.add(whole)
    targets.update(scope.dbs[k]["page"] for k in delta.get("dbs", {}) if k in scope.dbs)
    need(not busy_page(site, scope, targets), BUSY, 409)


def mode_for(request, user, prefs, scope):
    # A saved read-only policy is a hard ceiling. Review is never a stored default.
    requested = request.get("approval", "ask")
    need(requested in ("ask", "readonly", "review", "page"), "请选择有效的审批模式", 422)
    if user.public or prefs.get("approval") == "readonly" or request.get("readonly"):
        return "readonly"
    pid = request.get("wholePage")
    if pid and not scope.can_write(pid):
        return "readonly"
    if not user.member:
        return "ask" if user.kind == "guest" and pid and requested != "readonly" else "readonly"
    return requested


def operation_info(operation, args, result, doc):
    """Expose only the affected object IDs. Never include unrelated page bodies in a plan."""
    page = args.get("page_id")
    if operation in ("create_page", "create_record"):
        page = result["id"]
    elif operation == "create_database":
        page = result["page_id"]
    db = args.get("database_id") or result.get("database_id")
    if operation == "update_record":
        db = doc["pages"][page]["db"]
    if not page and db:
        page = doc["dbs"][db]["page"]
    values = {
        "tool": operation,
        "arguments": args,
        "record": page if operation == "create_record" else None,
        "target": page,
        "database": db,
    }
    if operation in ("create_page", "append_markdown"):
        values["block"] = (result.get("block_ids") or [doc["pages"][page]["blocks"][0]["id"]])[0]
    if operation == "rewrite_page":
        values.update(added=result["added"], replaced=result["replaced"])
    if operation == "edit_blocks" and args.get("action")=="delete":
        values["arguments"]={**args,"block_ids":result["affected"]}
    if operation == "append_markdown":
        values["blocks"] = result["block_ids"]
    if operation == "create_database":
        values["block"] = result["block_id"]
        if "replaced" in result:
            values["replaced"] = result["replaced"]
        # Use server-normalized ids and option order in previews, including default status choices.
        values["columns"] = preview_columns(doc["dbs"][db]["columns"])
    if operation == "add_property":
        values["column"] = preview_columns([result["column"]])[0]
    if operation in ("create_database", "create_view", "update_view"):
        view = result["view"]
        values["view"] = {
            key: view[key]
            for key in (
                "id",
                "name",
                "layout",
                "group",
                "hidden",
                "filters",
                "sorts",
                "subitems",
                "logic",
                "date",
                "chart",
                "chartValue",
            )
            if key in view
        }
    if operation in ("create_record", "update_record") and db:
        fields = args.get("properties", {})
        values["fields"] = {
            col["id"]: doc["pages"][page].get("props", {}).get(col["id"])
            for col in doc["dbs"][db]["columns"]
            if col["name"] in fields
            or col["id"] in fields
            or (operation == "create_record" and col["type"] == "status")
        }
    if operation == "replace_text":
        values["matches"] = result["replacements"]
        values["blocks"] = result["block_ids"]
    return values


def preview_columns(columns):
    return [{k: c[k] for k in ("id", "name", "type", "options") if k in c} for c in columns]


def personal_only(s, sources):
    # Traverse each ancestor at most once, even for a table with hundreds of records.
    # Never assume a private leaf is safe if an ancestor has other readers.
    visited = set()
    for pid in sources:
        while pid and pid not in visited:
            row = s.pages.get(pid)
            if not row or row["owner"] != s.u.id or row["space"] or row["trash"] or row["dbid"] in s.rules:
                return False
            visited.add(pid)
            pid = row["parent"]
    if not visited:
        return True
    stamp = now()
    shared = s.db.execute(
        "SELECT pid FROM acl UNION ALL SELECT pid FROM links WHERE expires>? "
        "UNION ALL SELECT pid FROM invites WHERE expires>?",
        (stamp, stamp),
    )
    return not any(pid in visited for (pid,) in shared)


def plain_addition(before, after):
    # The editor treats a final unstyled blank paragraph as an empty insertion point.
    old = before["blocks"][:] if before else []
    if (
        old
        and old[-1].get("type") == "text"
        and not old[-1].get("html")
        and not old[-1].get("depth")
        and set(old[-1]) <= {"id", "type", "html", "depth"}
    ):
        old.pop()
    blocks = after["blocks"]
    if blocks[: len(old)] != old:
        return False
    added = blocks[len(old) :]
    return 0 < len(added) <= 32 and all(
        block["type"] in {"text", "h1", "h2", "h3", "bullet", "number", "todo", "quote", "divider"}
        and "<a " not in block.get("html", "").lower()
        for block in added
    )


def review_reason(s, plan, card, request):
    """An empty reason is an allow decision for a single, append-only private operation."""
    if any(step.get("kind") == "correction" for step in plan.log):
        return "代理修正过操作，需要核对最终内容"
    if card["audience"] != "private":
        return "涉及共享或公开内容"
    if len(plan.operations) != 1:
        return "包含多项修改"
    op = plan.operations[0]
    kind, args = op["tool"], op["arguments"]
    if kind not in ("create_page", "append_markdown", "create_record"):
        return "涉及原文修改、删除或结构调整"
    if request.get("selected") or request.get("continue") or request.get("images"):
        return "使用了补充材料或历史对话"
    if request.get("skill") or request.get("agent"):
        return "使用了自定义代理或技能"
    # A model proposal is not evidence that the human asked to write. Ambiguous intent
    # only changes the confirmation step, never the ability to review or apply a plan.
    prompt = request.get("prompt", "").strip().lower()
    if re.search(
        r"别(?:帮我)?(?:创建|新建|写|加|记)|不要|不需要|不用|仅(?:回答|总结|预览)|只(?:查|读|问|看|回答|总结|预览)|不要执行|不执行|先别|[?？]|\b(?:no|not|never|without|don't|preview only)\b",
        prompt,
    ):
        return "指令需要再次确认是否写入"
    if not re.search(
        r"新增|新建|创建|建一|添加|加一|增加|追加|补充|记下|记一|记录(?:到|这|一下|下|为|一条)|存入|存到|写入|写到|放到|放入|保存|生成一页|建个|\b(?:create|append|insert|add|record|save|log|note down)\b",
        prompt,
    ):
        return "指令没有明确要求新增内容"
    if len(dump(args)) > 5000 or args.get("after_block_id") or args.get("parent_record_id"):
        return "新增内容较长或指定了插入位置"
    sources = plan.versions["pages"]
    if any(not s.ai_ok(pid) or s.role(pid) != FULL for pid in sources):
        return "来源权限需要核对"
    # A whole database can contain rows with grants separate from its parent.
    if not personal_only(s, [*sources, request.get("originPage")]):
        return "来源包含共享或非个人页面"
    if kind == "create_record":
        did = args["database_id"]
        table = plan.original["dbs"].get(did)
        if (
            not table
            or did in s.rules
            or any(
                c["type"] not in {"title", "text", "number", "check", "date", "select", "multi", "status"}
                for c in table["columns"]
            )
        ):
            return "数据库包含关联、特殊属性或访问规则"
        original_rows = table["order"]
        after = plan.doc["dbs"][did]
        if after["order"] != [*original_rows, op["record"]] or after["columns"] != table["columns"]:
            return "新增记录时会更改表结构"
    target = op["target"]
    if kind == "append_markdown" and plan.whole and target != plan.whole:
        return "写入目标是其他页面，请核对"
    if kind == "append_markdown" or args.get("parent_id"):
        pid = args.get("parent_id") or target
        before = plan.original["pages"][pid]
        if before.get("db") or before.get("database"):
            return "涉及数据库记录正文"
        if kind == "create_page":
            # Creating a subpage also inserts a link into its parent. It may only append.
            original = before["blocks"]
            linked = plan.doc["pages"][pid]["blocks"]
            if linked[:-1] != original or linked[-1].get("page") != target:
                return "创建子页面会改变原有区块"
    if not plain_addition(plan.original["pages"].get(target), plan.doc["pages"][target]):
        return "包含特殊区块或影响原有内容"
    # Never auto-insert link/media markup or special blocks.
    if any(
        part in dump(args).lower()
        for part in ("http:", "https:", "://", "www.", "mailto:", "](", "<", "data:")
    ):
        return "新增内容包含链接或嵌入内容"
    return ""
