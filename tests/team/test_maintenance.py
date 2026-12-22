import json
import subprocess
from io import BytesIO

import pytest
from conftest import ORIGIN, PW, add, commit, connect, post

from lab.fake_provider import Fake
from notebook_api import make_block
from server import Store
from team.access import credentials
from team.core import Problem, Site
from team.http import app_for
from team.maintenance import copy_site, inspect, migrate
from web_access import Access


def legacy(src, login=True):
    store = Store(src)
    script = (
        "import {exampleWorkspace} from './public/seed.js';console.log(JSON.stringify(exampleWorkspace()))"
    )
    doc = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script]))
    if login:
        old = Access(src, "test.example")
        with old.connection() as db:
            db.execute("INSERT INTO owner VALUES (1,?,?,?)", credentials(PW))
    asset = store.add_asset(BytesIO(b"demo media"), 10, "video/mp4")
    page = doc["pages"][doc["home"]]
    page["comments"] = [dict(id="thread", text="旧评论")]
    page["blocks"].append(
        make_block("video", media={"name": "media.mp4", "asset": asset, "mime": "video/mp4"})
    )
    store.write(0, doc, "历史版本")
    page["title"] = "改过的标题"
    store.write(1, doc, "最新版")
    return doc, asset


def test_conversion_claim_and_history(tmp_path):
    src, dst = tmp_path / "personal", tmp_path / "team"
    original, asset = legacy(src)
    info = inspect(src)
    assert info["versions"] == 2 and info["pages"] == len(original["pages"]) and info["existing_password"]
    assert migrate(src, dst)["verified"]
    assert not (dst / "vault.key").exists()
    assert inspect(src) == info and Store(src).current() == 2
    site = Site(dst, origin=ORIGIN)
    app = app_for(site)
    with connect(app) as c:
        cfg = c.get("/mode.json").json()
        assert cfg["claim"] and cfg["hasPassword"]
        post(c, "setup", 409, username="sample", password=PW)
        post(c, "claim", 401, username="sample", password="incorrect password")
        post(c, "claim", username="sample", password=PW)
        post(c, "claim", 409, username="other", password=PW)
        a = post(c, "sync")
        assert a["doc"] == original
        assert c.get("/api/assets/" + asset).content == b"demo media"
        pid = original["home"]
        assert len(post(c, "history", page=pid)["history"]) == 2
        assert post(c, "history", page=pid, rev=1)["history"]["title"] != "改过的标题"
        assert post(c, "discussion", page=pid)["items"][0]["body"] == "旧评论"
        m = add(app, c, "other")
        assert pid not in str(post(m, "sync"))
        assert m.get("/api/assets/" + asset).status_code == 404
        p = a["doc"]["pages"][pid]
        p["blocks"].pop()
        commit(c, a, {pid: p})
        assert c.head("/api/assets/" + asset).status_code == 200
        post(c, "logout")
        post(c, "login", username="sample", password=PW)
        assert pid in post(c, "sync")["doc"]["pages"]


def test_corrupted_backup_aborts_before_new_directory(tmp_path):
    src, dst = tmp_path / "v1", tmp_path / "v2"
    _, asset = legacy(src, False)
    with pytest.raises(Problem):
        migrate(src, dst)
    assert not dst.exists()
    migrate(src, dst, allow_unclaimed=True)
    with pytest.raises(Problem):
        migrate(src, dst, allow_unclaimed=True)
    with connect(app_for(Site(dst, origin=ORIGIN))) as c:
        assert not c.get("/mode.json").json()["hasPassword"]
        post(c, "claim", username="test", password=PW)
    file = next((src / "videos").glob(asset + ".*"))
    file.write_bytes(b"wrong data")
    out = tmp_path / "corrupt"
    with pytest.raises(ValueError):
        migrate(src, out, allow_unclaimed=True)
    assert not out.exists()


def test_team_backup_is_independent_and_revokes_capabilities(server, tmp_path):
    app, c, site = server
    site.mock = Fake()
    a = post(c, "sync")
    pid = a["doc"]["home"]
    post(c, "invite", kind="member")
    post(c, "api-create", name="test", write=True)
    post(c, "link", page=pid, role=4)
    resp = c.post(
        "/api/ai",
        json=dict(action="provider", base="https://studio.example/v1", secret="demo-writing", name="demo"),
    )
    assert resp.status_code == 200
    out = tmp_path / "backup"
    restored = tmp_path / "restored"
    assert copy_site(site.root, out)["vault_required"]
    assert not (out / "vault.key").exists()
    with pytest.raises(Problem):
        Site(out, origin=ORIGIN)
    with pytest.raises(Problem):
        copy_site(out, restored, restore=True)
    assert not restored.exists()
    copy_site(out, restored, restore=True, vault=site.keyfile)
    restored_site = Site(restored, origin=ORIGIN)
    with restored_site.db() as db:
        for table in ["links", "invites", "sessions", "apikeys"]:
            assert not db.execute("SELECT 1 FROM " + table).fetchone()
        assert (
            restored_site.open(db.execute("SELECT secret FROM providers").fetchone()[0]) == "demo-writing"
        )
    with connect(app_for(restored_site)) as test:
        post(test, "login", username="owner", password=PW)
        assert post(test, "sync")["doc"] == a["doc"]
    assert post(c, "sharing", page=pid)["public"]
    assert post(c, "members")["invites"]
