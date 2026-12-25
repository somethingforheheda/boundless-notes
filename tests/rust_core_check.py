#!/usr/bin/env python3
"""End-to-end parity, interoperability, streaming media, web-access gate, live hot-backup &
isolated restore, tools API, two-phase immutable AI proposals, and empty-dir distribution
verification for `rust/boundless-core` against Python `server.py`.
"""
import hashlib
import http.client
import http.server
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUST_BIN = ROOT / 'rust' / 'target' / 'release' / 'boundless-core'


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def http_req(host, port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection(host, port, timeout=20)
    try:
        hdrs = {'Host': f'{host}:{port}', 'X-Boundless': '1', 'Accept-Encoding': 'identity'}
        if headers:
            hdrs.update(headers)
        conn.request(method, path, body=body, headers=hdrs)
        resp = conn.getresponse()
        return resp.status, dict(resp.getheaders()), resp.read()
    finally:
        conn.close()


def wait_ready(port, proc):
    deadline = time.perf_counter() + 12.0
    while time.perf_counter() < deadline:
        if proc.poll() is not None:
            out, err = proc.communicate()
            raise RuntimeError(f'server exited ({proc.returncode}): {out.decode()} {err.decode()}')
        try:
            st, _, _ = http_req('127.0.0.1', port, 'GET', '/mode.json')
            if st == 200:
                return
        except Exception:
            time.sleep(0.02)
    raise RuntimeError(f'timeout waiting for port {port}')


def sample_rss_mb(pid):
    try:
        out = subprocess.check_output(['ps', '-o', 'rss=', '-p', str(pid)], text=True).strip()
        return round(int(out) / 1024.0, 2) if out else 0.0
    except Exception:
        return 0.0


def dir_size_bytes(path: Path) -> int:
    total = 0
    for p in path.rglob('*'):
        if p.is_file():
            total += p.stat().st_size
    return total


def make_doc():
    now = int(time.time() * 1000)
    return {
        'schema': 1,
        'name': 'Stage-A Parity Workspace',
        'home': 'p_public',
        'favorites': ['p_public'],
        'pages': {
            'p_public': {
                'id': 'p_public',
                'title': 'Public Page',
                'parent': None,
                'created': now,
                'updated': now,
                'props': {},
                'blocks': [
                    {'id': 'b1', 'type': 'text', 'html': 'Original block 1'},
                    {'id': 'b2', 'type': 'text', 'html': 'Original block 2'},
                ],
            },
            'p_secret': {
                'id': 'p_secret',
                'title': 'Secret Page',
                'parent': None,
                'created': now,
                'updated': now,
                'props': {},
                'blocks': [{'id': 'b_sec', 'type': 'text', 'html': 'Confidential data'}],
            },
        },
        'dbs': {
            'db_tasks': {
                'id': 'db_tasks',
                'title': 'Tasks',
                'page': 'p_public',
                'seq': 0,
                'order': [],
                'templates': [],
                'columns': [
                    {'id': 'title', 'type': 'title', 'name': 'Title', 'options': []},
                    {'id': 'c_status', 'type': 'status', 'name': 'Status', 'options': [{'name': 'Done', 'color': 'green'}]},
                    {'id': 'c_qty', 'type': 'number', 'name': 'Qty', 'options': []},
                ],
            }
        },
    }


def start_mock_ai(port, observed):
    nondet_calls = {'count': 0}

    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            n = int(self.headers.get('Content-Length', '0'))
            body = json.loads(self.rfile.read(n))
            observed.append(body)
            prompt = body.get('prompt', '')
            if 'ESCAPE' in prompt:
                resp = {
                    'reply': 'unauthorized',
                    'page_patches': {
                        'p_secret': {
                            'id': 'p_secret', 'title': 'HACKED', 'parent': None,
                            'created': 1, 'updated': 2, 'props': {}, 'blocks': [],
                        }
                    },
                }
            elif 'NONDET' in prompt:
                nondet_calls['count'] += 1
                p = json.loads(json.dumps(body['scoped_pages']['p_public']))
                if nondet_calls['count'] == 1:
                    p['blocks'][0]['html'] = 'Proposal A exact content'
                    resp = {'reply': 'Plan A', 'page_patches': {'p_public': p}}
                else:
                    p['blocks'][0]['html'] = 'Proposal B DIFFERENT content'
                    resp = {'reply': 'Plan B', 'page_patches': {'p_public': p}}
            elif 'EDIT_B1' in prompt:
                p = json.loads(json.dumps(body['scoped_pages']['p_public']))
                for blk in p['blocks']:
                    if blk['id'] == 'b1':
                        blk['html'] = 'AI edited block 1'
                resp = {'reply': 'Edited b1 only', 'page_patches': {'p_public': p}}
            else:
                p = json.loads(json.dumps(body['scoped_pages']['p_public']))
                p['title'] = 'AI Polished Title'
                resp = {'reply': 'Polished', 'page_patches': {'p_public': p}}

            raw = json.dumps(resp).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    if not RUST_BIN.is_file():
        raise SystemExit(
            f'Build rust binary first: cd rust && cargo build --release -p boundless-core (missing {RUST_BIN})'
        )

    tmp = Path(tempfile.mkdtemp(prefix='boundless-stage-a-'))
    data_dir = tmp / 'data'
    data_dir.mkdir()
    web_host = 'notes.example.org'
    password = secrets.token_urlsafe(20)
    try:
        # 1. Start Rust Core with --web-host password gate (AI OFF)
        p_local = free_port()
        p_web = free_port()
        rs = subprocess.Popen(
            [
                str(RUST_BIN), 'private',
                '--port', str(p_local),
                '--web-host', web_host,
                '--web-port', str(p_web),
                '--data', str(data_dir),
                '--web', str(ROOT / 'public'),
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        bk_dir = tmp / 'rust-live-backup'
        live_writes = 0
        try:
            wait_ready(p_local, rs)
            idle_rss = sample_rss_mb(rs.pid)

            # 1a. Security checks: locked by default on web port, host/proto guard, setup on loopback only
            st, _, body = http_req('127.0.0.1', p_web, 'GET', '/', headers={'Host': web_host, 'X-Forwarded-Proto': 'https'})
            assert st == 200 and b'data-mode="pending"' in body
            st, _, _ = http_req('127.0.0.1', p_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https'})
            assert st == 401
            st, _, _ = http_req('127.0.0.1', p_web, 'GET', '/', headers={'Host': 'evil.example', 'X-Forwarded-Proto': 'https'})
            assert st == 403
            st, _, _ = http_req('127.0.0.1', p_web, 'GET', '/', headers={'Host': web_host, 'X-Forwarded-Proto': 'http'})
            assert st == 403
            st, _, _ = http_req('127.0.0.1', p_local, 'GET', '/api/state', headers={'Host': 'evil.example'})
            assert st == 403

            # Setup owner password via loopback /setup
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/setup',
                json.dumps({'password': 'short'}).encode(),
                {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{p_local}'},
            )
            assert st == 400
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/setup',
                json.dumps({'password': password}).encode(),
                {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{p_local}'},
            )
            assert st == 201
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/setup',
                json.dumps({'password': password}).encode(),
                {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{p_local}'},
            )
            assert st == 409

            # Login on web port
            web_hdrs = {'Host': web_host, 'X-Forwarded-Proto': 'https', 'Origin': f'https://{web_host}', 'Content-Type': 'application/json'}
            st, _, _ = http_req('127.0.0.1', p_web, 'POST', '/login', json.dumps({'password': 'wrong-password-123'}).encode(), web_hdrs)
            assert st == 401
            st, hdrs, _ = http_req('127.0.0.1', p_web, 'POST', '/login', json.dumps({'password': password, 'remember': True}).encode(), web_hdrs)
            assert st == 200
            set_cookie = hdrs.get('Set-Cookie') or hdrs.get('set-cookie') or ''
            assert '__Host-inkstone=' in set_cookie and 'HttpOnly' in set_cookie and 'Secure' in set_cookie
            cookie = set_cookie.split(';')[0]

            st, _, raw = http_req('127.0.0.1', p_web, 'GET', '/mode.json', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and json.loads(raw)['authenticated'] is True

            # 1b. Workspace init + Tools API + Idempotency receipts + Unified formula edge cases
            st, _, raw = http_req(
                '127.0.0.1', p_local, 'PUT', '/api/state',
                json.dumps({'base': 0, 'doc': make_doc(), 'label': 'init'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 1

            st, _, raw = http_req('127.0.0.1', p_local, 'GET', '/api/v1/info')
            info = json.loads(raw)
            assert st == 200 and info['revision'] == 1 and info['pages'] == 2 and info['databases'] == 1

            req_id = 'req-idemp-1'
            cr_body = json.dumps({
                'database_id': 'db_tasks', 'title': 'Rust Task 1',
                'properties': {'Status': 'Done', 'Qty': 15},
                'request_id': req_id,
            }).encode()
            st, _, raw1 = http_req('127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record', cr_body, {'Content-Type': 'application/json'})
            r1 = json.loads(raw1)
            assert st == 200 and r1['revision'] == 2
            st, _, raw2 = http_req('127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record', cr_body, {'Content-Type': 'application/json'})
            assert st == 200 and json.loads(raw2) == r1
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record',
                json.dumps({'database_id': 'db_tasks', 'title': 'Different', 'request_id': req_id}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 409

            st, _, raw = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/query_database',
                json.dumps({'database_id': 'db_tasks', 'where': {'Status': 'Done'}}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['total'] == 1

            formula_checks = [
                ('round(prop("Qty") * 12.5, 2)', {'Qty': 15}, True, 187.5),
                ('length(split("🐱",""))', {}, True, 1),
                ('replaceAll("🐱","","x")', {}, True, 'x🐱x'),
                ('trim("\ufeffabc")', {}, True, 'abc'),
                ('format(0.0000001)', {}, True, '1e-7'),
                ('toNumber("0x10")', {}, True, 16),
                ('parseDate("2026-02-30")', {}, False, None),
            ]
            for expr, props, expect_ok, expect_val in formula_checks:
                st, _, raw = http_req(
                    '127.0.0.1', p_local, 'POST', '/api/v1/tools/eval_formula',
                    json.dumps({'source': expr, 'props': props}).encode(),
                    {'Content-Type': 'application/json'},
                )
                res = json.loads(raw)
                assert st == 200 and res['ok'] is expect_ok, f'Formula {expr} failed: {res}'
                if expect_ok:
                    assert res['value'] == expect_val, f'Formula {expr}: expected {expect_val}, got {res}'

            # Guarded tool enforces if_revision
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/update_page',
                json.dumps({'page_id': 'p_public', 'title': 'Stale', 'if_revision': 1}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 409

            # 1c. True Streaming 16 MiB Upload & Range 206 Download
            big_blob = os.urandom(16 * 1024 * 1024 + 77)
            big_sha = hashlib.sha256(big_blob).hexdigest()
            st, _, raw = http_req('127.0.0.1', p_local, 'POST', '/api/assets', big_blob, {'Content-Type': 'video/mp4'})
            assert st == 201 and json.loads(raw)['id'] == big_sha
            post_upload_rss = sample_rss_mb(rs.pid)

            st, _, got = http_req('127.0.0.1', p_local, 'GET', f'/api/assets/{big_sha}', headers={'Range': 'bytes=4096-8191'})
            assert st == 206 and got == big_blob[4096:8192]
            st, _, got_full = http_req('127.0.0.1', p_local, 'GET', f'/api/assets/{big_sha}')
            assert st == 200 and hashlib.sha256(got_full).hexdigest() == big_sha
            post_dl_rss = sample_rss_mb(rs.pid)

            # 1d. AI disabled returns 503
            st, _, raw = http_req(
                '127.0.0.1', p_local, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'test', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 503 and json.loads(raw)['code'] == 'ai_disabled'

            # 1e. Logout revokes session
            st, _, _ = http_req('127.0.0.1', p_web, 'POST', '/logout', b'{}', {**web_hdrs, 'Cookie': cookie})
            assert st == 200
            st, _, _ = http_req('127.0.0.1', p_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 401

            # 2. LIVE Hot-Backup UNDER ACTIVE WRITES (server still running!)
            stop_writer = threading.Event()
            writer_errors = []

            def background_writer():
                nonlocal live_writes
                while not stop_writer.is_set() and live_writes < 25:
                    try:
                        st_r, _, raw_r = http_req('127.0.0.1', p_local, 'GET', '/api/state')
                        assert st_r == 200
                        st_obj = json.loads(raw_r)
                        cur_rev = st_obj['rev']
                        p_pub = dict(st_obj['doc']['pages']['p_public'])
                        p_pub['title'] = f'Live Write {live_writes + 1}'
                        st_w, _, _ = http_req(
                            '127.0.0.1', p_local, 'PUT', '/api/state',
                            json.dumps({'base': cur_rev, 'delta': {'pages': {'p_public': p_pub}}, 'label': 'live-write'}).encode(),
                            {'Content-Type': 'application/json'},
                        )
                        if st_w == 200:
                            live_writes += 1
                    except Exception as exc:
                        writer_errors.append(str(exc))
                        break

            wt = threading.Thread(target=background_writer)
            wt.start()
            time.sleep(0.05)
            bk_info = json.loads(
                subprocess.check_output(
                    [str(RUST_BIN), 'backup', '--data', str(data_dir), '--out', str(bk_dir)],
                    text=True,
                )
            )
            stop_writer.set()
            wt.join(timeout=5)
            assert not writer_errors, f'background writer failed: {writer_errors}'
            assert live_writes >= 1, f'expected active writes during backup, got {live_writes}'
            assert bk_info['versions'] >= 2 and bk_info['files'] == 1
            assert bk_info['web_access_backed_up'] is True
        finally:
            rs.terminate()
            rs.wait(timeout=5)

        # 2b. DELETE ORIGINAL DATA DIR COMPLETELY — verify isolated restore from backup ALONE!
        shutil.rmtree(data_dir)
        assert not data_dir.exists()

        # Verify Python server.py restores versions, 16 MiB attachment, AND web-access login from bk_dir ALONE!
        py_local = free_port()
        py_web = free_port()
        py = subprocess.Popen(
            [
                sys.executable, str(ROOT / 'server.py'), 'private',
                '--port', str(py_local),
                '--web-host', web_host,
                '--web-port', str(py_web),
                '--data', str(bk_dir),
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(py_local, py)
            web_hdrs = {'Host': web_host, 'X-Forwarded-Proto': 'https', 'Origin': f'https://{web_host}', 'Content-Type': 'application/json'}
            st, _, _ = http_req('127.0.0.1', py_web, 'POST', '/login', json.dumps({'password': 'wrong-password-123'}).encode(), web_hdrs)
            assert st == 401
            st, hdrs, _ = http_req('127.0.0.1', py_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200, f'Python failed to verify restored backup password: {st}'
            cookie = (hdrs.get('Set-Cookie') or hdrs.get('set-cookie')).split(';')[0]
            st, _, raw = http_req('127.0.0.1', py_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            restored_state = json.loads(raw)
            assert st == 200 and restored_state['rev'] == bk_info['versions']
            st, _, rng = http_req('127.0.0.1', py_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie, 'Range': 'bytes=0-127'})
            assert st == 206 and rng == big_blob[:128]
            st, _, full_restored = http_req('127.0.0.1', py_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and hashlib.sha256(full_restored).hexdigest() == big_sha
        finally:
            py.terminate()
            py.wait(timeout=5)

        # Verify Rust boundless-core ALSO restores cleanly from bk_dir ALONE (including login)!
        rs_restore_local = free_port()
        rs_restore_web = free_port()
        rs_restored = subprocess.Popen(
            [
                str(RUST_BIN), 'private',
                '--port', str(rs_restore_local),
                '--web-host', web_host,
                '--web-port', str(rs_restore_web),
                '--data', str(bk_dir),
                '--web', str(ROOT / 'public'),
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(rs_restore_local, rs_restored)
            web_hdrs = {'Host': web_host, 'X-Forwarded-Proto': 'https', 'Origin': f'https://{web_host}', 'Content-Type': 'application/json'}
            st, hdrs, _ = http_req('127.0.0.1', rs_restore_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200
            cookie = (hdrs.get('Set-Cookie') or hdrs.get('set-cookie')).split(';')[0]
            st, _, raw = http_req('127.0.0.1', rs_restore_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and json.loads(raw)['rev'] == bk_info['versions']
        finally:
            rs_restored.terminate()
            rs_restored.wait(timeout=5)

        # 3. Two-Phase Immutable AI Proposals (all 5 acceptance scenarios)
        ai_data_dir = tmp / 'ai-data'
        ai_data_dir.mkdir()
        ai_port = free_port()
        observed = []
        ai_srv = start_mock_ai(ai_port, observed)
        rs2_port = free_port()
        rs2 = subprocess.Popen(
            [
                str(RUST_BIN), 'private', '--port', str(rs2_port),
                '--data', str(ai_data_dir), '--web', str(ROOT / 'public'),
                '--ai-url', f'http://127.0.0.1:{ai_port}/propose',
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(rs2_port, rs2)
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 0, 'doc': make_doc(), 'label': 'ai-init'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 1

            # 3a. Guardrails: direct apply=true rejected; out-of-scope ESCAPE rejected 422
            st, _, _ = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'NONDET', 'scope_page_ids': ['p_public'], 'apply': True}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 400
            st, _, _ = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'ESCAPE', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 422
            assert list(observed[-1]['scoped_pages'].keys()) == ['p_public']

            # 3b. Scenario 1: Model returns A on call #1 and B on call #2 -> propose + apply commits EXACT A without re-calling model!
            calls_before = len(observed)
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'NONDET', 'scope_page_ids': ['p_public'], 'actor': 'alice'}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop1 = json.loads(raw)
            assert st == 200 and prop1['applied'] is False and prop1['proposal_id'].startswith('prop_')
            assert prop1['page_patches']['p_public']['blocks'][0]['html'] == 'Proposal A exact content'
            assert len(observed) == calls_before + 1
            # Confirm DB rev has NOT changed during preview
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 1

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop1['proposal_id']}/apply",
                json.dumps({'actor': 'alice', 'current_scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            res_apply1 = json.loads(raw)
            assert st == 200 and res_apply1['applied'] is True and res_apply1['already_applied'] is False and res_apply1['rev'] == 2
            # Model MUST NOT have been invoked a second time!
            assert len(observed) == calls_before + 1
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            state2 = json.loads(raw)
            assert state2['doc']['pages']['p_public']['blocks'][0]['html'] == 'Proposal A exact content'

            # 3c. Scenario 2: Repeat click confirm is idempotent (no duplicate revision, no 409)
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop1['proposal_id']}/apply",
                json.dumps({'actor': 'alice', 'current_scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            res_repeat = json.loads(raw)
            assert st == 200 and res_repeat['applied'] is True and res_repeat['already_applied'] is True and res_repeat['rev'] == 2
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 2

            # 3d. Scenario 3: Scope revoked or actor mismatch before confirm -> 403
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'EDIT_B1', 'scope_page_ids': ['p_public'], 'actor': 'alice'}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop_revoked = json.loads(raw)
            assert st == 200
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_revoked['proposal_id']}/apply",
                json.dumps({'actor': 'bob', 'current_scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 403 and json.loads(raw)['code'] == 'actor_mismatch'
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_revoked['proposal_id']}/apply",
                json.dumps({'actor': 'alice', 'current_scope_page_ids': []}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 403 and json.loads(raw)['code'] == 'scope_revoked'
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 2

            # 3e. Scenario 4: Concurrent edit on SAME block (b1) -> 409 block_conflict, user edit preserved!
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            cur_doc = json.loads(raw)['doc']
            p_same = json.loads(json.dumps(cur_doc['pages']['p_public']))
            p_same['blocks'][0]['html'] = 'User concurrent edit on b1'
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 2, 'delta': {'pages': {'p_public': p_same}}, 'label': 'user-b1'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 3

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_revoked['proposal_id']}/apply",
                json.dumps({'actor': 'alice', 'current_scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            conflict_res = json.loads(raw)
            assert st == 409 and conflict_res['code'] == 'block_conflict'
            assert 'b1' in conflict_res['conflicts'][0]['blocks']
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            assert json.loads(raw)['doc']['pages']['p_public']['blocks'][0]['html'] == 'User concurrent edit on b1'

            # 3f. Scenario 5: Concurrent edit on DIFFERENT block (b2 + new b3) -> 200 clean 3-way merge!
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'EDIT_B1', 'scope_page_ids': ['p_public'], 'actor': 'alice'}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop_parallel = json.loads(raw)
            assert st == 200

            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            p_diff = json.loads(json.dumps(json.loads(raw)['doc']['pages']['p_public']))
            p_diff['blocks'][1]['html'] = 'User concurrent edit on b2'
            p_diff['blocks'].append({'id': 'b3', 'type': 'text', 'html': 'User appended block 3'})
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 3, 'delta': {'pages': {'p_public': p_diff}}, 'label': 'user-b2-b3'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 4

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_parallel['proposal_id']}/apply",
                json.dumps({'actor': 'alice', 'current_scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            merge_res = json.loads(raw)
            assert st == 200 and merge_res['applied'] is True and merge_res['merged'] is True and merge_res['rev'] == 5
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            merged_blocks = {b['id']: b['html'] for b in json.loads(raw)['doc']['pages']['p_public']['blocks']}
            assert merged_blocks == {
                'b1': 'AI edited block 1',
                'b2': 'User concurrent edit on b2',
                'b3': 'User appended block 3',
            }, f'Unexpected merged blocks: {merged_blocks}'
        finally:
            rs2.terminate()
            rs2.wait(timeout=5)
            ai_srv.shutdown()

        # 4. Empty-Directory Standalone Distribution Verification (P2)
        dist_dir = tmp / 'standalone-dist'
        dist_dir.mkdir()
        shutil.copy2(RUST_BIN, dist_dir / 'boundless-core')
        shutil.copytree(ROOT / 'public', dist_dir / 'public')
        for fname in ('access.html', 'access.js'):
            shutil.copy2(ROOT / fname, dist_dir / fname)
        bin_bytes = (dist_dir / 'boundless-core').stat().st_size
        static_bytes = dir_size_bytes(dist_dir / 'public') + (dist_dir / 'access.html').stat().st_size + (dist_dir / 'access.js').stat().st_size
        total_dist_bytes = bin_bytes + static_bytes

        dist_local = free_port()
        dist_web = free_port()
        rs_dist = subprocess.Popen(
            [
                str(dist_dir / 'boundless-core'), 'private',
                '--port', str(dist_local),
                '--web-host', web_host,
                '--web-port', str(dist_web),
                '--data', str(dist_dir / 'data'),
                '--web', str(dist_dir / 'public'),
            ],
            cwd=str(dist_dir),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(dist_local, rs_dist)
            st, _, idx = http_req('127.0.0.1', dist_local, 'GET', '/')
            assert st == 200 and b'<html' in idx.lower()
            st, _, ajs = http_req('127.0.0.1', dist_web, 'GET', '/access.js', headers={'Host': web_host, 'X-Forwarded-Proto': 'https'})
            assert st == 200 and len(ajs) > 100
            st, _, panel = http_req('127.0.0.1', dist_web, 'GET', '/', headers={'Host': web_host, 'X-Forwarded-Proto': 'https'})
            assert st == 200 and b'data-mode="pending"' in panel
        finally:
            rs_dist.terminate()
            rs_dist.wait(timeout=5)

        print(json.dumps({
            'status': 'PASS',
            'distributionMB': {
                'binaryOnly': round(bin_bytes / 1048576.0, 2),
                'staticAssets': round(static_bytes / 1048576.0, 2),
                'totalBundle': round(total_dist_bytes / 1048576.0, 2),
            },
            'rssMB': {'idle': idle_rss, 'after16MBStreamUpload': post_upload_rss, 'after16MBStreamDownload': post_dl_rss},
            'liveHotBackupAndIsolatedRestore': {
                'liveWritesDuringBackup': live_writes,
                'backupReport': bk_info,
                'originalDataDeletedBeforeRestore': True,
                'pythonRestoreLoginAndAssetsVerified': True,
                'rustRestoreLoginVerified': True,
            },
            'twoPhaseImmutableAiProposals': {
                'nonDeterministicModelCommitsExactPreview': True,
                'repeatApplyIdempotent': True,
                'revokedScopeAndActorMismatchBlocked': True,
                'sameBlockConflictRejected409': True,
                'differentBlockConcurrentEditMerged200': True,
            },
            'emptyDirDistributionVerified': True,
            'toolsApiAndFormulaParity': True,
        }, indent=2))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
