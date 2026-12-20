#!/usr/bin/env python3
"""Project-only service management for a Linux host with Python 3 and systemd.

No global unit files are written. Never stops or replaces an unrecognized unit.
Run from the project folder, or pass --root for a versioned deployment.
"""
import argparse
import json
import os
from pathlib import Path
import pwd
import socket
import subprocess
import sys
import time
import urllib.request

PORTS={'browser':18643,'private':18644}
NAMES={mode:'boundless-notes-'+mode+'.service' for mode in PORTS}


def root_paths(folder):
    root=folder.resolve()
    if root==Path('/') or not root.is_dir():
        raise RuntimeError('Expected an existing project directory')
    active=root/'current' if (root/'current').is_symlink() else root
    if active!=root and active.resolve().parent!=root/'releases':
        raise RuntimeError('Unexpected release location')
    if not all((active/f).is_file() for f in ('server.py','notebook_api.py','public/index.html','ops/linux.py')):
        raise RuntimeError('Not a Boundless project')
    return root,active


def identity(root,mode):
    return 'Boundless | '+mode+' | '+str(root)


def inspect(root,mode):
    info=subprocess.run(['systemctl','show',NAMES[mode],'--property=LoadState,ActiveState,WorkingDirectory,Description,MainPID,SubState,FragmentPath'],
                        capture_output=True,text=True)
    state=dict(s.split('=',1) for s in info.stdout.splitlines() if '=' in s)
    if not state.get('LoadState'):
        raise RuntimeError('No systemd service manager is available')
    if state['LoadState']!='not-found' and (state.get('Description')!=identity(root,mode)
            or Path(state.get('WorkingDirectory','/')).resolve()!=root):
        raise RuntimeError('Service identity mismatch. Refusing to modify '+NAMES[mode])
    return state

def installed(state,mode):
    return state.get('FragmentPath')=='/etc/systemd/system/'+NAMES[mode]


def healthy(mode):
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open('http://127.0.0.1:%d/mode.json'%PORTS[mode],timeout=2) as r:
            info=json.load(r)
        return info.get('app')=='boundless-notes' and info.get('mode')==mode
    except (OSError,ValueError):
        return False


def check_port(mode):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        sock.bind(('0.0.0.0' if mode=='browser' else '127.0.0.1',PORTS[mode]))


def ensure_data(root,owner):
    folder=root/'data'
    if folder.is_symlink():
        raise RuntimeError('Refusing a symlink for application data')
    if not folder.exists():
        folder.mkdir(mode=0o700)
        os.chown(folder,owner.pw_uid,owner.pw_gid)
    if not folder.is_dir() or folder.stat().st_uid!=owner.pw_uid:
        raise RuntimeError('Existing data directory has a different owner. Leave it unchanged.')
    return folder


def start(root,active,mode):
    state=inspect(root,mode)
    if state['ActiveState']=='active' and healthy(mode):
        print(mode,'already active')
        return
    if installed(state,mode):
        subprocess.run(['systemctl','start',NAMES[mode]],check=True)
        for _ in range(36):
            if healthy(mode):
                print(mode,'ready',PORTS[mode])
                return
            time.sleep(.2)
        raise RuntimeError('Installed project service failed its health check: '+mode)
    if state['LoadState']!='not-found':
        raise RuntimeError('An existing Boundless unit is not ready. Check its status.')
    check_port(mode)
    owner=pwd.getpwnam('nobody')
    command=['systemd-run','--unit='+NAMES[mode],'--collect','--quiet','--service-type=exec',
             '--description='+identity(root,mode),'--working-directory='+str(root),
             '--uid='+str(owner.pw_uid),'--gid='+str(owner.pw_gid),
             '--property=Restart=on-failure','--property=RestartSec=3',
             '--property=CPUQuota=60%','--property=TasksMax=40',
             '--property=MemoryMax='+('384M' if mode=='private' else '112M'),
             sys.executable,'-B','-u',str(active/'server.py'),mode,'--port',str(PORTS[mode])]
    if mode=='private':
        command.extend(['--data',str(ensure_data(root,owner))])
    else:
        command.extend(['--public-bind','0.0.0.0'])
    subprocess.run(command,check=True)
    for i in range(36):
        if healthy(mode):
            print(mode,'ready',PORTS[mode])
            return
        time.sleep(0.2)
    raise RuntimeError('Project service failed its health check: '+mode)


def stop(root,mode):
    state=inspect(root,mode)
    if state['LoadState']=='not-found':
        return
    subprocess.run(['systemctl','stop',NAMES[mode]],check=True)
    for i in range(36):
        current=inspect(root,mode)
        if current['LoadState']=='not-found' or (installed(current,mode) and current['ActiveState']=='inactive'):
            print(mode,'stopped')
            return
        time.sleep(.2)
    raise RuntimeError('Unit still registered: '+mode)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('action',choices=['start','status','stop','restart','preflight'])
    ap.add_argument('mode',choices=['private','browser','both'],nargs='?',default='private')
    ap.add_argument('--root',type=Path,default=Path.cwd())
    options=ap.parse_args()
    root,active=root_paths(options.root)
    modes=('private','browser') if options.mode=='both' else (options.mode,)
    states={m:inspect(root,m) for m in modes}
    for mode,state in states.items():
        if options.action=='preflight':
            if state['LoadState']=='not-found':
                check_port(mode)
            print(mode,'preflight ok')
        if options.action=='status':
            print(json.dumps(dict(mode=mode,active=state['ActiveState'],pid=state.get('MainPID'),
                                  healthy=healthy(mode),port=PORTS[mode],root=str(root))))
        if options.action in ('stop','restart'):
            stop(root,mode)
        if options.action in ('start','restart'):
            start(root,active,mode)


if __name__=='__main__':
    try:
        main()
    except (RuntimeError, OSError, subprocess.CalledProcessError) as exc:
        print(str(exc),file=sys.stderr)
        sys.exit(1)
