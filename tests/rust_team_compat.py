"""Run HTTP-level Python contract tests against a real loopback Rust process.

The existing Python fixture creates an empty team workspace. Tests are free to
seed or inspect that SQLite database using the previous backend. No production
data, live account, model, OAuth service or external HTTP connection is used.
"""

from __future__ import annotations

import contextlib
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
import starlette.testclient
from starlette.websockets import WebSocketDisconnect
from websockets.exceptions import ConnectionClosed, InvalidStatus
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[1]
EXE = Path(os.environ.get("BOUNDLESS_TEAM_BIN", ROOT / "rust/target/release/boundless-team")).resolve()
SERVERS = {}
CLIENTS = []
ORIGIN = "http://testserver"


def listen_port():
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        return server.getsockname()[1]


def start(app):
    root = app.state.site.root
    if root not in SERVERS:
        port = listen_port()
        proc = subprocess.Popen(
            [
                str(EXE),
                "--root",
                str(ROOT),
                "--lab",
                "--port",
                str(port),
                "--origin",
                ORIGIN,
                "--data",
                str(root),
                *(["--ai-python", sys.executable] if os.environ.get("BOUNDLESS_TEST_AI") == "1" else []),
            ],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
        )
        SERVERS[root] = (port, proc)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                raise RuntimeError("Rust team process exited before startup")
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.015)
        else:
            raise RuntimeError("Rust team startup timeout")
    return SERVERS[root][0]


class Wire:
    def __init__(self, ws):
        self.ws = ws

    def send_json(self, value):
        self.ws.send(json.dumps(value, ensure_ascii=False))

    def receive_json(self):
        try:
            return json.loads(self.ws.recv(timeout=5))
        except ConnectionClosed as exc:
            raise WebSocketDisconnect(4403) from exc


class Native(httpx.Client):
    __test__ = False

    def __init__(self, app, base_url=ORIGIN, headers=None, **kwargs):
        assert base_url == ORIGIN
        self.port = start(app)
        super().__init__(
            base_url=f"http://127.0.0.1:{self.port}",
            headers={"Host": "testserver", **(headers or {})},
            follow_redirects=kwargs.get("follow_redirects", True),
            timeout=30,
            trust_env=False,
            event_hooks={"response": [self.check_service]},
        )
        CLIENTS.append(self)

    @staticmethod
    def check_service(response):
        assert response.headers.get("x-boundless-engine") == "rust"

    @contextlib.contextmanager
    def websocket_connect(self, url, headers=None, **kwargs):
        cookie = self.build_request("GET", url).headers.get("cookie", "")
        addr = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        try:
            with connect(
                "ws://testserver" + url,
                sock=addr,
                proxy=None,
                origin=(headers or {}).get("origin", ORIGIN),
                additional_headers={"Cookie": cookie},
                close_timeout=1,
            ) as ws:
                yield Wire(ws)
        except InvalidStatus as exc:
            raise WebSocketDisconnect(4403) from exc
        finally:
            addr.close()


def clean():
    for client in CLIENTS:
        client.close()
    CLIENTS.clear()
    for _, proc in SERVERS.values():
        proc.terminate()
        try:
            proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
    SERVERS.clear()


class NativeTransport:
    @staticmethod
    def pytest_runtest_teardown(item, nextitem):
        clean()


