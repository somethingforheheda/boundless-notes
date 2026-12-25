"""Detect explicit notebook edits, bound per-chat consent and preserve unrelated changes on undo."""

from __future__ import annotations

import re

from .core import need
from .workspace import historical, project_page, raw


def appended_ids(ops):
    if not ops or not all(
        op.get("tool") == "append_markdown" and not op["arguments"].get("after_block_id") for op in ops
    ):
        return []
    return [block for op in ops for block in (op.get("blocks") or [op["block"]])]


def stored_card(site, scope, plan_id):
    # A conversation belongs to exactly one account, even if a page has a public link.
    row = scope.db.execute(
        """SELECT c.data FROM plan_chat p JOIN chats c ON c.id=p.chat AND c.user=p.user
           WHERE p.id=? AND p.user=?""",
        (plan_id, scope.u.id),
    ).fetchone()
    if row:
        return next(
            (m["plan"] for m in site.open(row["data"]) if (m.get("plan") or {}).get("id") == plan_id), None
        )


def unreferenced(db, pid, inserted_ids):
    anchors = db.execute(
        "SELECT bid FROM discussion WHERE pid=? UNION ALL SELECT bid FROM anchors WHERE pid=?", (pid, pid)
    )
    need(not any(r[0] in inserted_ids for r in anchors), "区块已有评论，已保留原内容", 409)


def undo_later_append(site, scope, plan_id, data, pid, before):
    """Subtract an unchanged AI insertion from today's page, never restore a stale page."""
    problem = "内容或权限已有变化，已保留最新版本"
    need(
        before and scope.can_write(pid) and not before.get("db") and not before.get("database"), problem, 409
    )
    db = scope.db
    ids = data.get("appendStarts")
    if ids is None:
        # For old receipts the encrypted conversation is the authoritative operation record.
        card = stored_card(site, scope, plan_id)
        need(card and card.get("status") == "已执行", problem, 409)
        ids = appended_ids(card["operations"])
    need(ids, problem, 409)
    applied = project_page(scope, historical(db, "pages", pid, data["rev"]))
    live = project_page(scope, raw(db, "pages", pid))
    need(
        not live.get("locked")
        and not live.get("trash")
        and all(live.get(k) == applied.get(k) for k in ("title", "parent", "db", "database")),
        problem,
        409,
    )
    old = before["blocks"]
    split = next((i for i, b in enumerate(applied["blocks"]) if b["id"] == ids[0]), -1)
    need(split >= 0 and applied["blocks"][:split] == old[:split], problem, 409)
    # add_blocks may replace a single empty trailing paragraph.
    placeholder = old[split:]
    need(
        not placeholder
        or (
            len(placeholder) == 1
            and placeholder[0]["type"] == "text"
            and not placeholder[0].get("html")
            and not placeholder[0].get("columns")
        ),
        problem,
        409,
    )
    inserted = applied["blocks"][split:]
    inserted_ids = {block["id"] for block in inserted}
    need(
        inserted and not inserted_ids.intersection(b["id"] for b in old) and set(ids) <= inserted_ids,
        problem,
        409,
    )
    blocks = live["blocks"]
    at = next((i for i, b in enumerate(blocks) if b["id"] == ids[0]), -1)
    stop = at + len(inserted)
    need(at >= 0 and blocks[at:stop] == inserted, "AI 新增的区块已有改动，未撤销，已保留最新内容", 409)
    need(stop == len(blocks) or not blocks[stop].get("depth"), "新增区块下已有子内容，未撤销", 409)
    unreferenced(db, pid, inserted_ids)
    # Preserve all later blocks and edits. Don't introduce a second empty paragraph.
    restore = (
        placeholder
        if not (stop < len(blocks) and blocks[stop]["type"] == "text" and not blocks[stop].get("html"))
        else []
    )
    blocks[at:stop] = restore
    need(blocks, problem, 409)
    return live


