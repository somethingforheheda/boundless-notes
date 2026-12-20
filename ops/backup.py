#!/usr/bin/env python3
"""Stream portable .ink backups. Recovery writes a NEW directory, never a live database."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import server
import media_store

MAGIC=b'INKSTONE1\n'


def collect(value,result=None):
    if result is None:
        result={}
    if isinstance(value,dict):
        if isinstance(value.get('asset'),str):
            result.setdefault(value['asset'],[]).append(value)
        for child in value.values():
            collect(child,result)
    elif isinstance(value,list):
        for child in value:
            collect(child,result)
    return result


def source(path):
    if not (path/'notebook.sqlite3').is_file():
        raise ValueError('No notebook.sqlite3 in data directory')
    return server.Store(path)


def create(folder,out):
    if out.exists() or out.is_symlink():
        raise FileExistsError('Output exists, choose another filename')
    store=source(folder)
    head=json.loads(store.read())
    if not head['doc']:
        raise ValueError('Empty workspace. Open it once before making a backup.')
    files=[]
    for key,items in collect(head['doc']).items():
        metadata=store.asset(key)
        if not metadata:
            raise ValueError('Missing asset '+key)
        mime,size=metadata
        files.append(dict(key=key,size=size,name=items[0].get('name','file'),mime=items[0].get('mime') or mime))
    manifest=server.encode({'format':'inkstone-v1','doc':head['doc'],'media':files})
    with tempfile.NamedTemporaryFile(dir=out.parent) as tmp:
        tmp.write(MAGIC+b'%010d\n'%len(manifest)+manifest)
        for entry in files:
            digest=hashlib.sha256()
            for segment in store.segments(entry['key'],0,entry['size']-1):
                digest.update(segment)
                tmp.write(segment)
            if digest.hexdigest()!=entry['key']:
                raise ValueError('Asset verification failed: '+entry['key'])
        tmp.flush()
        import os
        os.fsync(tmp.fileno())
        os.link(tmp.name,out)
    return dict(revision=head['rev'],pages=len(head['doc']['pages']),files=len(files),bytes=out.stat().st_size)


def manifest(reader):
    prefix=reader.read(21)
    if not re.fullmatch(rb'INKSTONE1\n[0-9]{10}\n',prefix):
        raise ValueError('Not a Boundless backup')
    length=int(prefix[10:20])
    if server.MAX_DOCUMENT and length>server.MAX_DOCUMENT+2097152:
        raise ValueError('Manifest exceeds INK_MAX_WORKSPACE_BYTES')
    data=json.loads(reader.read(length))
    if data.get('format')!='inkstone-v1' or not server.validate(data.get('doc')):
        raise ValueError('Workspace validation failed')
    refs=collect(data['doc'])
    files=data.get('media')
    if not isinstance(files,list) or len(refs)!=len(files) or set(refs)!={x['key'] for x in files}:
        raise ValueError('Incomplete attachment list')
    for entry in files:
        if type(entry.get('size')) is not int or entry['size']<=0:
            raise ValueError('Invalid size')
    return data['doc'],files,refs


def inspect(archive,dest=None):
    with archive.open('rb') as fp:
        doc,files,refs=manifest(fp)
        if fp.tell()+sum(x['size'] for x in files)!=archive.stat().st_size:
            raise ValueError('Truncated or malformed archive')
        for entry in files:
            if dest:
                key=dest.add_asset(fp,entry['size'],entry.get('mime','application/octet-stream'))
                for ref in refs[entry['key']]:
                    ref['asset']=key
            else:
                digest=hashlib.sha256()
                remaining=entry['size']
                while remaining:
                    chunk=fp.read(min(remaining,server.CHUNK))
                    if not chunk:
                        raise ValueError('Truncated media')
                    digest.update(chunk)
                    remaining-=len(chunk)
                key=digest.hexdigest()
            if re.fullmatch('[a-f0-9]{64}',entry['key']) and key!=entry['key']:
                raise ValueError('Attachment checksum mismatch')
        if dest:
            ok,_=dest.write(0,doc,'Restore .ink backup')
            if not ok:
                raise ValueError('Unexpected existing data')
        return dict(pages=len(doc['pages']),files=len(files),bytes=archive.stat().st_size)


def recover(archive,directory):
    if directory.is_symlink() or directory.exists():
        raise FileExistsError('Refusing to overwrite a directory. Use a new path.')
    with tempfile.TemporaryDirectory(dir=directory.parent) as work:
        staging=Path(work)/'restore'
        if archive.suffix=='.ink':
            result=inspect(archive,server.Store(staging))
        else:
            staging.mkdir(mode=0o700)
            database = archive/'notebook.sqlite3' if archive.is_dir() else archive
            result = media_store.snapshot(database, staging/'notebook.sqlite3',
                                          parts=archive.is_dir(), reserve=server.MIN_FREE)
            store=server.Store(staging)
            head=json.loads(store.read())
            if head['rev'] and not server.validate(head['doc']):
                raise ValueError('Invalid workspace data')
            result.update(revision=head['rev'],pages=len(head['doc']['pages']) if head['doc'] else 0)
        if directory.exists():
            raise FileExistsError('Output exists')
        staging.rename(directory)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    actions=parser.add_subparsers(dest='command',required=True)
    save=actions.add_parser('export',help='Create an .ink file containing the current workspace and its attachments')
    save.add_argument('--data',type=Path,default=ROOT/'data')
    save.add_argument('output',type=Path)
    test=actions.add_parser('check',help='Check .ink structure and available media digests without writing data')
    test.add_argument('archive',type=Path)
    restore=actions.add_parser('restore',help='Restore .ink, a server snapshot directory or legacy SQLite into a new directory')
    restore.add_argument('archive',type=Path)
    restore.add_argument('destination',type=Path)
    a=parser.parse_args()
    if a.command=='export':
        result=create(a.data,a.output)
    elif a.command=='check':
        result=inspect(a.archive)
    else:
        result=recover(a.archive,a.destination)
    print(json.dumps(result,ensure_ascii=False))


if __name__=='__main__':
    try:
        main()
    except (OSError,ValueError,KeyError,sqlite3.Error,TypeError) as exc:
        print(str(exc),file=sys.stderr)
        sys.exit(1)
