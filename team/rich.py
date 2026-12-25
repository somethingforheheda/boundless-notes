"""Use Yrs shared text for concurrent changes to a field, including inline marks.

The server derives changes from a persisted base version. Clients never upload
untrusted binary updates and remote clients cannot access tombstoned text.
"""

import re
from difflib import SequenceMatcher
from html import escape
from html.parser import HTMLParser

from pycrdt import Doc, Text

from .core import Problem, need


class Runs(HTMLParser):
    tags = {
        "b",
        "i",
        "strong",
        "em",
        "s",
        "del",
        "strike",
        "u",
        "code",
        "mark",
        "a",
        "span",
        "sub",
        "sup",
        "kbd",
    }

    def __init__(self, source):
        super().__init__()
        self.content = []
        self.attrs = []
        self.stacks = {}
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "br":
            self.handle_data("\n")
        if tag not in self.tags:
            return
        data = ""
        for k, v in attrs:
            if not v:
                continue
            if (
                k
                in ("data-ref", "data-person", "data-bl-private", "data-bl-equation", "data-mark", "class")
                and re.fullmatch("[a-zA-Z0-9_ -]+", v)
                or (tag == "a" and k == "href" and re.match(r"^(?:https?://|#/)", v))
                or (k == "style" and re.fullmatch(r"[-a-zA-Z0-9#%(), .:;]+", v) and "url" not in v.lower())
            ):
                data += " " + k + '="' + escape(v, quote=True) + '"'
        self.stacks.setdefault(tag, []).append(data or " ")

    def handle_endtag(self, tag):
        layers = self.stacks.get(tag)
        if layers:
            layers.pop()
            if not layers:
                del self.stacks[tag]

    def handle_data(self, data):
        snap = {k: "\x1f".join(v) for k, v in self.stacks.items()}
        self.content.extend(data)
        self.attrs.extend([snap] * len(data))

    def runs(self, start, end):
        while start < end:
            old = self.attrs[start]
            i = start + 1
            while i < end and self.attrs[i] == old:
                i += 1
            yield "".join(self.content[start:i]), old
            start = i


def _emit_run(out, part, attrs):
    names = sorted((attrs or {}).keys())
    for tag in names:
        for attr in attrs[tag].split("\x1f"):
            out.append("<" + tag + attr.rstrip() + ">")
    out.append(escape(part, quote=False).replace("\n", "<br>"))
    for tag in reversed(names):
        for _ in attrs[tag].split("\x1f"):
            out.append("</" + tag + ">")


def render(content):
    out = []
    for part, attrs in content.diff():
        _emit_run(out, part, attrs)
    return "".join(out)


def fork(snapshot, base, target, client):
    doc = Doc({"text": Text()}, client_id=client)
    doc.apply_update(snapshot)
    content = doc["text"]
    offsets = [0]
    for c in base.content:
        offsets.append(offsets[-1] + len(c.encode()))
    operations = SequenceMatcher(
        None, base.content, target.content, autojunk=len(base.content) > 2000
    ).get_opcodes()
    with doc.transaction():
        for tag, a, b, x, y in reversed(operations):
            if tag == "equal":
                i = a
                while i < b:
                    before = base.attrs[i]
                    after = target.attrs[i - a + x]
                    end = i + 1
                    while end < b and before == base.attrs[end] and after == target.attrs[end - a + x]:
                        end += 1
                    if before != after:
                        content.format(
                            offsets[i],
                            offsets[end],
                            {
                                k: after.get(k)
                                for k in before.keys() | after.keys()
                                if before.get(k) != after.get(k)
                            },
                        )
                    i = end
            else:
                if b > a:
                    del content[offsets[a] : offsets[b]]
                point = offsets[a]
                for chars, attrs in target.runs(x, y):
                    content.insert(point, chars, attrs)
                    point += len(chars.encode())
    return doc


