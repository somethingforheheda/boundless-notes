#!/usr/bin/env python3
"""Pack the browser-only edition as one static HTML file using Python's standard library.

This tiny linker is intentionally specific to this app's single-line named imports.
It rejects missing names, circular dependencies and unrecognized module syntax.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parents[1]
WEB=ROOT/'public'
IMPORT=re.compile(r"^import \{([^{}]+)\} from '\./([a-z-]+\.js)'[ \t]*$",re.M)
EXPORT=re.compile(r'^export (?:async )?(?:function|class|const) ([$\w]+)',re.M)
REEXPORT=re.compile(r'^export \{([^{}]+)\}[ \t]*$',re.M)


def link(settings=None):
    done={}
    pending=set()
    output=['"use strict";\nconst modules = Object.create(null);']
    def visit(name):
        if name in done:
            return
        if name in pending:
            raise ValueError('Cycle at '+name)
        pending.add(name)
        src=(WEB/name).read_text(encoding='utf-8')
        dependencies=[]
        for fields,target in IMPORT.findall(src):
            visit(target)
            names=set(s.strip() for s in fields.split(','))
            if names-done[target]:
                raise ValueError('Missing exports in '+target+': '+repr(names-done[target]))
            dependencies.append('const {'+fields+'}=modules['+json.dumps(target)+'];')
        exports=set(EXPORT.findall(src))
        for fields in REEXPORT.findall(src):
            exports.update(s.strip() for s in fields.split(','))
        src=REEXPORT.sub('',IMPORT.sub('',src))
        src=re.sub(r'^export (?=(?:async )?(?:function|class|const) )','',src,flags=re.M)
        if re.search(r'^(import|export) ',src,re.M):
            raise ValueError('Unsupported import or export in '+name)
        if name=='storage.js':
            config=settings or {'app':'boundless-notes','mode':'browser','maxFile':0,'maxDocument':0,
                                'partBytes':0,'delta':False,'version':'1.4.0'}
            line="const config=await fetch('/mode.json',{cache:'no-store'}).then(r=>r.json())"
            if src.count(line)!=1:
                raise ValueError('Mode configuration changed')
            src=src.replace(line,'const config='+json.dumps(config,sort_keys=True))
        output.extend(['modules['+json.dumps(name)+']=(()=>{',*dependencies,src,'return {'+','.join(sorted(exports))+'};\n})();'])
        done[name]=exports
        pending.remove(name)
    visit('app.js')
    return '\n'.join(output)


def assets(settings=None):
    html=(WEB/'index.html').read_text(encoding='utf-8')
    script=link(settings)
    stylesheet='\n'.join((WEB/file).read_text(encoding='utf-8') for file in re.findall(r'<link rel="stylesheet" href="\./([^"]+)">',html))
    if '</script' in script.lower() or '</style' in stylesheet.lower():
        raise ValueError('Unexpected HTML closing tag')
    html=re.sub(r'  <link rel="stylesheet"[^\n]+\n','',html)
    for filename,mime in [('boundless.svg','image/svg+xml'),('apple-touch-icon.png','image/png'),('favicon.ico','image/x-icon')]:
        logo='data:'+mime+';base64,'+base64.b64encode((WEB/filename).read_bytes()).decode()
        html=html.replace('href="/'+filename+'?v=2"','href="'+logo+'"').replace('src="./'+filename+'?v=2"','src="'+logo+'"')
    return html,script,stylesheet


def web_assets(settings):
    """Avoid serial module requests on high-latency links. Only public settings are bundled."""
    html,script,css=assets(settings)
    files={}
    def resource(text,suffix):
        raw=text.encode('utf-8')
        url='/static/'+hashlib.sha256(raw).hexdigest()[:24]+suffix
        files[url]=raw
        return url
    script_url=resource(script,'.js')
    css_url=resource(css,'.css')
    html=html.replace('<script type="module" src="./app.js"></script>','')
    html=html.replace('</head>', '  <link rel="stylesheet" href="'+css_url+'">\n'
                                '  <script defer src="'+script_url+'"></script>\n</head>')
    files['/']=html.encode('utf-8')
    return files


def generate():
    html,script,stylesheet=assets()
    digest=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    policy=("default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-"+digest+"'; "
            "style-src 'unsafe-inline'; img-src data: blob: https:; media-src blob: https:; "
            "frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://player.bilibili.com; connect-src 'none'")
    meta='<meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer">'
    html=html.replace('<meta charset="utf-8">','<meta charset="utf-8">'+meta)
    html=html.replace('</head>','<style>'+stylesheet+'</style>\n</head>')
    return html.replace('<script type="module" src="./app.js"></script>','<script>'+script+'</script>')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',nargs='?',type=Path,default=ROOT/'dist'/'boundless.html')
    args=parser.parse_args()
    args.output.parent.mkdir(exist_ok=True,parents=True)
    args.output.write_bytes(generate().encode('utf-8'))
    print(str(args.output),args.output.stat().st_size)
