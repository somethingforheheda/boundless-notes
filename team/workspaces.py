"""Multi-workspace registry and isolated Site lifecycle management."""

from __future__ import annotations

import asyncio
import secrets
import shutil
from threading import Lock

from .core import Actor, Problem, Site, access_changed, audit, dump, ident, load, need, now, text
from .workspace import seed


def _meta_opt(db, key, default=""):
    row = db.execute("SELECT v FROM meta WHERE k=?", (key,)).fetchone()
    return row[0] if row and row[0] is not None else default


def _workspace_meta(db):
    name = _meta_opt(db, "name", "无界笔记") or "无界笔记"
    icon = _meta_opt(db, "icon", "")
    members = db.execute(
        "SELECT COUNT(*) FROM users WHERE disabled=0 AND kind!='anonymous'"
    ).fetchone()[0]
    return name, icon, int(members)


def _find_user_row(db, uid_val, username_val=""):
    row = db.execute(
        "SELECT * FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",
        (uid_val,),
    ).fetchone()
    if row:
        return row
    if username_val:
        return db.execute(
            "SELECT * FROM users WHERE username=? AND username!='' AND disabled=0 AND kind!='anonymous'",
            (username_val,),
        ).fetchone()
    return None


class WorkspaceManager:
    def __init__(self, primary: Site, make_live):
        self.primary = primary
        self.make_live = make_live
        self.lock = Lock()
        self.sites: dict[str, Site] = {}
        primary.manager = self
        primary.primary = primary
        primary.workspace_id = ""

    def _wire(self, child: Site, wid: str):
        p = self.primary
        child.workspace_id = wid
        child.primary = p
        child.manager = self
        child.limits = p.limits
        child.live = self.make_live(child)
        child.hashing = p.hashing
        child.uploads = p.uploads
        child.read_lanes = p.read_lanes
        child.write_lane = asyncio.Lock()
        if hasattr(p, "model_slots"):
            child.model_slots = p.model_slots
        if hasattr(p, "trigger"):
            child.trigger = p.trigger
        if hasattr(p, "mock"):
            child.mock = p.mock
        return child

    def resolve(self, wid: str) -> Site:
        if not wid:
            return self.primary
        need(ident(wid), "工作空间不存在", 404)
        with self.lock:
            cached = self.sites.get(wid)
            if cached is not None:
                return cached
            with self.primary.db() as pdb:
                row = pdb.execute("SELECT id FROM workspaces WHERE id=?", (wid,)).fetchone()
            need(row, "工作空间不存在", 404)
            folder = self.primary.root / "workspaces" / wid
            need(folder.is_dir() and not folder.is_symlink(), "工作空间不存在", 404)
            child = Site(
                folder,
                origin=self.primary.origin,
                lab=self.primary.lab,
                master_key=self.primary._master_key,
            )
            self._wire(child, wid)
            self.sites[wid] = child
            return child

    def loaded(self) -> list[Site]:
        with self.lock:
            return list(self.sites.values())

    def current_info(self, site: Site, db=None) -> dict:
        if db is not None:
            name, icon, members = _workspace_meta(db)
        else:
            with site.db() as rdb:
                name, icon, members = _workspace_meta(rdb)
        wid = site.workspace_id
        return {
            "id": wid,
            "name": name,
            "icon": icon,
            "isPrimary": not wid,
            "members": members,
            "url": f"/w/{wid}/" if wid else "/",
        }

    def list_for(self, site: Site, u: Actor, db=None) -> list[dict]:
        if u.public:
            return []
        if db is not None:
            cur_row = db.execute("SELECT username FROM users WHERE id=?", (u.id,)).fetchone()
        else:
            with site.db() as rdb:
                cur_row = rdb.execute("SELECT username FROM users WHERE id=?", (u.id,)).fetchone()
        uname = cur_row["username"] if cur_row else ""
        items: list[dict] = []
        current_wid = site.workspace_id

        def read_primary(pdb):
            p_user = _find_user_row(pdb, u.id, uname)
            if p_user:
                pname, picon, pmembers = _workspace_meta(pdb)
                items.append(
                    {
                        "id": "",
                        "name": pname,
                        "icon": picon,
                        "kind": p_user["kind"],
                        "members": pmembers,
                        "isPrimary": True,
                        "current": current_wid == "",
                        "url": "/",
                    }
                )
            return pdb.execute(
                "SELECT id,name,icon FROM workspaces ORDER BY created ASC"
            ).fetchall()

        if site is self.primary and db is not None:
            rows = read_primary(db)
        else:
            with self.primary.db() as pdb:
                rows = read_primary(pdb)

        for row in rows:
            wid = row["id"]
            if wid == current_wid and db is not None:
                c_user = _find_user_row(db, u.id, uname)
                if not c_user:
                    continue
                cname, cicon, cmembers = _workspace_meta(db)
            else:
                try:
                    child = self.resolve(wid)
                except Problem:
                    continue
                with child.db() as cdb:
                    c_user = _find_user_row(cdb, u.id, uname)
                    if not c_user:
                        continue
                    cname, cicon, cmembers = _workspace_meta(cdb)
            items.append(
                {
                    "id": wid,
                    "name": cname or row["name"],
                    "icon": cicon or row["icon"] or "",
                    "kind": c_user["kind"],
                    "members": cmembers,
                    "isPrimary": False,
                    "current": current_wid == wid,
                    "url": f"/w/{wid}/",
                }
            )
        return items

    def create(self, site: Site, db, u: Actor, name: str, icon: str = "") -> dict:
        need(not u.public and u.member, "仅工作区成员可以新建工作空间", 403)
        clean_name = text(name, 65).strip()
        clean_icon = text(icon or "", 16, blank=True).strip()
        need(not any(c in clean_name for c in "\n\r"), "工作空间名称格式无效", 422)

        creator = db.execute(
            "SELECT * FROM users WHERE id=? AND disabled=0 AND kind!='anonymous'",
            (u.id,),
        ).fetchone()
        need(creator, "无法识别当前账号", 401)
        portrait = db.execute(
            "SELECT version,png FROM portrait_images WHERE user=?",
            (u.id,),
        ).fetchone()

        if site is self.primary:
            count = db.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0]
        else:
            with self.primary.db() as pdb:
                count = pdb.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0]
        need(count < 20, "已达到工作空间数量上限（20 个）", 422)

        wid = secrets.token_hex(6)
        base_dir = self.primary.root / "workspaces"
        base_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        folder = base_dir / wid
        child = Site(
            folder,
            origin=self.primary.origin,
            lab=self.primary.lab,
            master_key=self.primary._master_key,
        )
        self._wire(child, wid)

        raw_prefs = load(creator["prefs"]) if creator["prefs"] else {}
        portable_prefs = {k: raw_prefs[k] for k in ("portrait", "notify") if k in raw_prefs}
        with child.db(True) as cdb:
            cdb.execute(
                "INSERT INTO users(id,username,name,kind,salt,verifier,scheme,disabled,prefs) VALUES(?,?,?,?,?,?,?,0,?)",
                (
                    creator["id"],
                    creator["username"],
                    creator["name"],
                    "owner",
                    creator["salt"],
                    creator["verifier"],
                    creator["scheme"],
                    dump(portable_prefs),
                ),
            )
            if portrait:
                cdb.execute(
                    "INSERT OR REPLACE INTO portrait_images(user,version,png) VALUES(?,?,?)",
                    (creator["id"], portrait["version"], portrait["png"]),
                )
            cdb.execute("INSERT OR REPLACE INTO meta VALUES('name',?)", (clean_name,))
            cdb.execute("INSERT OR REPLACE INTO meta VALUES('icon',?)", (clean_icon,))
            prefs = portable_prefs
            owner_actor = Actor(
                creator["id"],
                creator["name"],
                "owner",
                portrait=prefs.get("portrait", ""),
            )
            seed(cdb, owner_actor)

        if site is self.primary:
            db.execute(
                "INSERT INTO workspaces(id,name,icon,owner,created) VALUES(?,?,?,?,?)",
                (wid, clean_name, clean_icon, creator["id"], now()),
            )
            audit(db, u, "workspace-create", wid)
        else:
            with self.primary.db(True) as pdb:
                pdb.execute(
                    "INSERT INTO workspaces(id,name,icon,owner,created) VALUES(?,?,?,?,?)",
                    (wid, clean_name, clean_icon, creator["id"], now()),
                )
                audit(pdb, u, "workspace-create", wid)

        with self.lock:
            self.sites[wid] = child

        return {
            "id": wid,
            "name": clean_name,
            "icon": clean_icon,
            "url": f"/w/{wid}/",
        }

    def sync_user_account(
        self,
        source_site: Site,
        source_db,
        u: Actor,
        *,
        name=None,
        creds=None,
        notify_prefs=None,
        portrait_sync: bool = False,
    ):
        if u.public:
            return
        src_row = source_db.execute("SELECT username, prefs FROM users WHERE id=?", (u.id,)).fetchone()
        if not src_row:
            return
        uname = src_row["username"] or ""
        src_prefs = load(src_row["prefs"]) if src_row["prefs"] else {}
        src_portrait = src_prefs.get("portrait", "") if portrait_sync else None
        src_photo = None
        if portrait_sync and src_portrait and str(src_portrait).startswith("photo:"):
            src_photo = source_db.execute(
                "SELECT version, png FROM portrait_images WHERE user=?", (u.id,)
            ).fetchone()

        if source_site is self.primary:
            ws_rows = source_db.execute("SELECT id FROM workspaces").fetchall()
        else:
            with self.primary.db() as pdb:
                ws_rows = pdb.execute("SELECT id FROM workspaces").fetchall()

        targets: list[Site] = []
        if source_site is not self.primary:
            targets.append(self.primary)
        for row in ws_rows:
            wid = row["id"]
            if wid == source_site.workspace_id:
                continue
            try:
                targets.append(self.resolve(wid))
            except Problem:
                continue

        synced: list[tuple[Site, str]] = []
        for target in targets:
            with target.db(True) as tdb:
                t_user = _find_user_row(tdb, u.id, uname)
                if not t_user:
                    continue
                tid = t_user["id"]
                if name is not None:
                    tdb.execute("UPDATE users SET name=? WHERE id=?", (name, tid))
                    access_changed(tdb)
                if creds is not None:
                    tdb.execute(
                        "UPDATE users SET salt=?,verifier=?,scheme=? WHERE id=?",
                        (*creds, tid),
                    )
                    tdb.execute("DELETE FROM sessions WHERE user=?", (tid,))
                if notify_prefs is not None or portrait_sync:
                    tprefs = load(t_user["prefs"]) if t_user["prefs"] else {}
                    if notify_prefs is not None:
                        tprefs["notify"] = dict(notify_prefs)
                    if portrait_sync:
                        if src_portrait:
                            tprefs["portrait"] = src_portrait
                        else:
                            tprefs.pop("portrait", None)
                        if src_photo:
                            tdb.execute(
                                "INSERT OR REPLACE INTO portrait_images(user,version,png) VALUES(?,?,?)",
                                (tid, src_photo["version"], src_photo["png"]),
                            )
                        else:
                            tdb.execute("DELETE FROM portrait_images WHERE user=?", (tid,))
                    tdb.execute("UPDATE users SET prefs=? WHERE id=?", (dump(tprefs), tid))
                synced.append((target, tid))
        return synced

    def sync_name(self, site: Site, new_name: str):
        if not site.workspace_id:
            return
        with self.primary.db(True) as pdb:
            pdb.execute("UPDATE workspaces SET name=? WHERE id=?", (new_name, site.workspace_id))
            access_changed(pdb)

    def update(self, site: Site, db, u: Actor, name=None, icon=None) -> dict:
        need(not u.public and u.admin, "仅管理员可修改工作空间设置", 403)
        cur_name = _meta_opt(db, "name", "无界笔记")
        cur_icon = _meta_opt(db, "icon", "")
        next_name = cur_name if name is None else text(name, 65).strip()
        need(not any(c in next_name for c in "\n\r"), "工作空间名称格式无效", 422)
        next_icon = cur_icon if icon is None else text(icon, 16, blank=True).strip()
        db.execute("INSERT OR REPLACE INTO meta VALUES('name',?)", (next_name,))
        db.execute("INSERT OR REPLACE INTO meta VALUES('icon',?)", (next_icon,))
        access_changed(db)
        audit(db, u, "workspace-update", site.workspace_id or "default")
        if site.workspace_id:
            with self.primary.db(True) as pdb:
                pdb.execute(
                    "UPDATE workspaces SET name=?, icon=? WHERE id=?",
                    (next_name, next_icon, site.workspace_id),
                )
                access_changed(pdb)
        return {
            "id": site.workspace_id,
            "name": next_name,
            "icon": next_icon,
        }

    def prepare_delete(self, site: Site, db, u: Actor, confirm_name: str):
        wid = site.workspace_id
        need(bool(wid), "默认工作空间不可删除", 400)
        need(not u.public and u.kind == "owner", "仅工作空间所有者可删除工作空间", 403)
        cur_name = _meta_opt(db, "name", "").strip()
        need(
            isinstance(confirm_name, str) and confirm_name.strip() == cur_name,
            "输入的工作空间名称不匹配",
            422,
        )
        folder = (self.primary.root / "workspaces" / wid).resolve()
        parent = (self.primary.root / "workspaces").resolve()
        need(folder.parent == parent and not folder.is_symlink(), "无效的工作空间路径", 400)
        return wid, folder

    def finalize_delete(self, u: Actor, wid: str, folder) -> dict:
        with self.lock:
            self.sites.pop(wid, None)
        with self.primary.db(True) as pdb:
            pdb.execute("DELETE FROM workspaces WHERE id=?", (wid,))
            access_changed(pdb)
            audit(pdb, u, "workspace-delete", wid)
        shutil.rmtree(folder, ignore_errors=True)
        return {"ok": True, "redirect": "/"}

    def delete(self, site: Site, db, u: Actor, confirm_name: str) -> dict:
        wid, folder = self.prepare_delete(site, db, u, confirm_name)
        return self.finalize_delete(u, wid, folder)