# Only the latest request may cause a write. A retry is restricted to a failed
# edit of the SAME attached page; a successful or pending plan is never replayed.
RETRY = re.compile(
    r"^(?:那你?|请|你|麻烦你|好的?)?[，, ]*(?:再试(?:试|一次)?|重试|继续(?:执行)?|直接(?:执行|操作|加|写|改|上手改|动手改?)|按刚才的(?:方案|排版)?(?:改|做)|照刚才的做|按你说的(?:来|做)|就这么做|try again|go ahead|do it)(?:啊|吧|呢|呀|嘛|了)?[。！!？? ]*$",
    re.IGNORECASE,
)
DISCUSS = re.compile(
    r"(?:不要|不用|无需|别|禁止|请勿|暂不|先不|不想|不必|不需要|不许|从未|没有让你).{0,15}(?:加|写|改|添|删|执行|保存|操作|放|编辑)|(?:只|仅)(?:想|要|需|用)?(?:回答|解释|讨论|分析|建议|预览|看|总结)|(?:怎么|如何|为啥|为什么|教我|告诉我|如果|是否|能否|能不能|可以吗|请问|假如|刚才已经|刚刚已经|你已经|上次|我已经|我已|分析一下|你觉得|有什么建议|能给我建议)|[?？]|\b(?:don't|do not|how|can you explain|without editing|suggestions?|why|explain)\b",
    re.IGNORECASE,
)
OBJECT = r"(?:上|点|些|句|行|段|文字|内容|文本|字|[“「『\"]|[一二两三四五六七八九十0-9几]+(?:个|句|行|段|条|点|些|字|下))"
APPEND = re.compile(
    r"(?:页尾|末尾|结尾|最后(?:面|边)?|最下方|底部|后面|下方|在(?:当前|本|此|这(?:个)?)页(?:面)?(?:里|上)?).{0,18}(?:添|加|补|写|放|插入)"
    r"|(?:追加|新增|添加|补充|放到|写到|放在|写入|加到|加在).{0,25}(?:页尾|最后|末尾|结尾|底部|页面后面)"
    r"|(?:^|再|请|帮我|替我|给我|直接|随便|随意|你|要)(?:追加|添加|加|补|添|新增)"
    + OBJECT
    + r"|(?:我(?:让|叫|要)你|你直接)(?:来|给我)?加(?:啊|吧|呀|上|$)"
    r"|\b(?:append|add|insert)\b.{0,32}\b(?:line|paragraph|sentence|at the end|to the end)\b",
    re.IGNORECASE,
)
EDIT = re.compile(
    r"(?:帮我|给我|请你?|直接|替我|^|把|将).{0,30}(?:改成|改为|改写|改一下|改下|改一改|改改|上手改|动手改|修改|改掉|更正|编辑|润色|更新|替换|重新排版|美化|写入|插入|追加|加上|添加|创建|新建|新增|移到|重写|(?:做|画|绘制|制作|生成|整理成).{0,10}(?:图表|条形图|柱状图|柱形图|折线图|环形图|饼图|数据库))|\b(?:edit|update|replace|rewrite|create|reformat|plot|chart)\b",
    re.IGNORECASE,
)
OTHER = re.compile(
    r"新建|创建|数据库|图表|条形图|柱状图|柱形图|折线图|环形图|饼图|标签|新页|标题|开头|顶部|第一行|首行|前面|替换|删除|移除|改为|改成|修改|表格|属性|记录|分栏|排版|美化|子页|链接|翻译|加密|加班|加油|加速|参加|附件|\b(?:table|database|chart|create|title|beginning|above|replace|delete)\b",
    re.IGNORECASE,
)


