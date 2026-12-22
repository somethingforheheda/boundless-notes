"""Keep a text discussion attached to a block and to the selected occurrence.

Offsets count Unicode code points. The browser converts to UTF-16 only when
building DOM Ranges. Never guess another occurrence after an overlapping edit.
"""

from difflib import SequenceMatcher

from notebook_api import text_of

from .core import need
from .inline_refs import MARK


def locate(body, quote, start=None):
    if not quote:
        return None
    if type(start) == int and 0 <= start <= len(body) and body.startswith(quote, start):
        return start
    first = body.find(quote)
    if first >= 0 and body.find(quote, first + 1) < 0:
        return first
    return None


def shift(old, new, start, quote):
    """Rebase through a disjoint change. A changed selection becomes detached."""
    if start is None or not old.startswith(quote, start):
        return None
    end = start + len(quote)
    if old == new:
        return start
    if old.startswith(new) and len(new) >= end:
        return start
    if new.startswith(old):
        return start
    if old.endswith(new) or new.endswith(old):
        moved = start + len(new) - len(old)
        if moved >= 0 and new.startswith(quote, moved):
            return moved
        return None
    if new[:end] == old[:end]:
        return start
    moved = start + len(new) - len(old)
    if moved >= 0 and new[moved:] == old[start:]:
        return moved
    if max(len(old), len(new)) > 200000:
        return None
    for a, b, size in SequenceMatcher(None, old, new, autojunk=len(old) > 1600).get_matching_blocks():
        if a <= start and end <= a + size:
            return b + (start - a)
    return None


def create_anchor(db, cid, pid, bid, quote, start, projected):
    from .workspace import raw

    visible = text_of(projected.get("html", ""))
    start = locate(visible, quote, start)
    need(start is not None, "无法定位这段文字，请重新选中原文", 409)
    source = next(b for b in raw(db, "pages", pid)["blocks"] if b["id"] == bid)
    index = shift(visible, text_of(source.get("html", "")), start, quote)
    need(index is not None, "受保护的内容无法添加引用，请调整选区", 409)
    db.execute("INSERT INTO anchors VALUES(?,?,?,?)", (cid, pid, bid, index))


def update_anchors(db, pid, old, new):
    entries = db.execute(
        """SELECT a.cid,a.bid,a.pos,d.quote FROM anchors a JOIN discussion d ON d.id=a.cid
                          WHERE a.pid=? AND a.pos IS NOT NULL""",
        (pid,),
    ).fetchall()
    if not entries:
        return
    first = {b["id"]: b for b in old["blocks"]}
    last = {b["id"]: b for b in new["blocks"]}
    for cid, bid, start, quote in entries:
        prev = first.get(bid, {}).get("html", "")
        after = last.get(bid, {}).get("html", "")
        if prev == after:
            continue
        nxt = shift(text_of(prev), text_of(after), start, quote)
        if start != nxt:
            db.execute("UPDATE anchors SET pos=? WHERE cid=?", (nxt, cid))


def position(visible, row, original=None):
    quote = row["quote"]
    if not quote:
        return None
    if row["anchored"] and row["pos"] is None:
        return None
    shown = visible.get("html", "")
    if MARK in shown:
        text = text_of(shown)
        if original:
            return shift(text_of(original.get("html", "")), text, row["pos"], quote)
        return locate(text, quote)
    if row["anchored"]:
        return row["pos"]
    return locate(text_of(shown), quote)
