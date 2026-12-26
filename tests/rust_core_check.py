#!/usr/bin/env python3
"""End-to-end parity, interoperability, streaming media, web-access gate,
deterministically overlapping live hot-backup & isolated restore, tools API,
two-phase immutable AI proposals (with 3-way reorder/merge & server-bound session context),
and empty-dir standalone distribution verification for `rust/boundless-core` against Python `server.py`.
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
from datetime import datetime, timedelta, timezone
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
                    {'id': 'b3', 'type': 'text', 'html': 'Original block 3'},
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
            elif 'REORDER_CAB' in prompt:
                p = json.loads(json.dumps(body['scoped_pages']['p_public']))
                by_id = {b['id']: b for b in p['blocks']}
                p['blocks'] = [by_id['b3'], by_id['b1'], by_id['b2']]
                resp = {'reply': 'Reordered b3,b1,b2', 'page_patches': {'p_public': p}}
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
        rev_to_title = {}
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
            rev_to_title[1] = 'Public Page'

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
            rev_to_title[2] = 'Public Page'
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
                ('trim("\u0085abc")', {}, True, '\u0085abc'),
                ('format(0.0000001)', {}, True, '1e-7'),
                ('format(1000000000000000100)', {}, True, '1000000000000000100'),
                ('toNumber("0x10")', {}, True, 16),
                ('toNumber("0x100000000000000000000000000000000")', {}, True, 3.402823669209385e38),
                ('parseDate("2026-02-30")', {}, False, None),
                ('parseDate("2026-2-30")', {}, False, None),
                ('parseDate("2026/02/30")', {}, False, None),
                ('parseDate("2026-12-30T13:15.5Z")', {}, False, None),
                ('parseDate("0099-12-31T12:00:00Z")', {}, True, '0099-12-31T12:00:00.000Z'),
                ('parseDate("0099-12-31")', {}, True, '0099-12-31'),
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

            # 1b-clock. Live wall-clock & timezone verification across BOTH formula endpoints
            for f_endpoint in ('/api/v1/formula/eval', '/api/v1/tools/eval_formula'):
                t_before = datetime.now(timezone.utc)
                st, _, raw_n1 = http_req(
                    '127.0.0.1', p_local, 'POST', f_endpoint,
                    json.dumps({'source': 'now()', 'props': {}}).encode(),
                    {'Content-Type': 'application/json'},
                )
                t_after1 = datetime.now(timezone.utc)
                r_n1 = json.loads(raw_n1)
                assert st == 200 and r_n1['ok'] is True, f'{f_endpoint} now() failed: {r_n1}'
                dt1 = datetime.fromisoformat(r_n1['value'].replace('Z', '+00:00'))
                assert (t_before - timedelta(seconds=2)) <= dt1 <= (t_after1 + timedelta(seconds=2)), (
                    f'{f_endpoint} now() out of live window: before={t_before}, got={dt1}, after={t_after1}'
                )

                time.sleep(0.05)
                st, _, raw_n2 = http_req(
                    '127.0.0.1', p_local, 'POST', f_endpoint,
                    json.dumps({'source': 'now()', 'props': {}}).encode(),
                    {'Content-Type': 'application/json'},
                )
                r_n2 = json.loads(raw_n2)
                assert st == 200 and r_n2['ok'] is True
                dt2 = datetime.fromisoformat(r_n2['value'].replace('Z', '+00:00'))
                assert dt2 > dt1, f'{f_endpoint} consecutive now() did not advance: {dt1} -> {dt2}'

                # Cross-midnight timezone check: UTC+14 (+840) vs UTC-12 (-720) are 26h apart,
                # so they ALWAYS land on different calendar dates!
                today_by_tz = {}
                for tz_min in (840, 480, 0, -720):
                    before_d = (datetime.now(timezone.utc) + timedelta(minutes=tz_min)).strftime('%Y-%m-%d')
                    st, _, raw_td = http_req(
                        '127.0.0.1', p_local, 'POST', f_endpoint,
                        json.dumps({'source': 'today()', 'props': {}, 'tz_offset_min': tz_min}).encode(),
                        {'Content-Type': 'application/json'},
                    )
                    after_d = (datetime.now(timezone.utc) + timedelta(minutes=tz_min)).strftime('%Y-%m-%d')
                    r_td = json.loads(raw_td)
                    assert st == 200 and r_td['ok'] is True
                    assert r_td['value'] in (before_d, after_d), (
                        f'{f_endpoint} today(tz={tz_min}) expected {before_d}/{after_d}, got {r_td}'
                    )
                    today_by_tz[tz_min] = r_td['value']

                    st, _, raw_db = http_req(
                        '127.0.0.1', p_local, 'POST', f_endpoint,
                        json.dumps({
                            'source': 'dateBetween(today(), "2026-01-01", "days")',
                            'props': {},
                            'tz_offset_min': tz_min,
                        }).encode(),
                        {'Content-Type': 'application/json'},
                    )
                    r_db = json.loads(raw_db)
                    assert st == 200 and r_db['ok'] is True
                    expected_days = (datetime.strptime(r_td['value'], '%Y-%m-%d') - datetime(2026, 1, 1)).days
                    assert r_db['value'] == expected_days, (
                        f'{f_endpoint} dateBetween(tz={tz_min}) expected {expected_days}, got {r_db}'
                    )
                assert today_by_tz[840] != today_by_tz[-720], f'expected cross-day spread: {today_by_tz}'

                # Invalid tz_offset_min rejected 422
                st, _, _ = http_req(
                    '127.0.0.1', p_local, 'POST', f_endpoint,
                    json.dumps({'source': 'today()', 'props': {}, 'tz_offset_min': 999}).encode(),
                    {'Content-Type': 'application/json'},
                )
                assert st == 422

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

            # 2. DETERMINISTICALLY OVERLAPPING LIVE Hot-Backup UNDER ACTIVE WRITES
            writer_ready = threading.Event()
            stop_writer = threading.Event()
            write_lock = threading.Lock()
            writer_errors = []
            live_writes = 0

            def background_writer():
                nonlocal live_writes
                st_r, _, raw_r = http_req('127.0.0.1', p_local, 'GET', '/api/state')
                assert st_r == 200
                st_obj = json.loads(raw_r)
                cur_rev = st_obj['rev']
                p_pub = dict(st_obj['doc']['pages']['p_public'])
                while not stop_writer.is_set():
                    try:
                        next_n = live_writes + 1
                        next_title = f'Live Write #{next_n}'
                        p_pub['title'] = next_title
                        st_w, _, raw_w = http_req(
                            '127.0.0.1', p_local, 'PUT', '/api/state',
                            json.dumps({'base': cur_rev, 'delta': {'pages': {'p_public': p_pub}}, 'label': 'live-write'}).encode(),
                            {'Content-Type': 'application/json'},
                        )
                        assert st_w == 200, f'live write returned {st_w}: {raw_w}'
                        new_rev = json.loads(raw_w)['rev']
                        cur_rev = new_rev
                        with write_lock:
                            live_writes += 1
                            rev_to_title[new_rev] = next_title
                            if live_writes >= 3:
                                writer_ready.set()
                        # Pace slightly so commits span smoothly across the entire backup window
                        time.sleep(0.002)
                    except Exception as exc:
                        writer_errors.append(str(exc))
                        writer_ready.set()
                        break

            wt = threading.Thread(target=background_writer)
            wt.start()
            assert writer_ready.wait(timeout=5.0), 'background writer never started'
            with write_lock:
                writes_before_backup = live_writes

            bk_proc = subprocess.Popen(
                [str(RUST_BIN), 'backup', '--data', str(data_dir), '--out', str(bk_dir)],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            bk_stdout, bk_stderr = bk_proc.communicate(timeout=30)
            assert bk_proc.returncode == 0, f'backup failed: {bk_stderr}'
            with write_lock:
                writes_at_backup_return = live_writes

            # Let writer execute a few commits after backup completes, then stop cleanly.
            time.sleep(0.02)
            stop_writer.set()
            wt.join(timeout=5)
            assert not writer_errors, f'background writer failed: {writer_errors}'
            assert writes_before_backup >= 3
            assert writes_at_backup_return > writes_before_backup, (
                f'backup did not overlap active writes: before={writes_before_backup}, at_return={writes_at_backup_return}'
            )

            bk_info = json.loads(bk_stdout)
            assert bk_info['versions'] >= 2 + writes_before_backup
            assert bk_info['versions'] in rev_to_title
            assert bk_info['files'] == 1
            assert bk_info['web_access_backed_up'] is True
        finally:
            rs.terminate()
            rs.wait(timeout=5)

        # 2b. DELETE ORIGINAL DATA DIR COMPLETELY — verify isolated restore from backup ALONE!
        shutil.rmtree(data_dir)
        assert not data_dir.exists()
        expected_restored_rev = bk_info['versions']
        expected_restored_title = rev_to_title[expected_restored_rev]

        # Verify Python server.py restores exact snapshot rev, matching title, 16 MiB asset, AND web-access login!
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
            assert st == 200 and restored_state['rev'] == expected_restored_rev
            assert restored_state['doc']['pages']['p_public']['title'] == expected_restored_title
            st, _, rng = http_req('127.0.0.1', py_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie, 'Range': 'bytes=0-127'})
            assert st == 206 and rng == big_blob[:128]
            st, _, full_restored = http_req('127.0.0.1', py_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and hashlib.sha256(full_restored).hexdigest() == big_sha
        finally:
            py.terminate()
            py.wait(timeout=5)

        # Verify Rust boundless-core ALSO restores cleanly from bk_dir ALONE (exact title + login)!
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
            st, _, _ = http_req('127.0.0.1', rs_restore_web, 'POST', '/login', json.dumps({'password': 'wrong-password-123'}).encode(), web_hdrs)
            assert st == 401
            st, hdrs, _ = http_req('127.0.0.1', rs_restore_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200
            cookie = (hdrs.get('Set-Cookie') or hdrs.get('set-cookie')).split(';')[0]
            st, _, raw = http_req('127.0.0.1', rs_restore_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            rs_state = json.loads(raw)
            assert st == 200 and rs_state['rev'] == expected_restored_rev
            assert rs_state['doc']['pages']['p_public']['title'] == expected_restored_title
            st, _, rs_rng = http_req('127.0.0.1', rs_restore_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie, 'Range': 'bytes=0-127'})
            assert st == 206 and rs_rng == big_blob[:128]
            st, _, rs_full = http_req('127.0.0.1', rs_restore_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and hashlib.sha256(rs_full).hexdigest() == big_sha
        finally:
            rs_restored.terminate()
            rs_restored.wait(timeout=5)

        # 3. Two-Phase Immutable AI Proposals (server-bound identity + 3-way reorder/merge + conflicts)
        ai_data_dir = tmp / 'ai-data'
        ai_data_dir.mkdir()
        ai_port = free_port()
        observed = []
        ai_srv = start_mock_ai(ai_port, observed)
        rs2_port = free_port()
        rs2_web = free_port()
        rs2 = subprocess.Popen(
            [
                str(RUST_BIN), 'private',
                '--port', str(rs2_port),
                '--web-host', web_host,
                '--web-port', str(rs2_web),
                '--data', str(ai_data_dir),
                '--web', str(ROOT / 'public'),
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

            # Setup web-access password so we can verify real server-bound session isolation & logout revocation
            st, _, _ = http_req(
                '127.0.0.1', rs2_port, 'POST', '/setup',
                json.dumps({'password': password}).encode(),
                {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{rs2_port}'},
            )
            assert st == 201
            web_hdrs = {'Host': web_host, 'X-Forwarded-Proto': 'https', 'Origin': f'https://{web_host}', 'Content-Type': 'application/json'}
            st, h1, _ = http_req('127.0.0.1', rs2_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200
            cookie1 = (h1.get('Set-Cookie') or h1.get('set-cookie')).split(';')[0]
            st, h2, _ = http_req('127.0.0.1', rs2_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200
            cookie2 = (h2.get('Set-Cookie') or h2.get('set-cookie')).split(';')[0]
            assert cookie1 != cookie2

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

            # 3b. Model returns A on call #1 and B on call #2 -> propose + apply commits EXACT A without re-calling model!
            calls_before = len(observed)
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'NONDET', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop1 = json.loads(raw)
            assert st == 200 and prop1['applied'] is False and prop1['principal'] == 'local-owner'
            assert prop1['page_patches']['p_public']['blocks'][0]['html'] == 'Proposal A exact content'
            assert len(observed) == calls_before + 1
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 1

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop1['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            res_apply1 = json.loads(raw)
            assert st == 200 and res_apply1['applied'] is True and res_apply1['already_applied'] is False and res_apply1['rev'] == 2
            assert len(observed) == calls_before + 1  # model NEVER invoked a second time!
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            assert json.loads(raw)['doc']['pages']['p_public']['blocks'][0]['html'] == 'Proposal A exact content'

            # 3c. Repeat confirm is idempotent (lightweight receipt, no duplicate revision)
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop1['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            res_repeat = json.loads(raw)
            assert st == 200 and res_repeat['applied'] is True and res_repeat['already_applied'] is True and res_repeat['rev'] == 2
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 2

            # 3d. Real server-bound session isolation & server-side logout revocation on web-access gate!
            st, _, raw = http_req(
                '127.0.0.1', rs2_web, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'EDIT_B1', 'scope_page_ids': ['p_public']}).encode(),
                {**web_hdrs, 'Cookie': cookie1},
            )
            prop_web = json.loads(raw)
            assert st == 200 and prop_web['auth_channel'] == 'web-session'
            # Another verified session (cookie2) cannot confirm cookie1's proposal -> 403 principal_mismatch!
            st, _, raw = http_req(
                '127.0.0.1', rs2_web, 'POST', f"/api/ai/proposals/{prop_web['proposal_id']}/apply",
                b'{}',
                {**web_hdrs, 'Cookie': cookie2},
            )
            assert st == 403 and json.loads(raw)['code'] == 'principal_mismatch'
            # Loopback local-owner also cannot confirm a web-session proposal -> 403 principal_mismatch!
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_web['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            assert st == 403 and json.loads(raw)['code'] == 'principal_mismatch'
            # Server-side logout revokes cookie1 -> apply rejected 401 by AccessGate!
            st, _, _ = http_req('127.0.0.1', rs2_web, 'POST', '/logout', b'{}', {**web_hdrs, 'Cookie': cookie1})
            assert st == 200
            st, _, _ = http_req(
                '127.0.0.1', rs2_web, 'POST', f"/api/ai/proposals/{prop_web['proposal_id']}/apply",
                b'{}',
                {**web_hdrs, 'Cookie': cookie1},
            )
            assert st == 401
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/revision')
            assert json.loads(raw)['rev'] == 2

            # 3e. Concurrent edit on SAME block (b1) -> 409 block_conflict, user edit preserved!
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'EDIT_B1', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop_same = json.loads(raw)
            assert st == 200

            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            p_same = json.loads(json.dumps(json.loads(raw)['doc']['pages']['p_public']))
            p_same['blocks'][0]['html'] = 'User concurrent edit on b1'
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 2, 'delta': {'pages': {'p_public': p_same}}, 'label': 'user-b1'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 3

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_same['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            conflict_res = json.loads(raw)
            assert st == 409 and conflict_res['code'] == 'block_conflict'
            assert 'b1' in conflict_res['conflicts'][0]['blocks']

            # 3f. Concurrent reorder (AI: b3,b1,b2) + user insertion between b1 & b2 (b1,bx,b2,b3) -> b3,b1,bx,b2!
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'REORDER_CAB', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop_reorder = json.loads(raw)
            assert st == 200 and prop_reorder['diff']['p_public']['order_changed'] is True

            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            p_ins = json.loads(json.dumps(json.loads(raw)['doc']['pages']['p_public']))
            p_ins['blocks'].insert(1, {'id': 'bx', 'type': 'text', 'html': 'User inserted between b1 and b2'})
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 3, 'delta': {'pages': {'p_public': p_ins}}, 'label': 'user-ins-bx'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 4

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_reorder['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            reorder_res = json.loads(raw)
            assert st == 200 and reorder_res['applied'] is True and reorder_res['merged'] is True and reorder_res['rev'] == 5
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            merged_ids = [b['id'] for b in json.loads(raw)['doc']['pages']['p_public']['blocks']]
            assert merged_ids == ['b3', 'b1', 'bx', 'b2'], f'Expected [b3,b1,bx,b2], got {merged_ids}'

            # 3g. Concurrent edit on DIFFERENT block + append -> 200 clean 3-way merge!
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'EDIT_B1', 'scope_page_ids': ['p_public']}).encode(),
                {'Content-Type': 'application/json'},
            )
            prop_parallel = json.loads(raw)
            assert st == 200

            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            p_diff = json.loads(json.dumps(json.loads(raw)['doc']['pages']['p_public']))
            for blk in p_diff['blocks']:
                if blk['id'] == 'b2':
                    blk['html'] = 'User concurrent edit on b2'
            p_diff['blocks'].append({'id': 'b4', 'type': 'text', 'html': 'User appended block 4'})
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'PUT', '/api/state',
                json.dumps({'base': 5, 'delta': {'pages': {'p_public': p_diff}}, 'label': 'user-b2-b4'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 6

            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', f"/api/ai/proposals/{prop_parallel['proposal_id']}/apply",
                b'{}',
                {'Content-Type': 'application/json'},
            )
            merge_res = json.loads(raw)
            assert st == 200 and merge_res['applied'] is True and merge_res['merged'] is True and merge_res['rev'] == 7
            st, _, raw = http_req('127.0.0.1', rs2_port, 'GET', '/api/state')
            merged_blocks = {b['id']: b['html'] for b in json.loads(raw)['doc']['pages']['p_public']['blocks']}
            assert merged_blocks['b1'] == 'AI edited block 1'
            assert merged_blocks['b2'] == 'User concurrent edit on b2'
            assert merged_blocks['b4'] == 'User appended block 4'
            assert merged_blocks['bx'] == 'User inserted between b1 and b2'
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
                'writesBeforeBackupStart': writes_before_backup,
                'writesAtBackupReturn': writes_at_backup_return,
                'commitsDuringBackupWindow': writes_at_backup_return - writes_before_backup,
                'backupReport': bk_info,
                'restoredSnapshotRevMatchesTitle': True,
                'originalDataDeletedBeforeRestore': True,
                'pythonRestoreLoginAndAssetsVerified': True,
                'rustRestoreWrongPasswordLoginAndAssetsVerified': True,
            },
            'liveFormulaClockAndTimezoneVerified': True,
            'twoPhaseImmutableAiProposals': {
                'nonDeterministicModelCommitsExactPreview': True,
                'repeatApplyIdempotent': True,
                'serverBoundSessionIsolationAndLogoutRevocation': True,
                'multiUserTeamRbacRevocation': 'not_covered_in_personal_single_owner_mode_covered_by_authorizer_trait_unit_test',
                'sameBlockConflictRejected409': True,
                'concurrentReorderAndAnchorInsertionMerged200': True,
                'differentBlockConcurrentEditMerged200': True,
            },
            'emptyDirDistributionVerified': True,
            'toolsApiAndFormulaParity': True,
        }, indent=2))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
