"""A single-page, permission-filtered projection and scoped mutations for AI previews."""

from __future__ import annotations

import notebook_api as api

from .core import need, uid

COLORS = ("default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red")
CONVERT = ("text", "h1", "h2", "h3", "bullet", "number", "quote", "callout")
FONTS = ("default", "serif", "mono")
B = {"type": "boolean"}
IDS = dict(type="array", items=api.IDENT, minItems=1, maxItems=500)


def obj(fields, required=()):
    return dict(type="object", properties=fields, required=list(required), additionalProperties=False)


STYLE = obj(
    {
        "block_id": api.IDENT,
        "type": {"type": "string", "enum": CONVERT},
        "color": {"type": "string", "enum": COLORS},
        "background": B,
        "emoji": {"type": "string", "minLength": 1, "maxLength": 12},
    },
    ["block_id"],
)
FORMAT = obj(
    {
        "page_id": api.IDENT,
        "full": B,
        "small": B,
        "font": {"type": "string", "enum": FONTS},
        "blocks": dict(type="array", items=STYLE, maxItems=500, minItems=1),
        "columns": dict(
            type="array", items=obj({"left": IDS, "right": IDS}, ["left", "right"]), maxItems=100
        ),
    },
    ["page_id"],
)


def link_labels(s, p):
    """Only resolve visible labels. Never put a linked document in the tool scope."""
    labels, titles = {}, {}
    for block in p["blocks"]:
        kind = block["type"]
        if kind not in ("page", "link", "database"):
            continue
        database = kind == "database"
        key = block["db" if database else "page"]
        target = s.dbs.get(key) if database else None
        pid = target["page"] if target else key
        index = (database, key)
        if index not in titles:
            allowed = (not database or bool(target and s.db_role(key))) and s.ai_ok(pid)
            if allowed:
                sql = (
                    "SELECT json_extract(data, '$.title') FROM dbs WHERE id=?"
                    if database
                    else "SELECT json_extract(data, '$.title') FROM pages WHERE id=?"
                )
                # Page/link titles displayed on this page are labels, not authority
                # to read the referenced page, its attachments, or the table rows.
                value = s.db.execute(sql, (key,)).fetchone()
                titles[index] = (value[0] or "无标题") if value else None
            else:
                titles[index] = None
        item = {"label": titles[index] or "受限内容"}
        if database and titles[index]:
            item["views"] = [{"name": v["name"], "layout": v["layout"]} for v in block["views"]]
        labels[block["id"]] = item
    return labels


def page_content(doc, pid, labels):
    page = doc["pages"][pid]
    blocks = []
    groups = {}
    for b in page["blocks"]:
        kind = b["type"]
        node = {"block_id": b["id"], "type": kind}
        if kind in ("page", "link", "database"):
            node.update(labels.get(b["id"], {"label": "页面链接" if kind != "database" else "数据库"}))
        elif b.get("media") or kind in ("image", "video", "audio", "file", "pdf", "embed", "bookmark"):
            # No binary content, internal download handles or presigned media URLs.
            node["text"] = b.get("caption") or b.get("name") or (b.get("media") or {}).get("name", "")
        else:
            node["text"] = api.block_md(doc, b)
        if b.get("columns") and isinstance(b["columns"], str):
            node["column_group"] = groups.setdefault(b["columns"], len(groups) + 1)
            node["side"] = "right" if b.get("side") == 1 else "left"
        if b.get("depth"):
            node["depth"] = b["depth"]
        if b.get("color") in COLORS:
            node.update(color=b["color"], background=bool(b.get("bg")))
        blocks.append(node)
    result = dict(
        page_id=pid,
        title=page["title"],
        icon=page.get("icon", "")[:24],
        blocks=blocks,
        full=bool(page.get("full")),
        small=bool(page.get("small")),
        font=page.get("font", "default"),
        has_cover=bool(page.get("cover")),
        locked=bool(page.get("locked")),
    )
    if page.get("db") in doc["dbs"]:
        result["properties"] = api.record_props(doc["dbs"][page["db"]], page)
    return result


BLOCK_EDITS = ("before", "after", "replace", "delete", "move_before", "move_after")
SPLICE = obj(
    {
        **api.PAGE,
        "action": {**api.S, "enum": BLOCK_EDITS},
        "block_ids": IDS,
        "anchor_id": api.IDENT,
        "markdown": {**api.S, "maxLength": 120000},
    },
    ["page_id", "action", "block_ids"],
)
BLOCK_ATTRS = {
    "caption": {"image", "video", "audio", "file", "pdf", "embed", "bookmark"},
    "alt": {"image"},
    "language": {"code"},
    "closed": {"toggle"},
    "emoji": {"callout"},
}


