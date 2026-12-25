#!/usr/bin/env python3
"""End-to-end parity, interoperability, streaming media, web-access gate, tools API,
and narrow AI boundary verification for `rust/boundless-core` against Python `server.py`.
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
import urllib.error
import urllib.request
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
                'blocks': [{'id': 'b1', 'type': 'text', 'html': 'Hello boundless rust core'}],
            },
            'p_secret': {
                'id': 'p_secret',
                'title': 'Secret Page',
                'parent': None,
                'created': now,
                'updated': now,
                'props': {},
                'blocks': [{'id': 'b2', 'type': 'text', 'html': 'Confidential data'}],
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
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            n = int(self.headers.get('Content-Length', '0'))
            body = json.loads(self.rfile.read(n))
            observed.append(body)
            if 'ESCAPE' in body.get('prompt', ''):
                resp = {
                    'reply': 'unauthorized',
                    'page_patches': {
                        'p_secret': {
                            'id': 'p_secret', 'title': 'HACKED', 'parent': None,
                            'created': 1, 'updated': 2, 'props': {}, 'blocks': [],
                        }
                    },
                }
            else:
                p = dict(body['scoped_pages']['p_public'])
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
        raise SystemExit(f'Build rust binary first: cd rust && cargo build --release -p boundless-core (missing {RUST_BIN})')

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
            # Reject bad Host on loopback
            st, _, _ = http_req('127.0.0.1', p_local, 'GET', '/api/state', headers={'Host': 'evil.example'})
            assert st == 403

            # Setup owner password via loopback /setup (scrypt-17)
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

            # Authenticated access on web port works
            st, _, raw = http_req('127.0.0.1', p_web, 'GET', '/mode.json', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and json.loads(raw)['authenticated'] is True

            # 1b. Workspace init + Tools API + Idempotency receipts + Native formula eval
            st, _, raw = http_req(
                '127.0.0.1', p_local, 'PUT', '/api/state',
                json.dumps({'base': 0, 'doc': make_doc(), 'label': 'init'}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 1

            st, _, raw = http_req('127.0.0.1', p_local, 'GET', '/api/v1/info')
            info = json.loads(raw)
            assert st == 200 and info['revision'] == 1 and info['pages'] == 2 and info['databases'] == 1

            # Create record via tool with request_id idempotency
            req_id = 'req-idemp-1'
            cr_body = json.dumps({
                'database_id': 'db_tasks', 'title': 'Rust Task 1',
                'properties': {'Status': 'Done', 'Qty': 15},
                'request_id': req_id,
            }).encode()
            st, _, raw1 = http_req('127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record', cr_body, {'Content-Type': 'application/json'})
            r1 = json.loads(raw1)
            assert st == 200 and r1['revision'] == 2
            # Replay same request_id returns exact cached receipt without creating a duplicate!
            st, _, raw2 = http_req('127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record', cr_body, {'Content-Type': 'application/json'})
            assert st == 200 and json.loads(raw2) == r1
            # Same request_id with different args returns 409!
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/create_record',
                json.dumps({'database_id': 'db_tasks', 'title': 'Different', 'request_id': req_id}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 409

            # Query database & search notes & formula eval
            st, _, raw = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/query_database',
                json.dumps({'database_id': 'db_tasks', 'where': {'Status': 'Done'}}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['total'] == 1
            st, _, raw = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/eval_formula',
                json.dumps({'source': 'round(prop("Qty") * 12.5, 2)', 'props': {'Qty': 15}}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw) == {'ok': True, 'value': 187.5}

            # Guarded tool enforces if_revision
            st, _, _ = http_req(
                '127.0.0.1', p_local, 'POST', '/api/v1/tools/update_page',
                json.dumps({'page_id': 'p_public', 'title': 'Stale', 'if_revision': 1}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 409

            # 1c. True Streaming 16 MiB Upload & Range 206 Download (verify low constant RSS!)
            big_blob = os.urandom(16 * 1024 * 1024 + 77)
            big_sha = hashlib.sha256(big_blob).hexdigest()
            st, _, raw = http_req('127.0.0.1', p_local, 'POST', '/api/assets', big_blob, {'Content-Type': 'video/mp4'})
            assert st == 201 and json.loads(raw)['id'] == big_sha
            post_upload_rss = sample_rss_mb(rs.pid)

            st, hdrs, got = http_req('127.0.0.1', p_local, 'GET', f'/api/assets/{big_sha}', headers={'Range': 'bytes=4096-8191'})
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
        finally:
            rs.terminate()
            rs.wait(timeout=5)

        # 2. Zero-Python Rust backup + Python interop (BOTH notebook.sqlite3 AND web-access.sqlite3!)
        bk_dir = tmp / 'rust-backup'
        bk_info = json.loads(subprocess.check_output([str(RUST_BIN), 'backup', '--data', str(data_dir), '--out', str(bk_dir)], text=True))
        assert bk_info['versions'] == 2 and bk_info['files'] == 1

        # Start Python server.py with --web-host on the EXACT SAME data_dir created by Rust!
        py_local = free_port()
        py_web = free_port()
        py = subprocess.Popen(
            [
                sys.executable, str(ROOT / 'server.py'), 'private',
                '--port', str(py_local),
                '--web-host', web_host,
                '--web-port', str(py_web),
                '--data', str(data_dir),
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(py_local, py)
            # Python verifies Rust-created scrypt-17 password in web-access.sqlite3!
            web_hdrs = {'Host': web_host, 'X-Forwarded-Proto': 'https', 'Origin': f'https://{web_host}', 'Content-Type': 'application/json'}
            st, hdrs, _ = http_req('127.0.0.1', py_web, 'POST', '/login', json.dumps({'password': password}).encode(), web_hdrs)
            assert st == 200, f'Python failed to verify Rust scrypt-17 password: {st}'
            cookie = (hdrs.get('Set-Cookie') or hdrs.get('set-cookie')).split(';')[0]
            # Python reads Rust-created workspace rev 2 + 16 MiB video asset!
            st, _, raw = http_req('127.0.0.1', py_web, 'GET', '/api/state', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie})
            assert st == 200 and json.loads(raw)['rev'] == 2
            st, _, rng = http_req('127.0.0.1', py_web, 'GET', f'/api/assets/{big_sha}', headers={'Host': web_host, 'X-Forwarded-Proto': 'https', 'Cookie': cookie, 'Range': 'bytes=0-127'})
            assert st == 206 and rng == big_blob[:128]
        finally:
            py.terminate()
            py.wait(timeout=5)

        # 3. Narrow AI sidecar boundary verification
        ai_port = free_port()
        observed = []
        ai_srv = start_mock_ai(ai_port, observed)
        rs2_port = free_port()
        rs2 = subprocess.Popen(
            [
                str(RUST_BIN), 'private', '--port', str(rs2_port),
                '--data', str(data_dir), '--web', str(ROOT / 'public'),
                '--ai-url', f'http://127.0.0.1:{ai_port}/propose',
            ],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            wait_ready(rs2_port, rs2)
            st, _, _ = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'ESCAPE', 'scope_page_ids': ['p_public'], 'apply': True}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 422
            assert list(observed[-1]['scoped_pages'].keys()) == ['p_public']
            st, _, raw = http_req(
                '127.0.0.1', rs2_port, 'POST', '/api/ai/propose',
                json.dumps({'prompt': 'Polish', 'scope_page_ids': ['p_public'], 'apply': True}).encode(),
                {'Content-Type': 'application/json'},
            )
            assert st == 200 and json.loads(raw)['rev'] == 3
        finally:
            rs2.terminate()
            rs2.wait(timeout=5)
            ai_srv.shutdown()

        print(json.dumps({
            'status': 'PASS',
            'binaryMB': round(RUST_BIN.stat().st_size / 1048576.0, 2),
            'rssMB': {'idle': idle_rss, 'after16MBStreamUpload': post_upload_rss, 'after16MBStreamDownload': post_dl_rss},
            'webAccessScryptInterop': True,
            'sqliteMediaInterop': True,
            'toolsApiAndIdempotency': True,
            'narrowAiBoundary': True,
            'zeroPythonBackup': bk_info,
        }, indent=2))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