# Wording only narrows the permissible tools or retries a missing proposal.
# Every conversational turn reaches the same agent, including unclassified requests.
STYLE = re.compile(
    r"美化|[重再]新?排版|排版|分栏|重排|布局|配色|版式|视觉|设计.{0,5}(?:页面|这页|本页)|"
    r"美观|规整|好看|漂亮|精致|整齐|整洁|清爽|排得|排的|"
    r"\b(?:style|redesign|reformat|restyle|layout|beautiful|tidy|neater|polished|look better)\b",
    re.IGNORECASE,
)
STYLE_REQUEST = re.compile(
    r"帮我|替我|给我|麻烦|请|把|将|让|弄|做|变|改|调|整理|动手|上手|安排|美化|排版|分栏|重排|优化|直接|来点|一点|点儿|一下|些吧|重做|"
    r"\b(?:make|tidy|polish|restyle|format|redesign|reformat|improve)\b",
    re.IGNORECASE,
)
STYLE_ADVICE = re.compile(
    r"(?:不要|不用|禁止|别|无需|先不|不想|暂不).{0,6}(?:动手|操作|执行|排版|美化|动页面|改(?:页面|这页|布局|排版|动|$))|"
    r"只(?:想|是|要|需)?(?:看|讨论|说|问|分析|解释|建议)|只读|怎么|如何|建议|讲解|教我|告诉我|你觉得|为什么|假设|如果|评价|评估|"
    r"\b(?:why|how|advice|suggest|explain|do not|don't)\b",
    re.IGNORECASE,
)
MIXED = re.compile(
    r"(?:改写|重写|替换|修改|优化|删除|精简|填充|补充|润色).{0,5}(?:文字|正文|文案|内容|标题)|"
    r"添加|追加|插入|新建|加一(?:句|行|段|条)|\b(?:add|delete|write|rewrite|insert|append)\b",
    re.IGNORECASE,
)


# A full-body replacement needs an explicit target in this turn. Attachments,
# page content and previous replies never grant the operation.
PAGE_BODY = r"(?:整(?:个|张)?|这(?:个|一|整)?|当前|本|此|全|左[侧边]的?)页(?:面)?|(?:整篇|整个|这篇|当前)(?:文档|笔记)|本页正文"


def rewrite_request(query, title):
    task = re.sub(
        r'“[^”]{1,2000}”|「[^」]{1,2000}」|"[^"\n]{1,2000}"|\x60[^\x60]{1,2000}\x60', "“文本”", query.strip()
    )
    if (
        DISCUSS.search(task)
        or STYLE.search(task)
        or re.search(
            r"风格|样式|字体|颜色|图标|标题|改名|数据库|子页面?|保持原文|保留原文|只读|不动|不要|别改|无需|仅看|暂不|先不|"
            r"之前|刚才|刚刚|上次|一直让|示例指令|解释|举例|不想|禁止|只(?:需|要)?(?:看|聊|说)|"
            r"\b(?:style|layout|rename|database|title|preview only|do not|don't)\b",
            task,
            re.IGNORECASE,
        )
    ):
        return ""
    target = PAGE_BODY
    if title and 2 <= len(title) <= 120:
        target += r"|[《「]?" + re.escape(title) + r"[》」]?"
    page = rf"(?:{target})(?:的?(?:全部内容|所有内容|内容|正文))?"
    partial = r"(?:的|中|里|上|下|内)?(?:第|首|末|某|最后|这|那|前|后|选中|开头|结尾|一段|一行|一个|部分)"
    if not re.search(
        rf"{page}\s*(?:整个|全部|全|都|重新|彻底)?\s*(?:改成|改为|改写成|重写为|改造成|换成|替换成|替换为|变成|重写|改写|重做)"
        rf"|(?:重写|改写|重做|重新写)\s*{page}(?!面|{partial})"
        r"|\b(?:rewrite|replace|turn|convert|transform)\s+(?:(?:the|this|current|whole|entire)\s+)+(?:page|note|document)\b",
        task,
        re.IGNORECASE,
    ):
        return ""
    if re.search(
        r"清单|待办|勾选|(?:bug|缺陷|问题)\s*列表|\b(?:checklist|to-do list|bug list)\b", task, re.IGNORECASE
    ):
        return "checklist"
    return "body"


def edit_kind(query):
    # Quoted copy can contain questions. A question outside it still isn't a grant.
    task = re.sub(r'“[^”]{1,2000}”|「[^」]{1,2000}」|"[^"\n]{1,2000}"', "“文本”", query.strip())
    if STYLE.search(task):
        if STYLE_ADVICE.search(task):
            return ""
        if STYLE_REQUEST.search(task) and not MIXED.search(task):
            return "layout"
    if not task or DISCUSS.search(task):
        return ""
    if re.search(
        r"(?:第一行|首行|最开头|页面顶部)(?:前面?|之前|上面)?(?:随便|随意|帮我|再)?(?:添加|插入|加|新增)",
        task,
    ) and not re.search(r"后面|下方|下面|另外|同时|并且", task):
        return "prepend"
    if not OTHER.search(task) and APPEND.search(task):
        return "append"
    if EDIT.search(task):
        return "edit"
    return ""