def concurrent(base, local, remote, plain=False):
    need(
        all(isinstance(s, str) and len(s) < 64000 for s in [base, local, remote]),
        "文本过长，请对照版本处理",
        409,
    )
    if plain:
        base, local, remote = map(escape, (base, local, remote))
    before, left, right = map(Runs, (base, local, remote))

    # Applying two overlapping replacements blindly would concatenate incompatible
    # edits. Stop for a choice when both writers replace the same original text.
    def spans(target):
        return [
            (l, r, target.content[i:j])
            for tag, l, r, i, j in SequenceMatcher(
                None, before.content, target.content, autojunk=len(before.content) > 2000
            ).get_opcodes()
            if tag in ("replace", "delete")
        ]

    a_spans = spans(left)
    b_spans = spans(right)
    i = j = 0
    while i < len(a_spans) and j < len(b_spans):
        a, b = a_spans[i], b_spans[j]
        if a[0] < b[1] and b[0] < a[1] and (a[2] or b[2]):
            need(False, "同一段文字有两份修改，请对照后再保存", 409)
        if a[1] <= b[1]:
            i += 1
        else:
            j += 1
    original = fork(Doc({"text": Text()}, client_id=1).get_update(), Runs(""), before, 2)
    snapshot = original.get_update()
    a = fork(snapshot, before, left, 4)
    b = fork(snapshot, before, right, 3)
    a.apply_update(b.get_update())
    return a["text"].to_py() if plain else render(a["text"])


MISSING = object()


def merge(base, mine, theirs, path=()):
    if mine == theirs or base == theirs:
        return mine
    if mine == base:
        return theirs
    key = path[-1] if path else ""
    if key in ("updated", "seq") and isinstance(mine, int) and isinstance(theirs, int):
        return max(mine, theirs)
    if key in ("html", "title") and all(isinstance(x, str) for x in [base, mine, theirs]):
        return concurrent(base, mine, theirs, key == "title")
    if all(isinstance(x, dict) for x in [base, mine, theirs]):
        result = {}
        for k in dict.fromkeys([*theirs, *mine, *base]):
            v = merge(base.get(k, MISSING), mine.get(k, MISSING), theirs.get(k, MISSING), (*path, k))
            if v is not MISSING:
                result[k] = v
        return result
    if all(isinstance(x, list) for x in [base, mine, theirs]):
        if all(isinstance(z, dict) and "id" in z for a in [base, mine, theirs] for z in a):
            index = lambda a: {v["id"]: v for v in a}
            obj = merge(index(base), index(mine), index(theirs), (*path, "items"))
            order = order_merge(*[[v["id"] for v in arr if v["id"] in obj] for arr in (base, mine, theirs)])
            return [obj[i] for i in order]
        if key in ("order", "templates", "favorites", "columnOrder", "hidden") and all(
            isinstance(z, str) for a in (base, mine, theirs) for z in a
        ):
            keep = set(base) & set(mine) & set(theirs)
            return order_merge(
                *[[i for i in a if i not in base or i in keep] for a in (base, mine, theirs)]
            )
    raise Problem("这里也被其他人改过，请对照后再保存", 409, path=".".join(path))


def order_merge(base, mine, theirs):
    before = set(base)
    local = [i for i in mine if i in before]
    other = [i for i in theirs if i in before]
    need(local == base or other == base or local == other, "内容顺序同时被修改", 409)
    out = list(mine if local != base else theirs)
    seen = set(out)
    for seq in (theirs, mine):
        for n, v in enumerate(seq):
            if v in seen:
                continue
            idx = out.index(seq[n - 1]) + 1 if n else 0
            out.insert(idx, v)
            seen.add(v)
    return out


def revise(source, edits):
    """Apply non-overlapping suggestions to displayed text, preserving surrounding marks."""
    original = Runs(source)
    body = "".join(original.content)
    swaps = []
    from .anchors import locate

    for quote, replacement, *position in edits:
        start = locate(body, quote, position[0] if position else None)
        need(start is not None and (not position or start == position[0]), "原文已变化或选区不唯一", 409)
        swaps.append((start, start + len(quote), replacement))
    edge = len(body)
    for start, end, replacement in sorted(swaps, reverse=True):
        need(end <= edge, "多条建议修改了同一处文字，请逐条处理", 409)
        edge = start
        common = original.attrs[start].copy() if start < end else {}
        for attrs in original.attrs[start + 1 : end]:
            for k in list(common):
                other = attrs.get(k)
                if other == common[k]:
                    continue
                if isinstance(other, str) and isinstance(common[k], str) and ("\x1f" in common[k] or "\x1f" in other):
                    shared = []
                    for x, y in zip(common[k].split("\x1f"), other.split("\x1f")):
                        if x == y:
                            shared.append(x)
                        else:
                            break
                    if shared:
                        common[k] = "\x1f".join(shared)
                        continue
                common.pop(k)
        original.content[start:end] = list(replacement)
        original.attrs[start:end] = [common.copy() for _ in replacement]
    result = []
    for chars, attrs in original.runs(0, len(original.content)):
        _emit_run(result, chars, attrs)
    return "".join(result)
