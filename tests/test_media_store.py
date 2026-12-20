"""Upgrade checks run on a synthetic 1.0 database and independent restore trees."""
import hashlib
import io
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from ops.backup import recover
import notebook_api
import server


class TestFileStorage(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.src = self.root/'legacy'
        self.dest = self.root/'migrated'
        self.movie = b'video' * 220000
        self.key = hashlib.sha256(self.movie).hexdigest()
        self.part = b'a' * server.PART
        self.tail = b'final frame'
        self.fp = hashlib.sha256(b''.join(hashlib.sha256(b).digest() for b in (self.part,self.tail))).hexdigest()
        self.resume = Path('uploads')/(self.fp+'.part')
        old = server.Store(self.src)
        doc = notebook_api.new_doc()
        page = notebook_api.make_page(title='Archive')
        doc['pages'][page['id']] = page
        doc['home'] = page['id']
        page['blocks'] = [notebook_api.make_block('video', media={
            'name':'演示.mp4','mime':'video/mp4','asset':self.key})]
        old.write(0,doc,'with video')
        self.history = old.read()
        page['blocks'] = [notebook_api.make_block('text')]
        old.write(1,doc,'video removed')
        self.current = old.read()
        (self.src/self.resume).write_bytes(self.part)
        with old.connect() as con:
            con.executescript("""
                DROP TABLE assets;
                CREATE TABLE assets (id TEXT PRIMARY KEY,media TEXT,created INTEGER,size INTEGER);
                CREATE TABLE chunks (id TEXT,n INTEGER,content BLOB,PRIMARY KEY(id,n)) WITHOUT ROWID;
                INSERT INTO receipts VALUES ('req',1,'body',x'7b7d');
            """)
            for mime,data in [('video/mp4',self.movie),('image/png',b'unreferenced')]:
                key = hashlib.sha256(data).hexdigest()
                con.execute('INSERT INTO assets VALUES (?,?,?,?)',(key,mime,123,len(data)))
                for n,offset in enumerate(range(0,len(data),server.CHUNK)):
                    con.execute('INSERT INTO chunks VALUES (?,?,?)',(key,n,data[offset:offset+server.CHUNK]))
            con.execute('INSERT INTO completed VALUES (?,?)',('b'*64,self.key))

    def test_migration_keeps_every_version_and_partial(self):
        with self.assertRaisesRegex(ValueError,'Legacy'):
            server.Store(self.src)
        result = recover(self.src,self.dest)
        self.assertEqual((result['versions'],result['files'],result['partials']),(2,2,1))
        self.assertEqual((self.dest/'videos'/(self.key+'.mp4')).read_bytes(),self.movie)
        self.assertEqual(next((self.dest/'images').glob('*.png')).read_bytes(),b'unreferenced')
        store = server.Store(self.dest)
        self.assertEqual(store.read(1),self.history)
        self.assertEqual(store.read(),self.current)
        self.assertEqual(store.partial_info('b'*64)['id'],self.key)
        self.assertEqual(store.receipt('req'),('body',b'{}'))
        with store.connect() as con:
            self.assertFalse(con.execute("SELECT 1 FROM sqlite_master WHERE name='chunks'").fetchone())
        self.assertLess(store.path.stat().st_size,len(self.movie)//3)
        self.assertEqual(store.partial_info(self.fp)['offset'],len(self.part))
        result = store.partial(self.fp,len(self.part),len(self.part+self.tail),self.tail,'video/mp4')
        self.assertEqual(result['id'],hashlib.sha256(self.part+self.tail).hexdigest())
        self.assertEqual((self.src/self.resume).read_bytes(),self.part)
        self.assertFalse((self.dest/self.resume).exists())
        second = recover(self.src/'notebook.sqlite3',self.root/'second')
        self.assertEqual(second['files'],2)
        self.assertEqual(second['partials'],0)

    def test_bad_chunk_fails_without_touching_original(self):
        conn = sqlite3.connect(self.src/'notebook.sqlite3')
        with conn:
            conn.execute('UPDATE chunks SET content=zeroblob(length(content)) WHERE n=1')
        conn.close()
        with self.assertRaisesRegex(ValueError,'checksum'):
            recover(self.src,self.dest)
        self.assertFalse(self.dest.exists())
        self.assertEqual((self.src/self.resume).read_bytes(),self.part)
        with self.assertRaisesRegex(ValueError,'Legacy'):
            server.Store(self.src)

    def test_folder_backup_restore_missing_and_corrupt_files(self):
        recover(self.src,self.dest)
        run = subprocess.check_output([sys.executable,'-B',str(server.ROOT/'server.py'),
                                       'backup','--data',str(self.dest)],text=True)
        path = Path(run.strip())
        self.assertEqual(path.parent,self.dest/'backups')
        rel = Path('videos')/(self.key+'.mp4')
        self.assertFalse((path/rel).samefile(self.dest/rel))
        recovered = self.root/'full'
        recover(path,recovered)
        self.assertEqual(server.Store(recovered).read(1),self.history)
        self.assertEqual((recovered/rel).read_bytes(),self.movie)
        (path/rel).write_bytes(b'x'*len(self.movie))
        with self.assertRaises(ValueError):
            recover(path,self.root/'corrupt')
        (path/rel).unlink()
        with self.assertRaises(FileNotFoundError):
            recover(path,self.root/'incomplete')
        self.assertEqual((self.dest/rel).read_bytes(),self.movie)

    def test_types_dedup_ranges_and_path_rejection(self):
        store = server.Store(self.dest)
        for mime,folder,ext in [('image/jpeg','images','jpg'),('application/pdf','files','pdf'),
                                ('video/webm','videos','webm'),('audio/mpeg','files','mp3')]:
            data = mime.encode()
            key = store.add_asset(io.BytesIO(data),len(data),mime)
            self.assertEqual((self.dest/folder/(key+'.'+ext)).read_bytes(),data)
            self.assertEqual(store.add_asset(io.BytesIO(data),len(data),'image/png'),key)
            self.assertEqual(b''.join(store.segments(key,2,4)),data[2:5])
        self.assertEqual(len(list(self.dest.glob('*/*.*'))),4)
        with store.connect() as con:
            con.execute("UPDATE assets SET path='../notebook.sqlite3' WHERE id=?",(key,))
        with self.assertRaises(ValueError):
            store.asset(key)
