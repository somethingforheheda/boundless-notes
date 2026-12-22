"""Account-local portrait recipes, guest consistency and shared-page data boundaries."""

import base64
import struct
import zlib

import pytest
from conftest import ORIGIN, PW, add, connect, post, public

from team.portraits import RGB_BYTES, SIZE

ONE = "a1:010001010050"
TWO = "b1:35b7344548b1"


@pytest.mark.parametrize("style", list("abcd"))
def test_editable_recipe_across_devices_and_initials(server, style):
    app, c, _ = server
    snap = post(c, "sync")
    recipe = style + TWO[1:]
    assert post(c, "portrait-save", portrait=recipe, previous="")["portrait"] == recipe
    u = post(c, "me")["user"]
    assert u["portrait"] == recipe
    assert post(c, "members")["people"][0]["portrait"] == recipe
    with connect(app) as other:
        post(other, "login", username="owner", password=PW)
        assert post(other, "me")["user"] == u
        post(other, "portrait-save", 409, portrait=ONE, previous="")
        post(other, "portrait-save", portrait="", previous=recipe)
    assert not post(c, "me")["user"].get("portrait")
    current = post(c, "sync")
    assert current["rev"] == snap["rev"] and current["access"] == snap["access"]
    assert current["doc"] == snap["doc"]


def test_visitor_matches_in_comments_and_presence_without_exporting_real_account_photo(server):
    app, c, _ = server
    pid = post(c, "sync")["doc"]["home"]
    post(c, "portrait-save", previous="", portrait=ONE)
    owner = post(c, "me")["user"]
    g, path, guest = public(app, c, pid)
    visitor = guest["user"]
    look = visitor["portrait"]
    assert look[0] == "g" and len(look) == 9 and 0 <= int(look[1:], 16) < 2**32
    assert ONE not in str(guest) and "people" in guest and not guest["people"]
    post(g, "nickname", path=path, name="春雨")
    assert g.get(path + "/").status_code == 200
    assert post(g, "me", path=path)["user"]["portrait"] == look
    post(g, "portrait-save", 403, path, previous=look, portrait=TWO)
    post(g, "comment", path=path, page=pid, body="test discussion")
    entry = post(c, "discussion", page=pid)["items"][0]
    assert entry["portrait"] == look
    post(c, "comment", page=pid, body="owner response", parent=entry["id"])
    thread = post(g, "discussion", path=path, page=pid)["items"]
    assert thread[0]["portrait"] == look
    assert thread[1]["portrait"] == "collaborator"
    assert ONE not in str(thread) and owner["id"] not in str(thread)
    with c.websocket_connect("/live", headers={"origin": ORIGIN}) as actor:
        actor.send_json(dict(page=pid, user=owner["id"]))
        assert actor.receive_json()["presence"][0]["portrait"] == ONE
        with g.websocket_connect(path + "/live", headers={"origin": ORIGIN}) as anon:
            anon.send_json(dict(page=pid, user=visitor["id"]))
            data = anon.receive_json()
            assert {p["portrait"] for p in data["presence"]} == {look, "collaborator"}
            assert ONE not in str(data) and owner["id"] not in str(data)


def test_portrait_validation_and_isolation(server):
    app, c, _ = server
    m = add(app, c, "second")
    for bad in ["<svg/>", "http://invalid", "g10", "x" + ONE[1:], ONE[:-1], "a1:abababababab", None, ["a"]]:
        post(c, "portrait-save", 422, portrait=bad, previous="")
    post(c, "portrait-save", 403, portrait=TWO, previous="", user=post(m, "me")["user"]["id"])
    post(m, "portrait-save", portrait=ONE, previous="")
    assert not post(c, "me")["user"].get("portrait")
    assert post(m, "me")["user"]["portrait"] == ONE


def test_upload_saves_only_reencoded_pixels_and_removing_photo_deletes_its_blob(server):
    app, c, site = server
    pid = post(c, "sync")["doc"]["home"]
    u = post(c, "me")["user"]
    g, path, _ = public(app, c, pid)
    post(c, "portrait-save", 422, previous="", portrait="photo", pixels="bad")
    pixels = bytes([72, 115, 223]) * (RGB_BYTES // 3)
    card = post(c, "portrait-save", previous="", portrait="photo", pixels=base64.b64encode(pixels).decode())
    body = {"portrait": card["portrait"], "user": u["id"]}
    data = post(c, "portrait-photo", **body)
    png = base64.b64decode(data["png"])
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack(">II", png[16:24]) == (SIZE, SIZE)
    assert zlib.decompress(png[41:]) == (b"\0" + pixels[: SIZE * 3]) * SIZE
    post(g, "portrait-photo", 403, path, **body)
    assert card["portrait"] not in str(post(g, "sync", path=path))
    guest = add(app, c, "invited", "guest", pid, 2)
    post(guest, "portrait-photo", 403, **body)
    assert post(guest, "portrait-photo", page=pid, **body) == data
    post(c, "portrait-save", previous=card["portrait"], portrait=TWO)
    post(c, "portrait-photo", 403, **body)
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM portrait_images").fetchone()


def test_live_picture_changes_immediately_for_member_but_stays_masked_for_visitor(server):
    app, c, _ = server
    pid = post(c, "sync")["doc"]["home"]
    owner = post(c, "me")["user"]["id"]
    member = add(app, c, "observer", "guest", pid, 2)
    viewer = post(member, "me")["user"]["id"]
    g, path, guest = public(app, c, pid)
    with (
        c.websocket_connect("/live", headers={"origin": ORIGIN}) as owner_tab,
        member.websocket_connect("/live", headers={"origin": ORIGIN}) as observer,
        g.websocket_connect(path + "/live", headers={"origin": ORIGIN}) as anon,
    ):
        for ws, account in [(owner_tab, owner), (observer, viewer), (anon, guest["user"]["id"])]:
            ws.send_json(dict(page=pid, user=account))
            assert ws.receive_json()["presence"]

        def update(ws):
            for _ in range(5):
                data = ws.receive_json()
                if "portraits" in data["events"]:
                    return data
            raise AssertionError("Expected picture invalidation")

        for previous, new in [("", ONE), (ONE, TWO), (TWO, "")]:
            assert post(c, "portrait-save", previous=previous, portrait=new) == {"portrait": new}
            members = update(observer)["presence"]
            assert next(x["portrait"] for x in members if x["id"] == owner) == new
            redacted = update(anon)
            assert all(
                p["portrait"] == "collaborator"
                for p in redacted["presence"]
                if p["id"] != guest["user"]["id"]
            )
            assert ONE not in str(redacted) and TWO not in str(redacted)
            assert owner not in str(redacted)
