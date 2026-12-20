"""Read-only release checks for the configured application endpoints."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit
from standalone import web_assets


def verify(url, expected, assets=False):
    site=urlsplit(url)
    if site.scheme not in ('https','http') or not site.hostname or site.path not in ('','/') or site.username:
        raise ValueError('Pass the base URL of this Boundless site')
    if expected=='private' and site.hostname not in ('localhost','127.0.0.1'):
        raise ValueError('Use the local address of the private service or SSH tunnel')
    base=Path(__file__).resolve().parents[1]/'public'
    def get(path,status=200):
        conn=(http.client.HTTPSConnection if site.scheme=='https' else http.client.HTTPConnection)(
            site.hostname,site.port,timeout=15)
        try:
            conn.request('GET',path,headers={'X-Boundless':'1'})
            response=conn.getresponse()
            body=response.read()
            if response.status!=status:
                raise ValueError('%s: unexpected HTTP %d' % (path,response.status))
            return body
        finally:
            conn.close()
    settings=json.loads(get('/mode.json'))
    if settings.get('app')!='boundless-notes' or settings['mode']!=expected:
        raise ValueError('Unexpected mode')
    if expected=='private':
        rev=json.loads(get('/api/revision'))['rev']
        schema=json.loads(get('/api/v1/tools'))['tools']
        if not any(t['name']=='create_page' for t in schema):
            raise ValueError('Missing note operations')
        print('private revision',rev,'tools',len(schema))
    else:
        for path in ['/api/state','/api/v1/tools','/api/revision','/api/history','/server.py','/data/notebook.sqlite3']:
            get(path,404)
        print('browser-only: state, tools, history, source and SQLite routes are absent')
    bundles=web_assets(settings)
    if get('/')!=bundles.pop('/'):
        raise ValueError('App shell differs from local version')
    for path,contents in bundles.items():
        if get(path)!=contents:
            raise ValueError('Bundle mismatch: '+path)
    print('HTML, CSS and JavaScript bundles verified')
    if assets:
        files=sorted(f for f in base.iterdir() if f.suffix in ('.js','.css','.svg','.html','.woff2') and not f.name.startswith('.'))
        def identical(f):
            data=get('/'+f.name)
            if hashlib.sha256(data).digest()!=hashlib.sha256(f.read_bytes()).digest():
                raise ValueError('Release mismatch: '+f.name)
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(identical,files))
        print(len(files),'frontend assets match local release')
    print(expected,settings['version'],'OK')


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--private',help='Private URL on localhost')
    ap.add_argument('--browser',help='Static-only website URL')
    ap.add_argument('--assets',action='store_true')
    args=ap.parse_args()
    if not args.private and not args.browser:
        ap.error('Provide --browser and/or --private')
    for mode in ('private','browser'):
        if getattr(args,mode):
            verify(getattr(args,mode),mode,args.assets)
