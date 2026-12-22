"""Project inline references without leaking an inaccessible note's ID or label.

The placeholder carries only a local ordinal. The original markup is restored
from the server's copy, never supplied by the recipient.
"""

import re
from html.parser import HTMLParser

from .core import need

MARK = "data-bl-private"
MISSING = "受保护的引用已变化，请保留原位置并刷新后重试"


class Spans(HTMLParser):
    def __init__(self, source, scope=None):
        super().__init__(convert_charrefs=False)
        self.scope = scope
        self.source = source
        self.start = None
        self.matches = []
        self.lines = [0] + [m.end() for m in re.finditer("\n", source)]
        self.feed(source)
        self.close()
        if self.start is not None:
            self.matches.append((self.start, len(source), self.kind))

    def pos(self):
        i, j = self.getpos()
        return self.lines[i - 1] + j

    def handle_starttag(self, tag, attrs):
        if self.start is not None:
            if self.tag == tag:
                self.depth += 1
            return
        attrs = dict(attrs)
        if self.scope is None:
            if tag != "span" or MARK not in attrs:
                return
            self.kind = attrs[MARK]
        elif tag == "a":
            href = attrs.get("href") or ""
            target = href[2:].partition("?")[0] if href.startswith("#/") else attrs.get("data-ref")
            if not target or self.scope.role(target):
                return
            self.kind = "无权限的页面"
        elif tag == "span" and attrs.get("data-person") and self.scope.u.public:
            self.kind = "工作区成员"
        else:
            return
        self.tag, self.start, self.depth = tag, self.pos(), 1

    def handle_endtag(self, tag):
        if self.start is None or self.tag != tag:
            return
        self.depth -= 1
        if self.depth:
            return
        end = self.source.find(">", self.pos())
        self.matches.append((self.start, end + 1 if end >= 0 else len(self.source), self.kind))
        self.start = None


def hidden(scope, source):
    if not source or not any(k in source.lower() for k in ("<a", "data-person")):
        return []
    return Spans(source, scope).matches


def redact(scope, source):
    spans = hidden(scope, source)
    if not spans:
        return source
    parts = []
    pos = 0
    for i, (start, end, label) in enumerate(spans):
        parts.extend([source[pos:start], f'<span {MARK}="{i}" contenteditable="false">{label}</span>'])
        pos = end
    return "".join(parts) + source[pos:]


def restore(scope, old, new):
    targets = hidden(scope, old)
    if not targets and MARK not in new.lower():
        return new
    spans = Spans(new).matches
    need(len(spans) == len(targets), MISSING, 409)
    parts = []
    pos = 0
    for i, ((start, end, key), (a, b, _)) in enumerate(zip(spans, targets)):
        need(key == str(i), MISSING, 409)
        parts.extend([new[pos:start], old[a:b]])
        pos = end
    return "".join(parts) + new[pos:]


def project_refs(scope, block):
    if "html" in block:
        block["html"] = redact(scope, block["html"])
    if block["type"] == "table":
        block["cells"] = [[redact(scope, c) for c in row] for row in block["cells"]]


def restore_refs(scope, original, view, current):
    display = view.get("html", "")
    incoming = current.get("html", "")
    if MARK in display or MARK in incoming.lower():
        current["html"] = restore(scope, original.get("html", ""), incoming)
    before = view.get("cells", []) if view.get("type") == "table" else []
    after = current["cells"] if current.get("type") == "table" else []
    for r in range(max(len(before), len(after))):
        old = before[r] if r < len(before) else []
        new = after[r] if r < len(after) else []
        for i in range(max(len(old), len(new))):
            protected = i < len(old) and MARK in old[i]
            if protected or (i < len(new) and MARK in new[i].lower()):
                need(i < len(new), MISSING, 409)
                new[i] = restore(scope, original["cells"][r][i] if protected else "", new[i])
