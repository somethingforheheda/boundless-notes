#!/usr/bin/env python3
"""Copy a release over existing SSH to an isolated project directory on Linux."""
import argparse
import hashlib
import re
import subprocess
import sys
from package import bundle

# The remote code reads the archive from stdin. No shell expansion of its contents.
REMOTE=r"""
import os, io, hashlib, pathlib, sys, tarfile, subprocess, tempfile, shutil, time
root=pathlib.Path('/opt/boundless-notes')
if not root.exists() and pathlib.Path('/opt/inkstone-notes/.inkstone-project').is_file():
    raise RuntimeError('Migrate the existing notebook directory before deploying to a new path.')
if root.is_symlink() or root.resolve()!=root:
    raise RuntimeError('Unexpected project path')
root.mkdir(exist_ok=True)
marker=root/'.boundless-project'
if any(root.iterdir()) and (not marker.is_file() or marker.read_text()!='boundless-notes\n'):
    raise RuntimeError('Existing directory is not managed by Boundless')
if not marker.is_file():
    marker.write_text('boundless-notes\n')
os.chdir(root)
target=sys.argv[1]
mode=sys.argv[2]
if mode not in ('private','both','browser'):
    raise ValueError('Invalid mode')
data=sys.stdin.buffer.read()
if hashlib.sha256(data).hexdigest()!=target:
    raise RuntimeError('Bundle integrity check failed')
releases=root/'releases'
if releases.is_symlink():
    raise RuntimeError('Unexpected releases directory')
releases.mkdir(exist_ok=True)
release=releases/target[:16]
if release.is_symlink():
    raise RuntimeError('Unexpected release path')
if not release.exists():
    with tempfile.TemporaryDirectory(dir=releases) as temp:
        work=pathlib.Path(temp)/'app'
        work.mkdir()
        with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as tar:
            for info in tar:
                path=work/info.name
                if not info.isfile() or work not in path.resolve().parents:
                    raise RuntimeError('Invalid archive member')
                path.parent.mkdir(exist_ok=True,parents=True)
                with tar.extractfile(info) as source, path.open('xb') as dest:
                    shutil.copyfileobj(source,dest)
        subprocess.run([sys.executable,'-B','-c','import server,notebook_api,boundless; assert server.WEB.is_dir()'],check=True,cwd=work)
        work.rename(release)
if sys.argv[3]=='stage':
    print('Staged release',target[:16],flush=True)
    sys.exit(0)
database=root/'data'/'notebook.sqlite3'
if mode!='browser' and database.is_file():
    import sqlite3, contextlib
    with contextlib.closing(sqlite3.connect(database.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='chunks'").fetchone():
            raise RuntimeError('Stage the release with --stage-only and migrate the old data directory first. See docs/deploy.md.')
cur=root/'current'
prev=cur.resolve() if cur.is_symlink() else None
if prev and prev.parent!=releases:
    raise RuntimeError('Unexpected current target')
def point(p):
    pending=root/('.switch-'+str(os.getpid()))
    pending.symlink_to(p.relative_to(root))
    os.replace(pending,cur)
def manage(action):
    subprocess.run([sys.executable,'-B','current/ops/linux.py',action,mode],check=True)
if prev==release:
    manage('start')
else:
    point(release)
    try:
        manage('preflight')
        manage('restart' if prev else 'start')
    except Exception:
        if prev:
            point(prev)
            manage('restart')
        raise
manage('status')
print('Release',target[:16],flush=True)
"""


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('host',help='Existing SSH alias or user@host. Requires permission to manage project units.')
    parser.add_argument('--mode',choices=['private','both','browser'],default='private')
    parser.add_argument('--stage-only',action='store_true',help='Upload and verify the release without changing running services')
    args=parser.parse_args()
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.@-]*',args.host):
        parser.error('Expected an SSH alias or user@host.')
    import shlex
    raw=bundle(runtime=True)
    digest=hashlib.sha256(raw).hexdigest()
    cmd='python3 -B -c '+shlex.quote(REMOTE)+' '+digest+' '+args.mode+' '+('stage' if args.stage_only else 'activate')
    result=subprocess.run(['ssh','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',args.host,cmd],input=raw,timeout=120)
    return result.returncode


if __name__=='__main__':
    sys.exit(main())
