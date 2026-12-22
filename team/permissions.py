"""Explain an effective grant without returning another account's workspace."""

from .access import Scope, account
from .core import EDIT, FULL, need
from .workspace import project_db, project_page, raw


def describe(s, pid):
    r = s.pages[pid]
    why = []
    if r["owner"] == s.u.id and s.u.member:
        why.append(["页面所有者", FULL])
    if r["parent"] and r["inherit"] and s.role(r["parent"]):
        why.append(["继承父页面", s.role(r["parent"])])
    if not r["parent"] and r["space"] in s.spaces:
        why.append(["所属团队空间", s.spaces[r["space"]]])
    for target, role in s.db.execute("SELECT subject,role FROM acl WHERE pid=?", (pid,)):
        if target == s.u.id:
            why.append(["直接授权", role])
        if target == "members" and s.u.member:
            why.append(["工作区全体成员", role])
        if target in s.spaces:
            why.append(["群组或团队授权", role])
    if r["dbid"] and s.role(pid) and s.u.id in s.assignments.get(pid, []):
        why.append(["记录分配", s.rules[r["dbid"]]["assigned"]])
    return why


def preview(s, m):
    db = s.db
    pid = m["page"]
    need(s.u.member and s.role(pid) == FULL)
    target = account(db, m["target"])
    need(
        not target.public
        and (
            target.member
            or db.execute("SELECT 1 FROM acl WHERE pid=? AND subject=?", (pid, target.id)).fetchone()
        )
    )
    view = Scope(db, target, s)
    role = view.role(pid)
    result = dict(
        role=role, name=target.name, why=describe(view, pid) if role else [], tables=[], childCount=0
    )
    if not role:
        return result
    page = project_page(view, raw(db, "pages", pid))
    result["childCount"] = sum(b["type"] == "page" and s.role(b["page"]) > 0 for b in page["blocks"])
    for b in page["blocks"]:
        if b["type"] != "database" or s.db_role(b["db"]) != FULL:
            continue
        did = b["db"]
        data = project_db(view, raw(db, "dbs", did))
        rows = [item for item in data["order"] if s.role(item) and not view.hidden(item)]
        cols = [dict(name=c["name"], edit=view.column(did, c["id"]) >= 3) for c in data["columns"]]
        result["tables"].append(
            dict(
                title=data["title"],
                rows=len(rows),
                columns=cols,
                samples=[raw(db, "pages", i)["title"] for i in rows[:4]],
            )
        )
    return result


def move_preview(s, m):
    pid = m["page"]
    dest = m.get("space") or None
    need(
        s.u.member
        and s.role(pid) == FULL
        and s.pages[pid]["owner"] == s.u.id
        and not s.pages[pid]["parent"]
    )
    need(not dest or s.spaces.get(dest, 0) >= EDIT)
    before = s.pages[pid]["space"]

    def members(space):
        if not space:
            return {}
        return dict(s.db.execute("SELECT user,role FROM membership WHERE space=?", (space,)))

    src, after = members(before), members(dest)
    affected = []
    for key in sorted(set(src) | set(after)):
        if key == s.u.id:
            continue
        row = s.db.execute(
            "SELECT name,kind FROM users WHERE id=? AND disabled=0 AND kind!='guest'", (key,)
        ).fetchone()
        if not row:
            continue
        user = account(s.db, key)
        t = Scope(s.db, user, s)
        was = t.role(pid)
        direct = max(t.grants.get(pid, []), default=0)
        new = max(after.get(key, 0), direct)
        if was != new:
            affected.append(dict(name=user.name, old=was, role=new))
    return dict(changes=affected, access=s.access)


def public_preview(s, m):
    """Dry-run the same role resolver used for a real visit. No link or account is created."""
    from .core import Actor, digest, dump, level
    from .workspace import assets

    pid = m["page"]
    need(s.u.member and s.role(pid) == FULL and s.pages[pid]["owner"] == s.u.id and not s.hidden(pid))
    role = level(m["role"], EDIT)
    need(role in (1, 2, 4))
    link = dict(
        pid=pid,
        role=role,
        children=bool(m.get("children")),
        records=bool(m.get("records")),
        uploads=role == EDIT and bool(m.get("uploads")),
    )
    user = Actor("preview-anonymous", "访客", "anonymous")
    scope = Scope(s.db, user, s, public_preview=link)
    need(scope.role(pid), "当前记录的权限限制了匿名访问，请核对数据库权限", 409)
    pages, rows, files, dbs = [], [], set(), set()
    state = []
    files_on = {row[0] for row in s.db.execute("SELECT DISTINCT pid FROM refs")}
    for key, r in scope.pages.items():
        if not scope.role(key):
            continue
        state.append((key, r["rev"]))
        if key != pid:
            if r["dbid"]:
                rows.append(key)
            else:
                pages.append(key)
        if key in files_on:
            files.update(assets(project_page(scope, raw(s.db, "pages", key))))
    for key, d in scope.dbs.items():
        if scope.db_role(key):
            dbs.add(key)
            state.append((key, d["rev"]))
    source = raw(s.db, "pages", pid)
    missing = sum(b["type"] == "database" and b["db"] not in dbs for b in source["blocks"])
    fingerprint = digest(dump([s.access, link, state]))
    return dict(
        children=len(pages),
        records=len(rows),
        files=len(files),
        databases=len(dbs),
        missing=missing,
        total=1 + len(pages) + len(rows),
        scopeHash=fingerprint,
    )
