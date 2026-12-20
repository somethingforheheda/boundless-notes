import contextlib
import http.client
import io
import json
from pathlib import Path
import secrets
import tempfile
import threading
import unittest

import server
from web_access import Access, COOKIE


class TestWebAccess(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        root=Path(work.name)
        self.host='notes.example.org'
        self.local=server.make_server('private',0,root)
        self.local.setup=Access(root,self.host)
        self.web=server.make_server('private',0,root,shared=self.local.store,gate=self.local.setup)
        self.payload={'password':secrets.token_urlsafe(24)}
        for app in (self.local,self.web):
            self.addCleanup(app.server_close)
            threading.Thread(target=app.serve_forever,args=(0.02,),daemon=True).start()
            self.addCleanup(app.shutdown)

    def req(self,path,body=None,local=False,cookie=None,headers=None,method=None):
        app=self.local if local else self.web
        host='127.0.0.1:%d'%app.server_port if local else self.host
        h={'Host':host,'X-Boundless':'1','Content-Type':'application/json'}
        if not local:h['X-Forwarded-Proto']='https'
        if cookie:h['Cookie']=cookie
        if body is not None:h['Origin']=('http://' if local else 'https://')+host
        h.update(headers or {})
        with contextlib.closing(http.client.HTTPConnection(*app.server_address,timeout=10)) as conn:
            conn.request(method or ('POST' if body is not None else 'GET'),path,
                         json.dumps(body).encode() if body is not None else None,h)
            r=conn.getresponse()
            return r.status,r.read(),dict(r.getheaders())

    def test_locked_by_default(self):
        self.assertIn(b'data-mode="pending"',self.req('/')[1])
        self.assertEqual(self.req('/setup',self.payload)[0],404)
        self.assertEqual(self.req('/login',self.payload)[0],403)
        self.assertEqual(self.req('/setup',self.payload,True,headers={'Origin':'https://other.example'})[0],403)
        self.assertFalse(self.local.setup.ready())
        for url in ['/api/state','/api/v1/info','/api/history','/mode.json','/api/assets/'+'a'*64,'/index.html','/api/uploads/'+'b'*64]:
            self.assertEqual(self.req(url)[0],401)
        self.assertEqual(self.req('/api/state',{},method='PUT')[0],401)
        self.assertEqual(self.req('/',headers={'Host':'localhost'})[0],403)
        self.assertEqual(self.req('/',headers={'X-Forwarded-Proto':'http'})[0],403)
        self.assertEqual(self.req('/api/state',local=True)[0],200)

    def test_password_minimum(self):
        page=self.req('/setup',local=True)[1]
        self.assertIn('至少 12 个字符'.encode(),page)
        self.assertIn(b'minlength="12"',page)
        password=secrets.token_hex(6)
        self.assertEqual(len(password),12)
        for invalid in (password[:-1],password[:-1]+' ',password*22):
            self.assertEqual(self.req('/setup',{'password':invalid},True)[0],400)
        self.assertFalse(self.local.setup.ready())
        self.assertEqual(self.req('/setup',{'password':password},True)[0],201)
        self.assertEqual(self.req('/login',{'password':password})[0],200)

    def test_shared_store_login_and_revocation(self):
        self.assertEqual(self.req('/setup',self.payload,True)[0],201)
        self.assertEqual(self.req('/setup',self.payload,True)[0],409)
        self.assertIn(b'data-mode="login"',self.req('/')[1])
        self.assertEqual(self.req('/login',{'password':'not-the-right-password'})[0],401)
        status,_,headers=self.req('/login',dict(self.payload,remember=True))
        self.assertEqual(status,200)
        header=headers['Set-Cookie']
        for value in ['HttpOnly','Secure','Path=/','SameSite=Lax','Max-Age=2592000',COOKIE]:
            self.assertIn(value,header)
        cookie=header.split(';')[0]
        self.assertTrue(json.loads(self.req('/mode.json',cookie=cookie)[1])['authenticated'])
        self.assertIn(b'workspace',self.req('/',cookie=cookie)[1])
        doc={'schema':1,'pages':{},'dbs':{},'name':'new'}
        self.assertEqual(self.req('/api/state',{'base':0,'doc':doc},cookie=cookie,method='PUT')[0],200)
        self.assertEqual(json.loads(self.req('/api/state',local=True)[1])['doc'],doc)
        data=b'video data'
        key=self.local.store.add_asset(io.BytesIO(data),len(data),'video/mp4')
        asset='/api/assets/'+key
        self.assertEqual(self.req(asset)[0],401)
        self.assertEqual(self.req(asset,cookie=cookie,headers={'Range':'bytes=2-4'})[:2],(206,data[2:5]))
        self.assertEqual(self.req('/logout',{},cookie=cookie,headers={'Origin':'https://bad.example.org'})[0],403)
        self.assertEqual(self.req('/logout',{},cookie=cookie)[0],200)
        self.assertEqual(self.req('/api/state',cookie=cookie)[0],401)
        self.assertEqual(self.req(asset,cookie=cookie)[0],401)
        self.assertEqual(self.req('/api/history',cookie=cookie)[0],401)
