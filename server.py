"""Boundless. A static public website and a separate loopback-only notebook."""
import argparse
import contextlib
import datetime
import gzip
import hashlib
import json
import os
import tempfile
import threading
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

import media_store
from web_access import Access
from media_store import CHUNK
import notebook_api
from ops.standalone import web_assets

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'public'
MAX_DOCUMENT = int(os.environ.get('INK_MAX_WORKSPACE_BYTES', str(64 * 1024 * 1024)))
# Zero means that the deployment has no per-file application limit.
MAX_FILE = max(0, int(os.environ.get('INK_MAX_FILE_BYTES', '0')))
PART = 4 * 1024 * 1024
MIN_FREE = max(0, int(os.environ.get('INK_DISK_RESERVE_BYTES', str(128 * 1024 * 1024))))
MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
        '.ico':'image/x-icon', '.png':'image/png'}
IMAGES = {'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'}
MEDIA = IMAGES | {'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
                  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'audio/aac', 'audio/flac'}
PRIVATE_HOST = re.compile(r'(?:127\.0\.0\.1|localhost)(?::[1-9][0-9]{0,4})?$', re.I)
ASSET = re.compile(r'/api/assets/([0-9a-f]{64})$')
UPLOAD = re.compile(r'/api/uploads/([0-9a-f]{64})$')


def now():
    return int(time.time() * 1000)


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()


def validate(doc):
    if not isinstance(doc, dict) or doc.get('schema') != 1:
        return False
    pages, dbs = doc.get('pages'), doc.get('dbs')
    if not (isinstance(pages, dict) and isinstance(dbs, dict)):
        return False
    for key, page in pages.items():
        if not (isinstance(page, dict) and page.get('id') == key
                and isinstance(page.get('blocks'), list) and isinstance(page.get('title'), str)):
            return False
        if not all(isinstance(b, dict) and isinstance(b.get('type'), str)
                   and isinstance(b.get('id'), str) for b in page['blocks']):
            return False
    for key, db in dbs.items():
        if not (isinstance(db, dict) and db.get('id') == key and isinstance(db.get('columns'), list)
                and isinstance(db.get('order'), list)):
            return False
    return True


def apply_delta(doc, delta):
    if not isinstance(delta,dict) or not set(delta).issubset({'home','name','favorites','pages','dbs','page_order'}):
        raise ValueError('Invalid workspace delta')
    for key in ('home','name','favorites'):
        if key in delta:
            doc[key]=delta[key]
    for collection in ('pages','dbs'):
        update=delta.get(collection,{})
        if not isinstance(update,dict):
            raise ValueError('Invalid collection patch')
        for key,value in update.items():
            if value is None:
                doc[collection].pop(key,None)
            else:
                doc[collection][key]=value
    if 'page_order' in delta:
        order=delta['page_order']
        if not isinstance(order,list) or not all(isinstance(i,str) for i in order) or len(order)!=len(doc['pages']) or set(order)!=set(doc['pages']):
            raise ValueError('Incomplete page order')
        doc['pages']={key:doc['pages'][key] for key in order}
    return doc


