"""Small, deterministic on-device search over the caller's explicitly selected pages."""

import math
import re
import unicodedata
from collections import Counter

import notebook_api as api


def normalized(s):
    return unicodedata.normalize("NFKC", s).casefold()


def tokens(s):
    for word in re.findall(r"[a-z0-9_]+|[\u3400-\u9fff]+|[^\W\d_a-z\u3400-\u9fff]+", normalized(s)):
        if "\u3400" <= word[0] <= "\u9fff":
            if len(word) == 1:
                yield word
            else:
                for i in range(len(word) - 1):
                    yield word[i : i + 2]
        else:
            yield word


def excerpts(doc, ids, question, limit=12, *, rows=None):
    # No embedding provider and no outbound query during retrieval. The language model
    # only gets the chosen fragments. Attach a stable page/block address to each hit.
    query = set(list(tokens(question[:300]))[:100])
    if not query:
        return []
    candidates = []
    df = Counter()
    if rows is None:
        rows = (doc["pages"][pid] for pid in sorted(ids))
    for p in rows:
        pid = p["id"]
        fields = [(b["id"], api.text_of(b.get("html", ""))) for b in p["blocks"] if b.get("html")]
        if p.get("db") in doc["dbs"]:
            props = api.record_props(doc["dbs"][p["db"]], p)
            fields.append(
                ("", " ".join(f"{k} {v}" for k, v in props.items() if v and not isinstance(v, dict)))
            )
        if not fields:
            fields = [("", "")]
        title = p["title"][:500]
        titlewords = set(tokens(title))
        for block, body in fields:
            for pos in range(0, max(1, len(body)), 850):
                excerpt = body[pos : pos + 930]
                words = Counter(t for t in tokens(excerpt) if t in query)
                for k in titlewords.intersection(query):
                    words[k] += 2
                if not words:
                    continue
                df.update(words.keys())
                candidates.append((words, dict(page=pid, block=block, title=title, text=excerpt)))

    def score(entry):
        terms, hit = entry
        scale = 1 + len(hit["text"]) / 1200
        return sum(
            (v * 2.2 / (v + scale)) * math.log(1 + (len(candidates) + 0.5) / (df[k] + 0.5))
            for k, v in terms.items()
        )

    chosen = []
    seen = set()
    occupied = set()
    for _, hit in sorted(candidates, key=score, reverse=True):
        loc = hit["page"], hit["block"]
        signature = normalized(hit["text"] or hit["title"]).strip()
        if signature in seen or loc in occupied:
            continue
        hit["number"] = len(chosen) + 1
        chosen.append(hit)
        seen.add(signature)
        occupied.add(loc)
        if len(chosen) == limit:
            break
    return chosen