def update_block(doc, args, selected):
    fields = {
        key: B if key == "closed" else {**api.S, "maxLength": 4000 if key in ("caption", "alt") else 40}
        for key in BLOCK_ATTRS
    }
    api.check_schema(args, obj({**api.BLOCK, **fields}, ["page_id", "block_id"]))
    page = api.get_page(doc, args["page_id"], write=True)
    bid = args["block_id"]
    need(not selected or bid in selected, "只能编辑所选区块")
    _, block = api.find_block(page, bid)
    keys = args.keys() & BLOCK_ATTRS.keys()
    need(keys and all(block["type"] in BLOCK_ATTRS[k] for k in keys), "该区块不支持这些属性", 422)
    block.update({k: args[k] for k in keys})
    page["updated"] = api.timestamp()
    return {"block_id": bid}


def edit_blocks(doc, args, selected):
    """Splice a bounded run in place. Never take a model-supplied block object or source URL."""
    api.check_schema(args, SPLICE)
    page = api.get_page(doc, args["page_id"], write=True)
    need(not page.get("database"), "数据库页面请使用记录和视图工具")
    items = page["blocks"]
    positions = {b["id"]: i for i, b in enumerate(items)}
    ids, action = args["block_ids"], args["action"]
    moving = action.startswith("move_")
    writing = action in ("before", "after", "replace")
    need(("markdown" in args) == writing and ("anchor_id" in args) == moving, "请核对区块操作参数", 422)
    anchor = args.get("anchor_id")
    targets = set(ids) | ({anchor} if moving else set())
    need(targets <= positions.keys() and (not selected or targets <= selected), "操作超出区块范围")
    start = positions[ids[0]]
    end = start + len(ids)
    old = items[start:end]
    need([b["id"] for b in old] == ids, "请按顺序选择连续区块", 422)
    first = old[0]
    depth = first.get("depth", 0)
    if action != "before":
        need(end == len(items) or items[end].get("depth", 0) <= depth, "请保留完整的缩进组", 422)
    if action in ("delete", "replace") or moving:
        need(all(b.get("depth", 0) >= depth for b in old), "不能跨越缩进组", 422)
    if action in ("delete", "replace"):
        need(
            not any(b["type"] == "page" or (b["type"] == "database" and not b.get("linked")) for b in old),
            "请单独处理子页面或源数据库",
            422,
        )
    if moving:
        need(anchor not in ids, "移动目标不能在选区内", 422)
        dest = positions[anchor]
        if selected:
            need(
                all(b["id"] in selected for b in items[min(start, dest) : max(end, dest + 1)]),
                "不能跨越未选中的区块",
            )
        dest += int(action == "move_after")
        candidate = items.copy()
        del candidate[start:end]
        if dest >= end:
            dest -= len(old)
        candidate[dest:dest] = old
        api.reorder_blocks(page, [b["id"] for b in candidate])
        replacement = old
    else:
        replacement = []
        if writing:
            need(args["markdown"].strip(), "需要非空 Markdown", 422)
            replacement = api.markdown_blocks(args["markdown"].strip())
            for b in replacement:
                b["depth"] = b.get("depth", 0) + depth
                need(b["depth"] <= 8, "嵌套过深", 422)
                for field in ("columns", "side", "columnRatio"):
                    if field in first:
                        b[field] = first[field]
        if action == "before":
            end = start
        elif action == "after":
            start = end
        elif action == "replace":
            replacement[0]["id"] = first["id"]
        items[start:end] = replacement
        if not items:
            items.append(api.make_block())
    page["updated"] = api.timestamp()
    return {"block_ids": [b["id"] for b in replacement]}


def rewrite_page(doc, args, kind, original, archive=None):
    """Install new editable blocks, keeping every original id and reference on the same page."""
    api.check_schema(
        args, obj({**api.PAGE, "markdown": {**api.S, "maxLength": 120000}}, ["page_id", "markdown"])
    )
    page = api.get_page(doc, args["page_id"], write=True)
    need(
        not page.get("database") and (kind == "database" or args["markdown"].strip()),
        "需要普通页面和非空正文",
        422,
    )
    body = api.markdown_blocks(args["markdown"].strip())
    if kind == "checklist":
        need(
            any(b["type"] == "todo" and api.text_of(b["html"]).strip() for b in body),
            "需要可勾选的清单项",
            422,
        )
    # Keep newly created inline sources and children visible, regardless of tool order.
    old_ids = {b["id"] for b in original}
    body.extend(b for b in page["blocks"] if b["type"] in ("page", "database") and b["id"] not in old_ids)
    # Keep the previous version outside the working body until the whole plan
    # is ready. Later appends and replacements must never modify the archive.
    if archive is None:
        need(all((b.get("depth") or 0) < 32 for b in original), "原文已达到最大嵌套层数，无法安全折叠", 422)
        archive = [api.make_block("toggle", "改写前的内容", closed=True)]
        archive.extend({**b, "depth": b.get("depth", 0) + 1} for b in original)
    page["blocks"] = body
    page["updated"] = api.timestamp()
    return {"page_id": page["id"], "added": len(body), "preserved": len(archive) - 1}, archive


