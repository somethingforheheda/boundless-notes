"""Validate editable data before it reaches another browser or a shared snapshot."""

from .core import RESERVED, ident, need

LAYOUTS = {"table", "board", "list", "gallery", "calendar", "timeline", "chart", "form"}
TYPES = {
    "title",
    "text",
    "number",
    "select",
    "status",
    "multi",
    "date",
    "check",
    "url",
    "email",
    "phone",
    "file",
    "formula",
    "relation",
    "rollup",
    "created",
    "updated",
    "id",
    "person",
}


def validate(value, depth=0):
    need(depth < 64, "嵌套层级过多", 422)
    if isinstance(value, dict):
        for k, v in value.items():
            need(isinstance(k, str) and k not in RESERVED, "字段名称无效", 422)
            validate(v, depth + 1)
    elif isinstance(value, list):
        for v in value:
            validate(v, depth + 1)
    elif type(value) == str:
        need(len(value) < 8_000_000 and "\0" not in value, "内容块过长或包含无效字符", 422)
    elif type(value) in (float, int):
        need(-1e300 < value < 1e300, "数值无效", 422)


def identities(group):
    need(
        isinstance(group, list)
        and all(isinstance(x, dict) and ident(x.get("id")) for x in group)
        and len({x["id"] for x in group}) == len(group),
        "内容 ID 无效或重复",
        422,
    )


def idlist(v):
    return isinstance(v, list) and all(ident(x) for x in v)


def strings(data, keys):
    return all(data.get(k) is None or isinstance(data[k], str) for k in keys)


def size(v):
    return type(v) in (int, float) and 0 < v <= 100000


def filters(items, depth=0):
    if depth > 3 or not isinstance(items, list):
        return False
    for x in items:
        if not isinstance(x, dict):
            return False
        if "filters" in x:
            if not filters(x["filters"], depth + 1):
                return False
        elif not (ident(x.get("col")) and isinstance(x.get("op"), str)):
            return False
    return True


def check_view(v):
    need(
        ident(v.get("layout"))
        and v["layout"] in LAYOUTS
        and isinstance(v.get("name"), str)
        and idlist(v.get("hidden"))
        and idlist(v.get("columnOrder", []))
        and filters(v.get("filters"))
        and filters(v.get("colors", []))
        and isinstance(v.get("sorts"), list)
        and all(isinstance(s, dict) and ident(s.get("col")) for s in v["sorts"])
        and all(isinstance(v.get(x), dict) for x in ("widths", "wrap", "calc"))
        and all(size(width) for width in v["widths"].values())
        and all(isinstance(c, str) for c in v["calc"].values()),
        "视图设置无效",
        422,
    )


def check_table(b):
    need(
        isinstance(b.get("widths"), list)
        and b["widths"]
        and all(size(n) for n in b["widths"])
        and isinstance(b.get("cells"), list)
        and b["cells"]
        and all(
            isinstance(row, list) and len(row) == len(b["widths"]) and all(isinstance(c, str) for c in row)
            for row in b["cells"]
        ),
        "表格结构无效",
        422,
    )
    areas = b.get("merges", [])
    seen = set()
    need(isinstance(areas, list), "合并区域无效", 422)
    for area in areas:
        keys = ("top", "bottom", "left", "right")
        need(isinstance(area, dict) and all(type(area.get(k)) == int for k in keys), "合并区域无效", 422)
        t, bottom, l, r = (area[k] for k in keys)
        need(
            0 <= t <= bottom < len(b["cells"])
            and 0 <= l <= r < len(b["widths"])
            and (t != bottom or l != r),
            "合并区域超出表格范围",
            422,
        )
        for y in range(t, bottom + 1):
            for x in range(l, r + 1):
                key = y * len(b["widths"]) + x
                need(key not in seen, "合并区域重叠", 422)
                seen.add(key)


def media(v):
    return isinstance(v, dict) and strings(v, ("asset", "url", "name", "mime", "uploadId"))


def validate_page(p):
    need(
        isinstance(p.get("title"), str)
        and isinstance(p.get("props"), dict)
        and strings(p, ("icon", "font", "parent", "db"))
        and all(p.get(k) is None or ident(p[k]) for k in ("parent", "db"))
        and all(
            type(p.get(k)) in (float, int) and 0 <= p[k] < 8640000000000000 for k in ("created", "updated")
        )
        and (not p.get("cover") or media(p["cover"]) or isinstance(p["cover"], str))
        and isinstance(p.get("comments", []), list),
        "页面结构不正确",
        422,
    )
    identities(p.get("blocks"))
    for b in p["blocks"]:
        need(
            ident(b.get("type"))
            and isinstance(b.get("html", ""), str)
            and type(b.get("depth", 0)) == int
            and 0 <= b.get("depth", 0) <= 32
            and strings(b, ("caption", "alt", "url", "href", "name", "icon", "language", "color"))
            and (not b.get("media") or media(b["media"])),
            "内容块无效",
            422,
        )
        t = b["type"]
        if t == "database":
            identities(b.get("views"))
            need(ident(b.get("db")) and b["views"], "数据库视图无效", 422)
            for v in b["views"]:
                check_view(v)
        elif t == "table":
            check_table(b)
        elif t in ("page", "link"):
            need(ident(b.get("page")), "页面链接无效", 422)


def validate_db(d):
    identities(d.get("columns"))
    need(
        ident(d.get("page"))
        and isinstance(d.get("title"), str)
        and sum(c.get("type") == "title" for c in d["columns"]) == 1
        and type(d.get("seq")) == int
        and 0 <= d["seq"] < 2**53,
        "数据库结构无效",
        422,
    )
    for c in d["columns"]:
        need(
            ident(c.get("type"))
            and c["type"] in TYPES
            and isinstance(c.get("options"), list)
            and isinstance(c.get("name"), str)
            and strings(c, ("target", "mirror", "rel", "prop", "formula", "expr", "format", "style"))
            and all(
                isinstance(o, dict) and isinstance(o.get("name"), str) and strings(o, ("color",))
                for o in c["options"]
            )
            and size(c.get("width", 120)),
            "数据库属性无效",
            422,
        )
    unique = set()
    for key in ("order", "templates"):
        arr = d.get(key)
        need(
            idlist(arr) and len(arr) == len(set(arr)) and not unique.intersection(arr), "记录顺序无效", 422
        )
        unique.update(arr)


def cell(col, value):
    if value is None:
        return
    typ = col["type"]
    valid = isinstance(value, str)
    if typ in ("relation", "person"):
        valid = idlist(value)
    elif typ == "file":
        valid = isinstance(value, list) and all(media(f) for f in value)
    elif typ == "multi":
        valid = isinstance(value, list) and all(isinstance(x, str) for x in value)
    elif typ == "check":
        valid = type(value) == bool
    elif typ == "number":
        valid = value == "" or type(value) in (int, float)
    elif typ == "date" and isinstance(value, dict):
        valid = isinstance(value.get("start"), str) and strings(value, ("end",))
    elif typ in ("created", "updated", "id", "formula", "rollup"):
        valid = not isinstance(value, dict)
    need(valid, "「" + col["name"] + "」的值与属性类型不符", 422)