if __name__ == "__main__":
    os.chdir(ROOT)
    # Import only the project test plugin. The HTTP driver already owns the event loop.
    os.environ["PYTEST_DISABLE_PLUGIN_AUTOLOAD"] = "1"
    sys.path.insert(0, str(ROOT))
    starlette.testclient.TestClient = Native
    # Python clock monkeypatches, ASGI-internal objects and Codex CLI tests
    # require the dedicated integration scenarios instead of this adapter.
    omit = [
        "test_active_collaborator_blocks_conflicting_edits",
        "test_proxy_origin_is_optional_and_browser_auth_remains_separate",
        "test_revocation_and_expiration",
        "test_expired_pending_grants_removed_without_affecting_active_users",
        "test_codex_mcp_login",
        "test_iter6_nested_span_merge_revise_and_safe_view_chart_value",
        "test_remove_tree_keeps_referenced_pages_and_database_records",
    ]
    suites = [
        "workspace",
        "policies",
        "workspaces",
        "live",
        "portraits",
        "oauth",
        "remote_mcp",
        "tool_policy",
    ]
    # These cases exercise the public AI contract without replacing any
    # objects in the Python process. Injected model mocks are tested in ASGI.
    selected = sys.argv[1:]
    if selected == ["--ai"]:
        os.environ["BOUNDLESS_TEST_AI"] = "1"
        selected = [
            "tests/team/rust_wire.py",
            "tests/team/test_maintenance.py",
            "tests/team/test_ai.py::test_agent_plan",
            "tests/team/test_ai.py::test_plan_outdated",
            "tests/team/test_ai.py::test_plan_undo",
            "tests/team/test_ai.py::test_plan_undo_cannot_overwrite_a_later_edit",
            "tests/team/test_ai.py::test_select_independent_records_and_confirm_audience",
            "tests/team/test_ai.py::test_new_provider_group_resets_old_models_and_pauses_tasks",
            "tests/team/test_ai.py::test_chat_review_defaults_private_undo_and_replay",
            "tests/team/test_ai.py::test_no_automatic_edits_without_explicit_private_scope",
            "tests/team/test_ai.py::test_dashboard_stream_is_a_preview_until_accepted",
            "tests/team/test_ai.py::test_avatar_and_profile_for_shared_agent",
            "tests/team/test_ai.py::test_real_step_metadata_and_private_search",
            "tests/team/test_ai.py::test_review_existing_text_and_trash_are_always_manual",
            "tests/team/test_ai.py::test_review_private_database_write_and_shared_record",
            "tests/team/test_ai.py::test_review_invite_and_readonly_guest_do_not_auto_execute",
            "tests/team/test_ai.py::test_only_plain_private_additions_are_eligible",
            "tests/team/test_ai.py::test_history_remembers_readonly_but_not_automatic_permission",
            "tests/team/test_ai.py::test_responses_readonly_and_no_shared_autowrite",
            "tests/team/test_ai.py::test_layout_tool_cannot_rewrite_content_or_escape_scope",
            "tests/team/test_ai.py::test_selection_is_a_write_boundary_even_for_other_attached_pages_and_replace_all",
            "tests/team/test_ai.py::test_site_icon_is_served_to_logged_out_visitors_without_note_access",
            "tests/team/test_ai.py::test_wave18_ai_prefs_validation_review_result_and_automation_mentions",
            "tests/team/test_ai.py::test_wave19_ai_native_charts_page_design_and_shared_agents_guards",
            "tests/team/test_shared_agents.py::test_member_write_rechecks_approval_and_tracks_outcome",
            "tests/team/test_shared_agents.py::test_schedule_and_event_coexist_but_only_charge_the_owner",
            "tests/team/test_shared_agents.py::test_copied_site_clears_live_approvals",
            "tests/team/test_chat_trace.py::test_same_id_across_modes_private_lookup_and_deletion",
            "tests/team/test_chat_trace.py::test_rejected_or_guessed_thread_is_not_a_credential",
            "tests/team/test_chat_trace.py::test_unsaved_writing_creates_no_diagnostic_traces",
            "tests/team/test_ai.py::test_model_visibility",
            "tests/team/test_ai.py::test_job_uses_own_authorized_pages_and_can_pause",
            "tests/team/test_ai.py::test_sources_only",
        ]
    try:
        sys.exit(
            pytest.main(
                [
                    "-q",
                    "-p",
                    "pytest_asyncio.plugin",
                    "--tb=short",
                    *(
                        selected
                        if selected
                        else [
                            "-k",
                            "not (" + " or ".join(omit) + ")",
                            *["tests/team/test_" + s + ".py" for s in suites],
                        ]
                    ),
                ],
                plugins=[NativeTransport()],
            )
        )
    finally:
        clean()
