import concurrent.futures
import contextlib
import hashlib
import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
import server


class TestNotebook(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.public = self.start('browser')
        self.private = self.start('private')
        self.doc = dict(schema=1, pages={'p': dict(id='p', title='笔记 🪶', blocks=[])}, dbs={})

    def start(self, mode):
        service = server.make_server(mode, 0, self.root)
        thread = threading.Thread(target=service.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(service.server_close)
        self.addCleanup(service.shutdown)
        return service

    def request(self, path, method='GET', body=None, target=None, headers=None):
        with contextlib.closing(http.client.HTTPConnection(*(target or self.private).server_address, timeout=5)) as c:
            if isinstance(body, dict):
                body = json.dumps(body).encode()
            c.request(method, path, body, headers if headers is not None else {'X-Boundless':'1', 'Content-Type':'application/json'})
            r = c.getresponse()
            data = r.read()
            if data and r.getheader('Content-Type').startswith('application/json'):
                data = json.loads(data)
            return r.status, data

    def save(self, base=0, doc=None):
        return self.request('/api/state','PUT', {'doc':doc or self.doc, 'base':base, 'label':'测试'})

    def test_browser_static_only(self):
        self.assertEqual(self.request('/mode.json',target=self.public)[1]['mode'], 'browser')
        self.assertEqual(self.request('/mode.json')[1]['mode'], 'private')
        self.assertIsNone(self.public.store)
        self.assertEqual(self.request('/',target=self.public)[0],200)
        for asset in ('favicon.ico','apple-touch-icon.png','boundless.svg'):
            self.assertEqual(self.request('/'+asset+'?v=2',target=self.public)[0],200)
        for p in ['/api/state', '/api/history','/api/assets/'+'a'*64,'/../server.py','/notebook.sqlite3','/.git/config','/%2e%2e/data/notebook.sqlite3','//otherhost/api/state']:
            self.assertEqual(self.request(p,target=self.public)[0],404)
        for m in ['PUT', 'POST']:
            self.assertEqual(self.request('/api/state',m,{'base':0,'doc':self.doc},self.public)[0],404)
        self.assertEqual(self.private.store.current(),0)

    def test_bundles_match_mode_and_never_include_workspace(self):
        from ops.standalone import generate
        self.assertEqual(self.save(),(200,{'rev':1}))
        scripts=[]
        for site in (self.public,self.private):
            entry=self.request('/',target=site)[1]
            self.assertEqual(entry,site.bundles['/'])
            self.assertNotIn(b'./app.js',entry)
            self.assertIn(b'script defer',entry)
            self.assertEqual(len(site.bundles),3)
            for url,expected in site.bundles.items():
                if url=='/':
                    continue
                self.assertIn(url.encode(),entry)
                self.assertIn(hashlib.sha256(expected).hexdigest()[:24],url)
                status,body=self.request(url,target=site)
                self.assertEqual((status,body),(200,expected))
                self.assertNotIn(self.doc['pages']['p']['title'].encode(),body)
                if url.endswith('.js'):
                    scripts.append(url)
                    self.assertIn(('const config='+json.dumps(site.settings,sort_keys=True)).encode(),body)
        self.assertNotEqual(*scripts)
        self.assertEqual(self.request(scripts[1],target=self.public)[0],404)
        self.assertEqual(self.request(scripts[0],target=self.private)[0],404)
        isolated=generate()
        self.assertIn('"mode": "browser"',isolated)
        self.assertNotIn("fetch('/mode.json'",isolated)
        self.assertNotIn('<script defer src=',isolated)

    def test_private_boundary(self):
        self.assertEqual(self.private.server_address[0],'127.0.0.1')
        for headers in [{}, {'Host':'evil.invalid','X-Boundless':'1'}, {'Origin':'http://other.invalid','X-Boundless':'1'}, {'Sec-Fetch-Site':'cross-site','X-Boundless':'1'}]:
            self.assertEqual(self.request('/api/state',headers=headers)[0],403)
        self.assertEqual(self.request('/api/state','PUT',{'base':0,'doc':self.doc},headers={'X-Boundless':'1','Content-Type':'text/plain'})[0],415)
        self.assertEqual(self.request('/api/state','PUT', b'{{')[0],400)
        self.assertEqual(self.save(0,{'schema':-5})[0],422)

    def test_writes_history_and_backup(self):
        self.assertEqual(self.save(),(200,{'rev':1}))
        self.assertEqual(self.save(),(409,{'rev':1}))
        self.assertEqual(self.request('/api/state')[1]['doc'],self.doc)
        next_doc = {**self.doc,'name':'next'}
        self.assertEqual(self.save(1,next_doc)[0],200)
        self.assertEqual(self.request('/api/history/1')[1]['doc'],self.doc)
        self.assertEqual(self.request('/api/history/7')[0],404)
        self.assertEqual(self.request('/api/revision')[1]['rev'],2)
        self.assertEqual(len(self.request('/api/history')[1]),2)
        backup = self.root/'copy'
        backup.mkdir()
        self.private.store.backup(backup/'notebook.sqlite3')
        self.assertEqual(json.loads(server.Store(backup).read())['doc'],next_doc)
        self.assertEqual(self.request('/server.py')[0],404)

    def test_conflicting_writers(self):
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            codes = list(pool.map(lambda _: self.save()[0], range(6)))
        self.assertEqual(codes.count(200),1)
        self.assertEqual(codes.count(409),5)

    def test_state_delta_and_page_order(self):
        self.save()
        p={'id':'page2','title':'New page','blocks':[],'props':{}}
        patch={'pages':{'page2':p},'page_order':['page2','p']}
        self.assertEqual(self.request('/api/state','PUT',{'base':1,'delta':patch})[0],200)
        self.assertEqual(self.request('/api/state','PUT',{'base':1,'delta':patch})[0],409)
        next_doc=self.request('/api/state')[1]['doc']
        self.assertEqual(list(next_doc['pages']),['page2','p'])
        self.assertEqual(next_doc['pages']['p'],self.doc['pages']['p'])
        self.assertEqual(self.request('/api/state','PUT',{'base':2,'delta':{'page_order':[]}})[0],400)
        self.assertEqual(self.request('/api/state','PUT',{'base':2,'delta':{'pages':{'page2':None}}})[0],200)
        self.assertEqual(self.request('/api/state')[1]['doc'],self.doc)

    def test_asset_isolation(self):
        data = b'0123456789'
        def upload():
            return self.request('/api/assets','POST',data,headers={'Content-Type':'video/mp4','X-Boundless':'1'})
        code, meta = upload()
        self.assertEqual(code,201)
        self.assertEqual(upload()[1],meta)
        url = '/api/assets/'+meta['id']
        self.assertEqual(self.request(url), (200,data))
        self.assertEqual(self.request(url, headers={'Range':'bytes=1-4'}),(206,data[1:5]))
        self.assertEqual(self.request(url,target=self.public)[0],404)
        self.assertEqual(self.request(url,headers={'Sec-Fetch-Site':'cross-site'})[0],403)

    def test_compaction(self):
        store = self.private.store
        for base in range(110):
            self.assertEqual(store.write(base,self.doc,'note'),(True,base+1))
        self.assertLess(len(store.history()),85)
        self.assertEqual(store.current(),110)

    def test_large_video_ranges_and_backup(self):
        data = bytes(range(256)) * (25 * 4096 + 123)
        code, meta = self.request('/api/assets', 'POST', data, headers={'Content-Type':'video/mp4','X-Boundless':'1'})
        self.assertEqual(code,201)
        url = '/api/assets/'+meta['id']
        boundary = server.CHUNK * 25
        self.assertEqual(self.request(url,headers={'Range':'bytes=%d-%d'%(boundary-11,boundary+499)}),
                         (206,data[boundary-11:boundary+500]))
        self.assertEqual(self.request(url,headers={'Range':'bytes=-3456'}),(206,data[-3456:]))
        self.assertEqual(self.request(url,headers={'Range':'bytes=35000000-'})[0],416)
        self.assertEqual(self.request(url),(200,data))
        backup = self.root/'media-copy'
        backup.mkdir()
        self.private.store.backup(backup/'notebook.sqlite3')
        dest = server.Store(backup)
        self.assertEqual(b''.join(dest.segments(meta['id'],0,len(data)-1)),data)

    def test_resumable_upload(self):
        parts=[b'A'*server.PART,b'B'*server.PART,b'final']
        total=sum(map(len,parts))
        key=hashlib.sha256(b''.join(hashlib.sha256(x).digest() for x in parts)).hexdigest()
        url='/api/uploads/'+key
        def put(i,part=None):
            start=i*server.PART
            end=start+len(parts[i])-1
            return self.request(url,'PUT',part or parts[i],headers={
                'X-Boundless':'1','Content-Type':'video/mp4','Content-Range':'bytes %d-%d/%d'%(start,end,total)})
        self.assertEqual(put(1)[0],409)
        self.assertEqual(put(0),(200,{'offset':server.PART}))
        self.private.store=server.Store(self.root)
        self.assertEqual(self.request(url),(200,{'offset':server.PART}))
        self.assertEqual(put(1)[0],200)
        self.assertEqual(put(2,b'wrong')[0],422)
        self.assertEqual(self.request(url)[1]['offset'],0)
        self.assertEqual(put(0)[0],200)
        self.assertEqual(put(1)[0],200)
        status,info=put(2)
        self.assertEqual(status,201)
        self.assertEqual(info['offset'],total)
        self.assertEqual(self.request(url)[1]['id'],info['id'])
        self.assertEqual(put(2)[1],info)
        self.assertEqual(self.request('/api/assets/'+info['id']),(200,b''.join(parts)))
        self.assertEqual(self.request(url,target=self.public)[0],404)
        self.assertEqual(self.request(url,headers={})[0],403)
        self.assertEqual(list((self.root/'uploads').glob('*.part')),[])


if __name__ == '__main__':
    unittest.main()
