#!/usr/bin/env python3
"""Open a loopback-only SSH tunnel with existing SSH configuration."""
import argparse
import http.client
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import webbrowser


def watch_connection(active, connected, reconnect, sleep=time.sleep):
    """A user-started session only. An explicit stop cancels pending retries."""
    failures=0
    while active():
        if connected():
            failures=0
            sleep(2)
            continue
        if failures>=12:
            return
        for _ in range(min(60,2**failures)):
            if not active():
                return
            sleep(1)
        if active() and not connected():
            reconnect()
            failures+=1


def probe(port):
    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=2)
    try:
        conn.request('GET','/mode.json')
        answer=conn.getresponse()
        data=json.loads(answer.read())
        return data.get('app')=='boundless-notes' and data.get('mode')=='private'
    except (ValueError,OSError,http.client.HTTPException):
        return False
    finally:
        conn.close()


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('host',help='user@host or existing SSH alias')
    ap.add_argument('--port',type=int,default=18644)
    ap.add_argument('--remote-port',type=int,default=18644)
    ap.add_argument('--ensure',choices=['private','both'],help='Start only missing Boundless services on a managed Linux deployment')
    ap.add_argument('--open',action='store_true',help='Also open the private workspace')
    ap.add_argument('--reconnect',action='store_true',help='Retry an interrupted SSH session until explicitly stopped')
    ap.add_argument('--watch',action='store_true',help=argparse.SUPPRESS)
    ap.add_argument('--stop',action='store_true',help='Stop exactly the tunnel recorded by this launcher')
    args=ap.parse_args()
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.@-]*',args.host) or not all(0<p<65536 for p in (args.port,args.remote_port)):
        ap.error('Invalid host or port')
    base=Path(__file__).resolve().parents[1]/'.local'
    base.mkdir(exist_ok=True)
    record=base/('tunnel-'+str(args.port)+'.json')
    url='http://127.0.0.1:%d/'%args.port
    forward='127.0.0.1:%d:127.0.0.1:%d'%(args.port,args.remote_port)
    options=['ssh','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',
             '-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes',
             '-o','ControlMaster=no','-o','ControlPath=none']
    command=options+['-N','-L',forward,args.host]
    monitor=base/('watch-'+str(args.port)+'.json')
    watch_command=[sys.executable,'-B',str(Path(__file__).resolve()),args.host,
                   '--port',str(args.port),'--remote-port',str(args.remote_port),'--watch']
    def write_record(path,pid):
        tmp=path.with_suffix('.'+str(os.getpid())+'.tmp')
        with tmp.open('x') as out:
            json.dump({'pid':pid,'forward':forward,'host':args.host},out)
        os.replace(tmp,path)
    def watching():
        if monitor.is_symlink() or not monitor.is_file():
            return False
        try:
            state=json.loads(monitor.read_text())
            if state['forward']!=forward or state['host']!=args.host or state['pid']<=1:
                return False
            os.kill(state['pid'],0)
            return state['pid']
        except (KeyError,ValueError,ProcessLookupError,FileNotFoundError):
            return False
    def launch():
        with (base/'ssh.log').open('ab') as log:
            return subprocess.Popen(command,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=log,start_new_session=True)
    def managed_pid():
        if not record.is_file() or record.is_symlink():
            return None
        settings=json.loads(record.read_text())
        if settings.get('host')!=args.host or settings.get('forward')!=forward:
            return None
        pid=int(settings['pid'])
        if pid<=1:
            return None
        check=subprocess.run(['ps','-ww','-p',str(pid),'-o','command='],text=True,capture_output=True)
        if check.returncode==0 and check.stdout.strip()==' '.join(command):
            return pid
        return None
    if args.watch:
        # Only the process started by the launcher for this exact route is active.
        for _ in range(50):
            if watching()==os.getpid():
                break
            time.sleep(.1)
        else:
            return
        child=None
        def active():
            return watching()==os.getpid()
        def connected():
            if child is not None:
                return child.poll() is None and probe(args.port)
            return managed_pid() is not None
        def reconnect():
            nonlocal child
            if child is not None and child.poll() is None:
                return
            if not active() or managed_pid() is not None:
                return
            child=launch()
            write_record(record,child.pid)
            for _ in range(60):
                if not active() or child.poll() is not None or probe(args.port):
                    break
                time.sleep(.25)
        try:
            watch_connection(active,connected,reconnect)
        finally:
            if active():
                monitor.unlink(missing_ok=True)
            elif child is not None and child.poll() is None and managed_pid()==child.pid:
                child.terminate()
        return
    if args.stop:
        if watching():
            monitor.unlink(missing_ok=True)
        pid=managed_pid()
        if pid is not None:
            os.kill(pid,signal.SIGTERM)
            record.unlink()
            print('已关闭此项目的 SSH 连接。')
        else:
            print('原连接已结束或进程不匹配，未操作。')
        return
    if args.ensure:
        remote='cd /opt/boundless-notes && python3 -B current/ops/linux.py start '+args.ensure
        subprocess.run(options+[args.host,remote],stdin=subprocess.DEVNULL,check=True,timeout=35)
    if probe(args.port):
        if managed_pid() is None:
            raise RuntimeError('该端口已有一个未由此启动器管理的笔记服务。请检查连接目标或使用另一个 --port。')
    else:
        proc=launch()
        for _ in range(80):
            if proc.poll() is not None:
                raise RuntimeError('连接未建立，检查已有 SSH 权限和本机端口。详情见 .local/ssh.log。')
            if probe(args.port):
                write_record(record,proc.pid)
                break
            time.sleep(.15)
        else:
            if proc.poll() is None:
                proc.terminate()
            raise RuntimeError('未连接到私有笔记服务。')
    if args.reconnect and not watching():
        with (base/'ssh.log').open('ab') as log:
            watcher=subprocess.Popen(watch_command,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=log,start_new_session=True)
        write_record(monitor,watcher.pid)
    print(url,flush=True)
    if args.open:
        if sys.platform=='darwin':
            opened=subprocess.run(['open','-a','Microsoft Edge',url],check=False)
            if opened.returncode:
                webbrowser.open(url)
        else:
            webbrowser.open(url)


if __name__=='__main__':
    try:
        main()
    except (RuntimeError,subprocess.SubprocessError,OSError) as exc:
        print(str(exc),file=sys.stderr)
        sys.exit(1)