class Store:
    """Optimistic writes. Old versions are immutable, including before a restore."""
    def __init__(self, folder):
        folder.mkdir(parents=True, exist_ok=True)
        self.upload_lock = threading.BoundedSemaphore(2)
        self.part_lock = threading.Lock()
        self.parts = folder / 'uploads'
        self.path = folder / 'notebook.sqlite3'
        with self.connect() as con:
            if con.execute("SELECT 1 FROM sqlite_master WHERE name='chunks'").fetchone():
                raise ValueError('Legacy database. Run ops/backup.py restore DATA_DIR NEW_DIR before upgrading.')
            media_store.prepare(folder)
            con.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS versions (
                rev INTEGER PRIMARY KEY AUTOINCREMENT, edited INTEGER NOT NULL,
                label TEXT NOT NULL, content BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS receipts (
                request_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, fingerprint TEXT NOT NULL,
                result BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY, media TEXT NOT NULL, created INTEGER NOT NULL, size INTEGER NOT NULL,
                path TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS completed (
                fingerprint TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets(id));
            """)

    @contextlib.contextmanager
    def connect(self):
        con = sqlite3.connect(self.path, timeout=8)
        try:
            with con:
                yield con
        finally:
            con.close()

    def current(self):
        with self.connect() as con:
            return con.execute('SELECT COALESCE(MAX(rev),0) FROM versions').fetchone()[0]

    def read(self, rev=None):
        with self.connect() as con:
            if rev is None:
                record = con.execute('SELECT rev,edited,content FROM versions ORDER BY rev DESC LIMIT 1').fetchone()
            else:
                record = con.execute('SELECT rev,edited,content FROM versions WHERE rev=?', (rev,)).fetchone()
        if not record:
            return b'{"rev":0,"doc":null}' if rev is None else None
        return b'{"rev":%d,"edited":%d,"doc":' % record[:2] + gzip.decompress(record[2]) + b'}'

    def history(self):
        with self.connect() as con:
            return [dict(rev=r, edited=t, label=s) for r, t, s in con.execute(
                'SELECT rev,edited,label FROM versions ORDER BY rev DESC')]

    def receipt(self, request_id):
        with self.connect() as con:
            return con.execute('SELECT fingerprint,result FROM receipts WHERE request_id=?', (request_id,)).fetchone()

    def write(self, base, doc, label, memo=None):
        data = gzip.compress(encode(doc), compresslevel=4)
        edited = now()
        with self.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            current = con.execute('SELECT COALESCE(MAX(rev),0) FROM versions').fetchone()[0]
            if current != base:
                return False, current
            if memo and con.execute('SELECT 1 FROM receipts WHERE request_id=?',(memo[0],)).fetchone():
                return False, current
            rev = con.execute('INSERT INTO versions(edited,label,content) VALUES (?,?,?)',
                              (edited, str(label)[:160], data)).lastrowid
            if memo:
                request_id, fingerprint, result = memo
                con.execute('INSERT INTO receipts VALUES (?,?,?,?)',
                            (request_id, rev, fingerprint, encode({**result, 'revision':rev})))
            con.execute('DELETE FROM receipts WHERE rev <= ?', (rev - 512,))
            # Recent edits, then one per hour for a week and one per day for a month.
            if rev > 80 and rev % 8 == 0:
                con.execute("""DELETE FROM versions WHERE rev <= ? AND rev NOT IN
                    (SELECT MAX(rev) FROM versions WHERE edited > ? GROUP BY edited/3600000)
                    AND rev NOT IN
                    (SELECT MAX(rev) FROM versions WHERE edited > ? GROUP BY edited/86400000)""",
                            (rev - 64, edited - 7 * 86400000, edited - 31 * 86400000))
        return True, rev

    def ensure_space(self, needed):
        if shutil.disk_usage(self.path.parent).free < needed + MIN_FREE:
            raise notebook_api.APIError('Insufficient free space to save this file and its transaction safely.',
                                        507, 'insufficient_space')

    def publish(self, temp, key, size, media, fingerprint=None):
        source = Path(temp.name)
        with self.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            existing = con.execute('SELECT path,size FROM assets WHERE id=?', (key,)).fetchone()
            path = existing[0] if existing else media_store.relative(key, media)
            dest = media_store.location(self.path.parent, key, path)
            if existing and existing[1] != size:
                raise ValueError('Attachment index size mismatch')
            media_store.install(source, dest, key, size)
            if not existing:
                safe_type = media if media in MEDIA else 'application/octet-stream'
                con.execute('INSERT INTO assets(id,media,created,size,path) VALUES (?,?,?,?,?)',
                            (key, safe_type, now(), size, path))
            if fingerprint is not None:
                con.execute('INSERT OR IGNORE INTO completed VALUES (?,?)', (fingerprint, key))
        return key

    def add_asset(self, stream, size, media):
        self.ensure_space(size)
        digest = hashlib.sha256()
        # Do not hold a write lock while a slow client is sending data.
        with tempfile.NamedTemporaryFile(dir=self.parts) as temp:
            left = size
            while left:
                data = stream.read(min(CHUNK, left))
                if not data:
                    raise ValueError('Incomplete file')
                digest.update(data)
                temp.write(data)
                left -= len(data)
            temp.flush()
            os.fsync(temp.fileno())
            return self.publish(temp, digest.hexdigest(), size, media)

    def partial_info(self, fingerprint):
        with self.connect() as con:
            hit = con.execute('SELECT assets.id,assets.size FROM completed JOIN assets '
                              'ON assets.id=completed.asset_id WHERE fingerprint=?',(fingerprint,)).fetchone()
        if hit:
            self.asset(hit[0])
            return {'id':hit[0], 'offset':hit[1]}
        path = self.parts / (fingerprint + '.part')
        return {'offset':path.stat().st_size if path.is_file() else 0}

    def partial(self, fingerprint, start, total, data, media):
        """Receive one part. The SHA-256 tree ID identifies content, not a user."""
        if start < 0 or start % PART or start >= total or len(data)!=min(total-start,PART):
            raise ValueError('Invalid part boundary')
        with self.part_lock:
            self.parts.mkdir(exist_ok=True)
            state = self.partial_info(fingerprint)
            if state.get('id'):
                return state
            path = self.parts / (fingerprint + '.part')
            # A crash after linking but before indexing can leave a complete
            # part with two names. Retry verification, never append to it.
            if path.is_symlink() or (path.exists() and path.stat().st_nlink > 1 and state['offset'] != total):
                raise ValueError('Unexpected partial file link')
            if start==0:
                for other in self.parts.glob('*.part'):
                    if other!=path and time.time()-other.stat().st_mtime>7*86400:
                        other.unlink()
            if start<state['offset']<min(start+PART,total):
                # A crash during a file-system write can leave an unacknowledged part.
                with path.open('rb+') as f:
                    f.truncate(start)
                state['offset']=start
            if state['offset'] not in (start, total):
                raise notebook_api.APIError('Offset mismatch',409,'offset_mismatch',**state)
            if state['offset']!=total:
                self.ensure_space(total-start)
                with path.open('ab') as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
            offset=path.stat().st_size
            if offset<total:
                return {'offset':offset}
            digest,tree=hashlib.sha256(),hashlib.sha256()
            with path.open('rb') as f:
                while True:
                    block=f.read(PART)
                    if not block:
                        break
                    tree.update(hashlib.sha256(block).digest())
                    digest.update(block)
                if tree.hexdigest()!=fingerprint:
                    path.unlink()
                    raise notebook_api.APIError('Checksum mismatch. Please select the file again.',422,'corrupt_part')
                key=self.publish(f,digest.hexdigest(),total,media,fingerprint)
            path.unlink()
            return {'id':key,'offset':total}

    def _entry(self, digest):
        with self.connect() as con:
            row = con.execute('SELECT media,size,path FROM assets WHERE id=?', (digest,)).fetchone()
        if row:
            media, size, path = row
            file = media_store.location(self.path.parent, digest, path)
            if not file.is_file() or file.stat().st_size != size:
                raise OSError('Attachment missing or truncated')
            return (media if media in MEDIA else 'application/octet-stream', size, file)

    def asset(self, digest):
        entry = self._entry(digest)
        return entry[:2] if entry else None

    def segments(self, digest, start, end):
        _, size, path = self._entry(digest)
        if not 0 <= start <= end < size:
            raise ValueError('Invalid attachment range')
        with path.open('rb') as stream:
            stream.seek(start)
            remaining = end - start + 1
            while remaining:
                block = stream.read(min(CHUNK, remaining))
                if not block:
                    raise OSError('Truncated attachment')
                remaining -= len(block)
                yield block

    def backup(self, output):
        return media_store.snapshot(self.path, output, reserve=MIN_FREE)


class NotebookHTTP(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 40

    def __init__(self,*args,**kwargs):
        self.slots = threading.BoundedSemaphore(24)
        super().__init__(*args,**kwargs)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def get_request(self):
        sock, addr = super().get_request()
        sock.settimeout(18)
        return sock, addr


class Handler(BaseHTTPRequestHandler):
    server_version = 'Boundless'
    sys_version = ''

    def log_message(self, fmt, *args):
        # Do not record note IDs, titles or the user's browser history.
        pass

    def reply(self, code, body=b'', media='application/json; charset=utf-8', headers=None, stream=None, length=None):
        if not isinstance(body, bytes):
            body = encode(body)
        self.send_response(code)
        self.send_header('Content-Type', media)
        cache='no-store' if self.path.startswith('/api/') else 'no-cache'
        if code==200 and self.path.startswith('/static/'):
            cache='public, max-age=31536000, immutable'
        if self.server.gate or self.path in ('/setup','/access.js'):
            cache='private, no-store'
        self.send_header('Cache-Control',cache)
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy',
            "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; "
            "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; "
            "media-src 'self' blob: https:; frame-src blob: https://www.youtube-nocookie.com "
            "https://player.vimeo.com https://player.bilibili.com; connect-src 'self'; font-src 'self'; worker-src 'self' blob:")
        if len(body) > 1200 and media.startswith(('application/json', 'text/')) and 'gzip' in self.headers.get('Accept-Encoding', ''):
            body = gzip.compress(body, compresslevel=4)
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        for key, value in (headers or {}).items():
            self.send_header(key, str(value))
        self.send_header('Content-Length', str(len(body) if length is None else length))
        self.end_headers()
        if self.command != 'HEAD':
            if stream is not None:
                for segment in stream:
                    self.wfile.write(segment)
            else:
                self.wfile.write(body)

    def route(self):
        route = urlsplit(self.path).path
        reading = self.command in ('GET', 'HEAD')
        store = self.server.store
        if store is not None:
            host = self.headers.get('Host', '')
            origin = self.headers.get('Origin')
            if self.server.gate:
                if not self.server.gate.handle(self,route):
                    return
            else:
                if not PRIVATE_HOST.fullmatch(host) or (origin and origin != 'http://' + host):
                    return self.reply(403, {'error': 'Only the local SSH endpoint is allowed'})
                if self.server.setup and route in ('/setup','/access.js'):
                    self.server.setup.handle(self,route,local=True)
                    return
            if route.startswith('/api/') and self.headers.get('Sec-Fetch-Site') in ('cross-site', 'same-site'):
                return self.reply(403, {'error': 'Only same-origin requests are allowed'})
        if reading and route == '/mode.json':
            return self.reply(200, self.server.settings)
        if reading and route in self.server.bundles:
            ext=Path(route).suffix if route!='/' else '.html'
            return self.reply(200,self.server.bundles[route],MIME[ext])
        if reading and route in self.server.web:
            f = self.server.web[route]
            return self.reply(200, f.read_bytes(), MIME[f.suffix])
        if store is None or not route.startswith('/api/'):
            return self.reply(404, {'error': 'Not found'})
        asset = ASSET.fullmatch(route)
        if reading and asset:
            entry = store.asset(asset[1])
            if entry:
                media, total = entry
                extra = {'Accept-Ranges': 'bytes'}
                if media == 'application/octet-stream':
                    extra['Content-Disposition'] = 'attachment'
                start, end, code = 0, total - 1, 200
                match = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range', ''))
                if match and any(match.groups()):
                    if match[1]:
                        start = int(match[1])
                        end = min(end, int(match[2] or end))
                    else:
                        start = max(0, total - int(match[2]))
                    if start > end:
                        return self.reply(416, headers={'Content-Range': 'bytes */%d' % total})
                    code = 206
                    extra['Content-Range'] = 'bytes %d-%d/%d' % (start, end, total)
                return self.reply(code, media=media, headers=extra, length=end - start + 1,
                                  stream=store.segments(asset[1], start, end))
            return self.reply(404, {'error': 'File not found'})
        if self.headers.get('X-Boundless',self.headers.get('X-Inkstone')) != '1':
            return self.reply(403, {'error': 'App request required'})
        upload = UPLOAD.fullmatch(route)
        if reading:
            if upload:
                with store.part_lock:
                    return self.reply(200, store.partial_info(upload[1]))
            if route == '/api/v1/openapi.json':
                return self.reply(200, notebook_api.openapi())
            if route == '/api/v1/tools':
                return self.reply(200, {'tools': notebook_api.tools()})
            if route == '/api/v1/info':
                return self.reply(200, notebook_api.operation(store, 'workspace_info', {}, MAX_DOCUMENT))
            if route == '/api/state':
                return self.reply(200, store.read())
            if route == '/api/revision':
                return self.reply(200, {'rev': store.current()})
            if route == '/api/history':
                return self.reply(200, store.history())
            match = re.fullmatch(r'/api/history/([0-9]{1,16})', route)
            if match:
                data = store.read(int(match[1]))
                return self.reply(200, data) if data else self.reply(404, {'error': 'Version not found'})
            return self.reply(404, {'error': 'Not found'})
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length', [])) != 1:
            return self.reply(411)
        size = int(self.headers.get('Content-Length', '-1'))
        cap = MAX_FILE if route == '/api/assets' and self.command == 'POST' else MAX_DOCUMENT
        if size < 0 or (cap and size > cap):
            return self.reply(413, {'error': 'Size limit exceeded'})
        if upload and self.command=='PUT':
            match=re.fullmatch(r'bytes (\d+)-(\d+)/(\d+)',self.headers.get('Content-Range',''))
            if not match or not 0<size<=PART:
                return self.reply(400, {'error':'Invalid segment'})
            start,end,total=map(int,match.groups())
            if MAX_FILE and total>MAX_FILE:
                return self.reply(413, {'error':'Size limit exceeded'})
            if end!=start+size-1 or total>2**53-1:
                return self.reply(400, {'error':'Invalid range'})
            with store.upload_lock:
                data=self.rfile.read(size)
                if len(data)!=size:
                    return self.reply(400)
                result=store.partial(upload[1],start,total,data,self.headers.get_content_type())
            return self.reply(201 if result.get('id') else 200, result)
        if self.command == 'POST' and route == '/api/assets':
            if size == 0:
                return self.reply(400, {'error':'Empty file'})
            with store.upload_lock:
                digest = store.add_asset(self.rfile, size, self.headers.get_content_type())
            return self.reply(201, {'id': digest})
        body = self.rfile.read(size)
        if len(body) != size:
            return self.reply(400)
        tool = re.fullmatch(r'/api/v1/tools/([a-z_]{1,64})', route)
        if self.command == 'POST' and tool:
            if self.headers.get_content_type() != 'application/json':
                return self.reply(415)
            result = notebook_api.operation(store, tool[1], json.loads(body), MAX_DOCUMENT)
            return self.reply(200, result)
        if self.command == 'PUT' and route == '/api/state':
            if self.headers.get_content_type() != 'application/json':
                return self.reply(415)
            msg = json.loads(body)
            if not isinstance(msg, dict) or type(msg.get('base')) is not int:
                return self.reply(422, {'error':'Invalid base'})
            if 'delta' in msg:
                head=json.loads(store.read())
                if head['rev']!=msg['base']:
                    return self.reply(409, {'rev':head['rev']})
                if head.get('doc') is None or 'doc' in msg:
                    return self.reply(422, {'error':'Full document required for initialization'})
                msg['doc']=apply_delta(head['doc'],msg['delta'])
                if MAX_DOCUMENT and len(encode(msg['doc']))>MAX_DOCUMENT:
                    return self.reply(413,{'error':'Workspace metadata too large'})
            if not validate(msg.get('doc')):
                return self.reply(422, {'error': 'Invalid workspace'})
            ok, rev = store.write(msg['base'], msg['doc'], msg.get('label', ''))
            return self.reply(200 if ok else 409, {'rev': rev})
        return self.reply(405)

    def handle_method(self):
        try:
            self.route()
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except notebook_api.APIError as exc:
            self.reply(exc.status, exc.payload)
        except (UnicodeError, ValueError, RecursionError, OverflowError):
            self.reply(400, {'error': 'Invalid input'})
        except (OSError, sqlite3.Error) as exc:
            print(type(exc).__name__, file=sys.stderr, flush=True)
            self.reply(503, {'error': 'Storage unavailable'})

    do_GET = do_HEAD = do_PUT = do_POST = handle_method


def make_server(mode, port, data, public_bind='127.0.0.1', *, shared=None, gate=None):
    private = mode == 'private'
    if gate and not private:
        raise ValueError('Access control requires private mode')
    server = NotebookHTTP(('127.0.0.1' if private else public_bind, port), Handler)
    server.gate = gate
    server.setup = None
    server.store = (shared or Store(data)) if private else None
    server.settings={'app':'boundless-notes','mode':mode,'version':'1.4.0',
                     'maxFile':MAX_FILE if private else 0,'maxDocument':MAX_DOCUMENT if private else 0,
                     'partBytes':PART if private else 0,'delta':private}
    if gate:
        server.settings['authenticated']=True
    server.bundles=web_assets(server.settings)
    server.web = {'/' + p.name: p for p in WEB.iterdir()
                  if p.is_file() and not p.is_symlink() and p.suffix in MIME
                  and (p.suffix not in ('.png','.ico') or p.name in ('favicon.ico','apple-touch-icon.png'))}
    server.web['/'] = WEB / 'index.html'
    return server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['browser', 'private', 'backup'])
    parser.add_argument('--port', type=int)
    parser.add_argument('--data', type=Path, default=ROOT / 'data')
    parser.add_argument('--web-host',help='Exact HTTPS hostname for an authenticated reverse proxy')
    parser.add_argument('--web-port',type=int,default=18645,help='Loopback-only upstream for that proxy')
    parser.add_argument('--public-bind', choices=['0.0.0.0', '127.0.0.1'], default='127.0.0.1')
    args = parser.parse_args()
    if args.web_host and args.mode!='private':
        parser.error('--web-host requires private mode')
    if args.mode == 'backup':
        if not (args.data / 'notebook.sqlite3').exists():
            parser.error('Workspace not found')
        folder = args.data / 'backups'
        if folder.is_symlink():
            parser.error('Unexpected linked backup directory')
        folder.mkdir(mode=0o700, exist_ok=True)
        path = folder / datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            staging = Path(tmp) / 'snapshot'
            staging.mkdir(mode=0o700)
            media_store.snapshot(args.data/'notebook.sqlite3', staging/'notebook.sqlite3', reserve=MIN_FREE)
            if path.exists():
                raise FileExistsError(path)
            staging.rename(path)
            media_store.sync_dir(folder)
        print(path)
        return
    with contextlib.ExitStack() as stack:
        server=stack.enter_context(make_server(args.mode, args.port or (18644 if args.mode == 'private' else 18643),
                                               args.data, args.public_bind))
        if args.web_host:
            server.setup=Access(args.data,args.web_host)
            web=stack.enter_context(make_server('private',args.web_port,args.data,shared=server.store,gate=server.setup))
            threading.Thread(target=web.serve_forever,daemon=True).start()
            stack.callback(web.shutdown)
        print('Boundless %s on %s:%s' % (args.mode, *server.server_address), flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
