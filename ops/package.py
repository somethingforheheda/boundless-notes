#!/usr/bin/env python3
"""Reproducible allowlisted source releases and runtime bundles. No notes or credentials."""
import argparse
import gzip
import hashlib
import io
from pathlib import Path
import tarfile
import zipfile
if __package__:
    from .standalone import generate
else:
    from standalone import generate

ROOT=Path(__file__).resolve().parents[1]
# Keep release inputs explicit, even inside docs and tests.
PUBLIC = """
app.js archive.js base.css blocks.js cells.js database.css database.js editor.css editor.js
formula.js history.js icons.js index.html boundless.svg layouts.js media.js motion.js motion.css migration.js model.js
navigation.js properties.js recents.js rich.js seed.js simple.js state.js storage.js
transfer.js ui.js uploads.js views.js
""".split()
DOCS = """
agents.md deploy.md guide.md migrate.md openapi.json
""".split()
TESTS = """
browser-storage.js browser-uploads.js browser_check.py cells.test.js client.test.js
formulas.test.js large_upload.py migration.test.js model.test.js recents.test.js test_api.py
test_backup.py test_media_store.py test_release.py test_server.py test_tunnel.py
test_web_access.py uploads.test.js motion.test.js browser-motion.js
""".split()
RUNTIME={'server.py','web_access.py','access.html','access.js','media_store.py','notebook_api.py','boundless.py','ops/__init__.py','ops/linux.py','ops/tunnel.py','ops/backup.py','ops/standalone.py','LICENSE'}
SOURCE={'README.md','README.en.md','CHANGELOG.md','SECURITY.md','CONTRIBUTING.md','.gitignore',
        '.dockerignore','package.json','Dockerfile','compose.yaml','ops/package.py','ops/deploy.py',
        'ops/verify.py','ops/backup.py','ops/standalone.py','ops/boundless-private.service','ops/boundless-browser.service',
        'ops/boundless-nginx.conf.example','ops/boundless-notes-private.service'}


def manifest(runtime=False):
    files=set(RUNTIME)
    files.update('public/'+name for name in PUBLIC)
    if not runtime:
        files.update(SOURCE)
        files.update('docs/'+name for name in DOCS)
        files.update('tests/'+name for name in TESTS)
    for name in sorted(files):
        f=ROOT/name
        if f.is_symlink() or not f.is_file() or ROOT not in f.resolve().parents:
            raise RuntimeError('Refusing invalid release path: '+name)
        yield name,f.read_bytes()


def bundle(runtime=False,as_zip=False):
    content=io.BytesIO()
    if as_zip:
        with zipfile.ZipFile(content,'w') as archive:
            for name,data in manifest(runtime):
                info=zipfile.ZipInfo('boundless-notes/'+name,(2026,1,1,0,0,0))
                info.external_attr=0o100644<<16
                archive.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED)
    else:
        with gzip.GzipFile(fileobj=content,mode='wb',mtime=0) as stream, tarfile.open(mode='w',fileobj=stream,format=tarfile.USTAR_FORMAT) as arc:
            for name,data in manifest(runtime):
                info=tarfile.TarInfo(name if runtime else 'boundless-notes/'+name)
                info.size=len(data)
                info.mode=0o644
                arc.addfile(info,io.BytesIO(data))
    return content.getvalue()


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--runtime',action='store_true',help='Only build the remote runtime archive.')
    ap.add_argument('--out',type=Path,default=ROOT/'dist')
    args=ap.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    names=['runtime.tar.gz'] if args.runtime else ['boundless-notes-1.4.0.zip','boundless-notes-1.4.0.tar.gz','boundless.html']
    lines=[]
    for name in names:
        data=generate().encode('utf-8') if name=='boundless.html' else bundle(args.runtime,name.endswith('zip'))
        (args.out/name).write_bytes(data)
        lines.append(hashlib.sha256(data).hexdigest()+'  '+name)
    (args.out/('runtime.sha256' if args.runtime else 'SHA256SUMS.txt')).write_text('\n'.join(lines)+'\n')
    print('\n'.join(lines))


if __name__=='__main__':
    main()
