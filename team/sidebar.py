"""Account-specific navigation. Pins refer only to pages the caller can see."""

import copy

from .core import dump, ident, load, need, now, text


SHORTCUTS = {"add", "database", "chat", "history", "meeting", "agent", "library", "home", "remind", "favorites", "templates"}
SECTIONS = {"recent", "favorite", "shared", "private", "spaces", "chats", "agents", "upcoming", "meetings"}
UNLIMITED_SECTIONS = {"private", "shared", "favorite", "spaces"}


def upcoming(scope):
    if scope.u.public:
        return []
    rows = scope.db.execute(
        """SELECT id, pid, due, msg FROM inbox
           WHERE user=? AND kind='reminder' AND archived=0 AND due>? ORDER BY due LIMIT 100""",
        (scope.u.id, now()),
    )
    return [dict(row) for row in rows if scope.role(row["pid"]) and not scope.hidden(row["pid"])]


def visible_layout(scope, layout):
    if not layout:
        return None
    layout = copy.deepcopy(layout)

    def visible(key):
        if not key.startswith(("page:", "view:")):
            return True
        pid = key.split(":")[1]
        return scope.role(pid) and not scope.hidden(pid)

    for tab in layout["tabs"]:
        for group in ("shortcuts", "sections"):
            tab[group] = [key for key in tab[group] if visible(key)]
        tab["options"] = {k: v for k, v in tab["options"].items() if k in tab["sections"]}
    return layout


def save_layout(scope, msg):
    db, user = scope.db, scope.u
    need(not user.public)
    tabs = msg.get("tabs")
    need(isinstance(tabs, list) and 1 <= len(tabs) <= 6 and len(dump(tabs)) <= 32768, "侧边栏设置无效", 422)
    ids = set()
    clean = []
    for tab in tabs:
        need(isinstance(tab, dict) and ident(tab.get("id")) and tab["id"] not in ids, "选项卡无效", 422)
        ids.add(tab["id"])
        name = text(tab.get("name"), 32).strip()
        entry = {"id": tab["id"], "name": name, "options": {}}
        for group, allowed, prefix, size in (
            ("shortcuts", SHORTCUTS, "page", 2), ("sections", SECTIONS, "view", 4)
        ):
            keys = tab.get(group)
            need(isinstance(keys, list) and len(keys) <= 25, "侧边栏项目过多", 422)
            entry[group] = []
            for key in keys:
                need(isinstance(key, str) and key not in entry[group], "侧边栏项目无效", 422)
                if key not in allowed:
                    parts = key.split(":")
                    need(len(parts) == size and parts[0] == prefix and all(map(ident, parts[1:])), "快捷方式无效", 422)
                    need(scope.role(parts[1]) and not scope.hidden(parts[1]))
                entry[group].append(key)
        need(sum(k.startswith("view:") for k in entry["sections"]) <= 3, "每个选项卡最多固定三个视图", 422)
        options = tab.get("options", {})
        need(isinstance(options, dict), "版块设置无效", 422)
        for key, value in options.items():
            need(key in entry["sections"] and isinstance(value, dict), "版块设置无效", 422)
            limit = value.get("limit", 0 if key in UNLIMITED_SECTIONS else 10)
            order = value.get("sort", "default")
            source = value.get("source", "all")
            need(type(limit) is int and limit in (0, 5, 10, 15, 20), "显示数量无效", 422)
            need(order in ("default", "edited", "title") and source in ("all", "mine", "others"), "排序或来源无效", 422)
            entry["options"][key] = dict(limit=limit, sort=order, source=source)
        clean.append(entry)
    prefs = load(db.execute("SELECT prefs FROM users WHERE id=?", (user.id,)).fetchone()[0])
    version = prefs.get("sidebar", {}).get("version", 0)
    need(msg.get("version") == version, "侧边栏已在其他窗口更新，请刷新后重试", 409)
    prefs["sidebar"] = dict(tabs=clean, version=version + 1)
    db.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), user.id))
    return prefs["sidebar"]
