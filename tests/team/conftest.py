import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import pytest
from starlette.testclient import TestClient

from lab.fake_provider import Fake
from team.core import Site
from team.http import app_for

ORIGIN = "http://testserver"
PW = "sample-only-local"


def connect(app):
    return TestClient(app, headers={"Origin": ORIGIN, "X-Boundless": "1"})


def post(c, act, status=200, path="", **kw):
    r = c.post(path + "/api/team", json=dict(action=act, **kw))
    assert r.status_code == status, (r.status_code, act, r.text[:400])
    return r.json()


def add(app, owner, username, kind="member", page="", role=2):
    code = post(owner, "invite", kind=kind, page=page, role=role)["code"]
    c = connect(app)
    post(c, "join", username=username, name=username, password=PW, invite=code)
    return c


def commit(c, state, pages=None, dbs=None, status=200, path="", **delta):
    if pages is not None:
        delta["pages"] = pages
    if dbs is not None:
        delta["dbs"] = dbs
    return post(
        c,
        "commit",
        status,
        path,
        delta=delta,
        versions=state["versions"],
        since=state["rev"],
        access=state["access"],
    )


@pytest.fixture
def server(tmp_path):
    site = Site(tmp_path / "team", origin=ORIGIN, lab=True)
    app = app_for(site)
    with connect(app) as owner:
        post(owner, "setup", username="owner", password=PW)
        yield app, owner, site


def public(app, c, pid, **settings):
    post(c, "link", page=pid, role=4, **settings)
    path = "/s/" + post(c, "sharing", page=pid)["public"]["code"]
    g = connect(app)
    assert g.get(path + "/").status_code == 200
    return g, path, post(g, "sync", path=path)


def request(c, action, status=200, **data):
    r = c.post("/api/ai", json={"action": action, **data})
    assert r.status_code == status, (r.status_code, r.text[:480])
    return (
        [json.loads(line) for line in r.text.splitlines()]
        if "ndjson" in r.headers.get("Content-Type", "")
        else r.json()
    )


@pytest.fixture
def models(server):
    app, c, site = server
    site.mock = Fake()
    cfg = dict(
        name="fake",
        base="https://provider.example/v1",
        secret="demo-writing",
        models=["quill"],
        defaults={"chat": {"model": "quill"}, "agent": {"model": "quill"}, "audio": {"model": "whisper"}},
    )
    result = request(c, "provider", **cfg)
    return app, c, site, result["providers"][0]["id"]
