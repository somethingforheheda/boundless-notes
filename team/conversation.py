"""Reconstruct one account-owned thread without replaying old tools or file payloads."""

from __future__ import annotations

import re

from .ai_review import NAMES
from .core import dump, now


# Count text, plus a small allowance for each role boundary. Never impose a rolling turn window.
CONTEXT_CHARS = 96000


def excerpt(value, size):
    if size <= 0:
        return ""
    if len(value) <= size:
        return value
    if size <= 16:
        return value[:size]
    cut = (size - 14) // 2
    return value[:cut] + "\n[中段省略]\n" + value[-cut:]


def with_status(message):
    answer = message.get("text", "").strip()
    plan = message.get("plan")
    if plan:
        state = plan.get("status") or (
            "已过期，未执行" if plan.get("expires", 0) < now() else "等待用户确认，尚未执行"
        )
        ops = [NAMES.get(op.get("tool"), "笔记操作") for op in plan.get("operations", [])]
        answer += "\n[应用记录 · " + state + " · " + "、".join(ops[:12]) + "]"
    return answer


def terms(value):
    for word in re.findall(r"[a-z0-9_\-]{2,}|[\u3400-\u9fff]+", value.casefold()[:2048]):
        if word.isascii():
            yield word
        else:
            for k in range(len(word) - 1):
                yield word[k : k + 2]


class Conversation:
    def __init__(self, prior, scope, query, *, budget=CONTEXT_CHARS):
        self.turns = {}
        self.restricted = False
        self.compacted = False
        self.sources = set()
        self.context = []
        allowed = {}
        for i in range(0, len(prior) - 1, 2):
            user, reply = prior[i : i + 2]
            if user.get("role") != "user" or reply.get("role") != "assistant":
                continue
            source_ids = set(reply.get("sources") or []) | set(reply.get("historySources") or [])
            for pid in source_ids:
                if pid not in allowed:
                    allowed[pid] = scope.ai_ok(pid)
            if not all(allowed[pid] for pid in source_ids):
                self.restricted = True
                continue
            question = user.get("text", "").strip()
            answer = with_status(reply)
            if question and answer:
                self.turns[i // 2 + 1] = (question, answer)
                self.sources.update(source_ids)
        length = sum(len(q) + len(a) + 48 for q, a in self.turns.values())
        if length <= budget:
            for q, a in self.turns.values():
                self.pair(q, a)
        else:
            self.compacted = True
            self.compact(query, budget)

    def pair(self, question, answer):
        self.context.extend([dict(role="user", content=question), dict(role="assistant", content=answer)])

    def compact(self, query, budget):
        # Keep the first request verbatim (the input limit is 24k). Allocate
        # the rest to the earliest answer, recent turns, and relevant excerpts.
        first, *other = list(self.turns)
        q, a = self.turns[first]
        remaining = budget - len(q) - 48
        a = excerpt(a, max(1800, remaining // 4) if other else remaining)
        self.pair(q, a)
        remaining -= len(a)
        if not other:
            return
        recent = []
        tail = remaining * 2 // 3
        for index in reversed(other):
            q, a = self.turns[index]
            size = len(q) + len(a) + 48
            if size > tail:
                if recent:
                    break
                q = excerpt(q, tail // 2)
                a = excerpt(a, tail - len(q) - 48)
                size = len(q) + len(a) + 48
            recent.append((q, a))
            remaining -= size
            tail -= size
        middle = other[: len(other) - len(recent)]
        if middle:
            clues = set(terms(query))
            requested = {int(n) for n in re.findall(r"第\s*([0-9]{1,6})\s*(?:轮|次|句|条)", query)}

            def rank(index):
                q, a = self.turns[index]
                # Cap work on extremely long or pasted prompts.
                hits = len(clues.intersection(terms(q + " " + a)))
                return (index in requested, hits, index)

            lines = {}
            portion = max(180, min(4000, (remaining - 200) // len(middle)))
            for i in sorted(middle, key=rank, reverse=True):
                q, a = self.turns[i]
                q = excerpt(q, portion * 2 // 3)
                line = f"第{i}轮用户：{q}\n助手：{excerpt(a, portion - len(q))}"
                if len(line) + 160 > remaining:
                    break
                remaining -= len(line) + 1
                lines[i] = line
            if lines:
                self.context[-1]["content"] += "\n\n[中间问答摘录，仅作参考]\n" + "\n".join(
                    lines[i] for i in sorted(lines)
                )
        for q, a in reversed(recent):
            self.pair(q, a)

    def read(self, turn: int = 0, query: str = "", offset: int = 0):
        """A read-only tool for the already-authorized part of this thread only."""
        if turn:
            if turn not in self.turns:
                return dump({"error": "这一轮不可用"})
            q, a = self.turns[turn]
            text = f"用户：{q}\n助手：{a}"
            if not 0 <= offset < len(text):
                return dump({"error": "无效位置"})
            end = offset + 12000
            return dump({"turn": turn, "text": text[offset:end], "next": end if end < len(text) else None})
        needle = query.strip().casefold()[:120]
        if not 0 <= offset <= max(self.turns, default=0):
            return dump({"error": "无效轮次"})
        results = []
        for i, (q, a) in self.turns.items():
            if i > offset and (needle in q.casefold() or needle in a.casefold()):
                results.append({"turn": i, "question": excerpt(q, 180)})
                if len(results) >= 15:
                    break
        return dump({"items": results, "next": results[-1]["turn"] if len(results) == 15 else None})