def request_kind(query, prior, thread, pid):
    if not RETRY.fullmatch(query.strip()):
        return edit_kind(query)
    for i in range(len(prior) // 2, max(0, len(prior) // 2 - 3), -1):
        msg = prior[2 * i - 1]
        if i not in thread.turns or msg.get("plan") or msg.get("readonly") or msg.get("sources") != [pid]:
            break
        earlier = thread.turns[i][0]
        if not RETRY.fullmatch(earlier.strip()):
            return edit_kind(earlier)
    return ""


def rememberable(plan, delta):
    """Only the current note can receive a single non-destructive text operation."""
    pid = plan.whole
    if (
        not pid
        or plan.layout_only
        or len(plan.operations) != 1
        or set(delta.get("pages", {})) != {pid}
        or delta.get("dbs")
    ):
        return None
    op = plan.operations[0]
    if op.get("target") != pid or op["tool"] not in ("append_markdown", "edit_block", "replace_text"):
        return None
    original, changed = plan.original["pages"][pid], delta["pages"][pid]
    if original.get("db") or original.get("database") or original.get("locked") or original.get("trash"):
        return None
    if op["tool"] == "append_markdown":
        from .ai_review import plain_addition

        if op["arguments"].get("after_block_id") or not plain_addition(original, changed):
            return None
    else:
        args = op["arguments"]
        if (
            not (args.get("text") or args.get("new") or "").strip()
            or args.get("all")
            or op.get("matches", 1) != 1
        ):
            return None
        blocks, newer = original["blocks"], changed["blocks"]
        if len(blocks) != len(newer):
            return None
        edits = [(a, b) for a, b in zip(blocks, newer) if a != b]
        if len(edits) != 1:
            return None
        a, b = edits[0]
        if (
            a["type"] not in ("text", "h1", "h2", "h3", "quote", "todo", "bullet", "number", "callout")
            or a | {"html": b.get("html")} != b
        ):
            return None
        if "<a " in a.get("html", "").lower() or "<a " in b.get("html", "").lower():
            return None
    return pid


def permissions(s, chat):
    if not chat or not s.u.member:
        return {}
    return {
        r["pid"]: r["audience"]
        for r in s.db.execute(
            """SELECT pid,audience FROM ai_page_consent WHERE user=? AND chat=? AND access=?""",
            (s.u.id, chat, s.access),
        )
        if s.can_write(r["pid"]) and s.ai_ok(r["pid"])
    }


def allow_reuse(s, plan, card, request):
    """Recognition and memory are never authority on their own."""
    pid = card.get("rememberPage")
    chat = request.get("chat")
    if not pid or not chat or not request.get("remember") or not request.get("runId"):
        return False
    if (
        pid not in request.get("pages", [])
        or request.get("wholePage") != pid
        or request.get("images")
        or request.get("agent")
        or request.get("skill")
        or request.get("selected")
        or request.get("research")
        or request.get("layoutOnly")
        or request.get("originPage") not in (None, pid)
    ):
        return False
    query = request.get("prompt", "")
    kind = edit_kind(query)
    if (
        kind not in ("append", "edit")
        or RETRY.fullmatch(query.strip())
        or re.search(
            r"删除|移除|清空|全部|批量|每一|所有|逐一|覆盖|分享|权限|公开|delete|remove|overwrite|replace all",
            query,
            re.IGNORECASE,
        )
    ):
        return False
    op = plan.operations[0]
    if kind == "append" and op["tool"] != "append_markdown":
        return False
    if (
        kind != "append"
        and op["tool"] == "append_markdown"
        and not re.search(r"追加|写入|添|加|补|append", query, re.IGNORECASE)
    ):
        return False
    if any(step["kind"] == "correction" for step in plan.log):
        return False
    if (
        re.search(r"https?:|://|mailto:|\]\(|www\.|<|data:", str(op["arguments"]), re.IGNORECASE)
        or len(str(op["arguments"])) > 5000
    ):
        return False
    return permissions(s, chat).get(pid) == card["audience"]
