from pathlib import Path
import tempfile
import io
import json
import unittest
from ops.backup import create,inspect,recover
from server import Store
from notebook_api import new_doc,make_block,make_page


class TestBackups(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.source=self.root/'source'
        self.store=Store(self.source)
        self.file=self.root/'workspace.ink'
        self.restore=self.root/'recovered'
        self.media=b'png-data'*134000
        key=self.store.add_asset(io.BytesIO(self.media),len(self.media),'image/png')
        self.doc=new_doc()
        p=make_page(title='Archive 📷')
        p['blocks']=[make_block('image',media={'name':'image.png','asset':key,'mime':'image/png'})]
        p['cover']=p['blocks'][0]['media']
        self.doc['pages'][p['id']]=p
        self.doc['home']=p['id']
        self.store.write(0,self.doc,'first')
        self.store.write(1,self.doc,'second')

    def test_backups_and_no_overwrite(self):
        self.assertEqual(create(self.source,self.file)['files'],1)
        self.assertEqual(inspect(self.file)['files'],1)
        with self.assertRaises(FileExistsError):
            create(self.source,self.file)
        recover(self.file,self.restore)
        self.assertEqual(json.loads(Store(self.restore).read())['doc'],self.doc)
        self.assertEqual(Store(self.restore).current(),1)
        with self.assertRaises(FileExistsError):
            recover(self.file,self.source)
        self.assertEqual(self.store.current(),2)

    def test_checksum_and_truncation(self):
        create(self.source,self.file)
        data=self.file.read_bytes()
        self.file.write_bytes(data[:-1]+b'\xff')
        with self.assertRaises(ValueError):
            recover(self.file,self.restore)
        self.assertFalse(self.restore.exists())
        self.file.write_bytes(data[:-33])
        with self.assertRaises(ValueError):
            inspect(self.file)

    def test_recover_sqlite(self):
        snapshot=self.root/'backup.sqlite3'
        self.store.backup(snapshot)
        recover(snapshot,self.restore)
        self.assertEqual(Store(self.restore).current(),2)
        self.assertEqual(json.loads(Store(self.restore).read())['doc'],self.doc)
