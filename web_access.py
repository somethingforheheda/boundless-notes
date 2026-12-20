"""Single-owner login for an optional HTTPS reverse proxy, isolated from SSH."""
from collections import deque
import contextlib
import hashlib
import hmac
from http.cookies import SimpleCookie, CookieError
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time

COOKIE = '__Host-inkstone'
HOST = re.compile(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}')
SESSION = 12 * 3600
MIN_PASSWORD = 12


def password_hash(password, salt, scheme):
    if scheme=='pbkdf2-sha256-600000':
        return hashlib.pbkdf2_hmac('sha256',password.encode('utf-8'),salt,600000)
    if scheme!='scrypt-17' or not hasattr(hashlib,'scrypt'):
        raise ValueError('Password algorithm unavailable')
    return hashlib.scrypt(password.encode('utf-8'), salt=salt, n=2**17, r=8, p=1,
                          maxmem=192*1024*1024, dklen=32)


def cookie_token(header):
    try:
        parsed = SimpleCookie(header or '')
        value = parsed[COOKIE].value
    except (KeyError, CookieError, ValueError):
        return None
    if re.fullmatch(r'[A-Za-z0-9_-]{43}',value):
        return hashlib.sha256(value.encode('ascii')).digest()


class Access:
    def __init__(self, folder, host):
        if not HOST.fullmatch(host):
            raise ValueError('Specify the exact HTTPS hostname without a path or port')
        self.host = host
        self.path = folder/'web-access.sqlite3'
        if self.path.is_symlink():
            raise ValueError('Unexpected linked access file')
        self.lock = threading.Lock()
        self.attempts = deque()
        with self.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB, verifier BLOB, scheme TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions (digest BLOB PRIMARY KEY, expires INTEGER NOT NULL);
            """)

    @contextlib.contextmanager
    def connection(self):
        with contextlib.closing(sqlite3.connect(self.path, timeout=4)) as db:
            with db:
                yield db

    def ready(self):
        with self.connection() as db:
            return bool(db.execute('SELECT 1 FROM owner WHERE id=1').fetchone())

    def valid(self, token):
        if not token:
            return False
        with self.connection() as db:
            return bool(db.execute('SELECT 1 FROM sessions WHERE digest=? AND expires>?',
                                   (token,int(time.time()))).fetchone())

    def panel(self, handler, setup):
        html = (Path(__file__).parent/'access.html').read_text()
        state = 'setup' if setup else 'login'
        if setup == self.ready():
            state = 'configured' if setup else 'pending'
        body = html.replace('%%HOST%%',self.host).replace('%%STATE%%',state).replace('%%MIN%%',str(MIN_PASSWORD))
        handler.reply(200,body.encode(),'text/html; charset=utf-8')

    def authenticate(self, h, setup, payload):
        password = payload.get('password')
        if not isinstance(password,str) or len(password)>256 or len(password.strip())<MIN_PASSWORD:
            return h.reply(400,{'error':f'密码长度需为 {MIN_PASSWORD} 至 256 个字符'})
        if not self.lock.acquire(blocking=False):
            return h.reply(429,{'error':'请稍后重试'})
        try:
            with self.connection() as db:
                user = db.execute('SELECT salt,verifier,scheme FROM owner WHERE id=1').fetchone()
                if setup:
                    if user:
                        return h.reply(409,{'error':'已完成初始化'})
                    salt = os.urandom(32)
                    scheme='scrypt-17' if hasattr(hashlib,'scrypt') else 'pbkdf2-sha256-600000'
                    db.execute('INSERT INTO owner VALUES(1,?,?,?)',(salt,password_hash(password,salt,scheme),scheme))
                    db.commit()
                    return h.reply(201,{'ok':True})
                if not user:
                    return h.reply(403,{'error':'站点尚未开放'})
                now = int(time.time())
                while self.attempts and self.attempts[0] <= now-60:
                    self.attempts.popleft()
                if len(self.attempts)>=15:
                    return h.reply(429,{'error':'尝试次数较多，请一分钟后再试'})
                self.attempts.append(now)
                if not hmac.compare_digest(password_hash(password,user[0],user[2]),user[1]):
                    return h.reply(401,{'error':'密码不正确'})
                raw = secrets.token_urlsafe(32)
                remember = payload.get('remember') is True
                ttl = 30*86400 if remember else SESSION
                db.execute('DELETE FROM sessions WHERE expires<=?',(now,))
                db.execute('INSERT INTO sessions VALUES (?,?)',(hashlib.sha256(raw.encode()).digest(),now+ttl))
                db.commit()
                value = COOKIE+'='+raw+'; Path=/; HttpOnly; Secure; SameSite=Lax'
                if remember:
                    value += '; Max-Age='+str(ttl)
                return h.reply(200,{'ok':True},headers={'Set-Cookie':value})
        finally:
            self.lock.release()

    def handle(self, h, route, local=False):
        """Return True only when the notebook handler may serve this request."""
        reading = h.command in ('GET','HEAD')
        host = h.headers.get('Host','')
        origin = h.headers.get('Origin')
        expected = ('http://' if local else 'https://')+host
        def deny(code=403):
            h.reply(code,{'error':'Access denied'})
            return False
        if not local and (host!=self.host or h.headers.get('X-Forwarded-Proto')!='https'):
            return deny()
        if (origin and origin!=expected) or (not reading and origin!=expected):
            return deny()
        if route=='/access.js' and reading:
            h.reply(200,(Path(__file__).parent/'access.js').read_bytes(),'text/javascript; charset=utf-8')
            return False
        if local:
            if route!='/setup':
                return deny(404)
            if reading:
                self.panel(h,True)
                return False
        elif route=='/setup':
            return deny(404)
        token = cookie_token(h.headers.get('Cookie'))
        if not reading and route in ('/login','/logout','/setup'):
            if h.command!='POST' or h.headers.get('X-Boundless',h.headers.get('X-Inkstone'))!='1' or h.headers.get_content_type()!='application/json':
                return deny()
            if h.headers.get('Transfer-Encoding') or len(h.headers.get_all('Content-Length',[]))!=1:
                return deny(400)
            length = int(h.headers['Content-Length'])
            if not 0<length<=2048:
                return deny(400)
            data = json.loads(h.rfile.read(length))
            if not isinstance(data,dict):
                return deny(400)
            if route=='/logout':
                with self.connection() as db:
                    db.execute('DELETE FROM sessions WHERE digest=?',(token,))
                h.reply(200,{'ok':True},headers={
                    'Set-Cookie':COOKIE+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
                    'Clear-Site-Data':'"cache", "storage"'})
            else:
                self.authenticate(h,local,data)
            return False
        if local:
            return deny()
        if not self.valid(token):
            if reading and route=='/':
                self.panel(h,False)
                return False
            return deny(401)
        return True