def format_page(doc, args):
    """No text, html, URLs, references or CSS declarations can be supplied."""
    api.check_schema(args, FORMAT)
    p = api.get_page(doc, args["page_id"], write=True)
    need(len(args) > 1, "未指定版式", 422)
    for name in ("full", "small", "font"):
        if name in args:
            p[name] = args[name]
    blocks = {b["id"]: b for b in p["blocks"]}
    seen = set()
    for style in args.get("blocks", []):
        bid = style["block_id"]
        need(bid in blocks and bid not in seen and len(style) > 1, "请核对区块", 422)
        seen.add(bid)
        b = blocks[bid]
        need(b["type"] in api.TEXT_BLOCKS or b["type"] in ("page", "link"), "区块不支持这些样式", 422)
        if "type" in style and style["type"] != b["type"]:
            need(
                b["type"] in CONVERT and not b.get("aiSpec") and not b.get("mediaCaption"),
                "保留特殊区块类型",
                422,
            )
            b["type"] = style["type"]
        if "color" in style:
            if style["color"] == "default":
                b.pop("color", None)
                b.pop("bg", None)
            else:
                b["color"] = style["color"]
                b["bg"] = style.get("background", False)
        if "background" in style and (style.get("color") != "default" or style["background"]):
            need(b.get("color") and b.get("color") != "default", "请指定颜色", 422)
            b["bg"] = style["background"]
        if "emoji" in style:
            need(b["type"] == "callout", "仅标注支持图标", 422)
            b["emoji"] = style["emoji"]
    if "columns" in args:
        # Replace only the column membership. Database views, record identity,
        # nested outlines and inline styles must survive a page design request.
        ids = list(blocks)
        positions = {key: i for i, key in enumerate(ids)}
        assigned = set()
        for b in p["blocks"]:
            b.pop("columns", None)
            b.pop("side", None)
        for group in args["columns"]:
            chosen = group["left"] + group["right"]
            first = positions.get(chosen[0], -1)
            end = first + len(chosen)
            need(
                first >= 0 and ids[first:end] == chosen and not assigned.intersection(chosen),
                "分栏应连续且不能重复",
                422,
            )
            need(end == len(ids) or not blocks[ids[end]].get("depth"), "不能拆开缩进组", 422)
            gid = uid()
            for i, bid in enumerate(chosen):
                b = blocks[bid]
                need(not b.get("depth") and b["type"] != "database", "数据库和嵌套区块保留原布局", 422)
                b["columns"] = gid
                b["side"] = int(i >= len(group["left"]))
                assigned.add(bid)
    p["updated"] = api.timestamp()
    return {"id": p["id"]}


def selected_doc(doc, pid, ids, *, allow_removed=False):
    """The tools and plain chat see the exact same bounded projection."""
    if not ids:
        return doc
    page = doc["pages"][pid]
    narrowed = [b for b in page["blocks"] if b["id"] in ids]
    need(allow_removed or len(narrowed) == len(ids), "选择已改变，请重新框选区块", 409)
    selected = {**page, "blocks": narrowed, "props": {}}
    return {**doc, "pages": {**doc["pages"], pid: selected}}


def change_selection(doc, pid, ids, operation, args):
    # A partial request is never allowed to change the page, database,
    # unselected siblings or a reference page. Even all=true replaces only
    # inside the projected subset. Keep every other slot and block unchanged.
    need(
        args.get("page_id") == pid
        and operation in ("edit_block", "replace_text", "format_page", "reorder_blocks", "update_table"),
        "只能修改选中的区块",
    )
    original = doc["pages"][pid]
    positions = [i for i, b in enumerate(original["blocks"]) if b["id"] in ids]
    view = selected_doc(doc, pid, ids, allow_removed=True)
    ids = {b["id"] for b in view["pages"][pid]["blocks"]}
    need(ids, "选区已为空")
    if operation == "format_page":
        need(set(args) <= {"page_id", "blocks", "columns"}, "不能调整整页样式")
    if operation == "reorder_blocks" or "columns" in args:
        need(positions[-1] - positions[0] + 1 == len(ids), "请先连续选择区块")
        end = positions[-1] + 1
        items = original["blocks"]
        need(
            not items[positions[0]].get("depth") and (end == len(items) or not items[end].get("depth")),
            "不能拆开缩进组",
        )
        groups = {b["columns"] for b in items if b["id"] in ids and b.get("columns")}
        need(not any(b["id"] not in ids and b.get("columns") in groups for b in items), "不能拆开分栏")
    result = (
        format_page(view, args) if operation == "format_page" else api.write_note(view, operation, args, None)
    )
    modified = view["pages"][pid]
    need(len(modified["blocks"]) == len(ids) and {b["id"] for b in modified["blocks"]} == ids)
    for i, b in zip(positions, modified["blocks"]):
        original["blocks"][i] = b
    original["updated"] = modified["updated"]
    return result
