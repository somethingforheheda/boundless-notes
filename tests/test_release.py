"""Release artifacts must be complete, reproducible and free of local data."""
import io
import json
from pathlib import Path
import re
import tarfile
import unittest
from unittest.mock import patch
from tempfile import TemporaryDirectory
import zipfile

import boundless
import notebook_api
from ops.package import bundle, manifest
from ops.standalone import generate


class TestRelease(unittest.TestCase):
    def test_rust_verification_inputs_are_source_only(self):
        required={
            'rust/Cargo.toml', 'rust/Cargo.lock',
            'rust/boundless-core/tests/merge_regression.rs',
            'rust/boundless-team/Cargo.toml', 'rust/boundless-team/src/main.rs',
            'rust/boundless-team/src/schema.sql', 'rust/boundless-team/src/tools.json',
            'team/worker.py', 'tests/rust_team_compat.py', 'tests/rust_team_check.py',
            'tests/team/rust_wire.py', 'lab/team_process.py', 'docs/rust-team.md',
            'rust/boundless-formula/examples/diff_eval.rs',
            'tests/formula_parity_check.mjs', 'tests/rust_core_check.py',
        }
        self.assertEqual(required.difference(dict(manifest())),set())
        self.assertEqual(required.intersection(dict(manifest(runtime=True))),set())

    def test_source_archives_match(self):
        source={'boundless-notes/'+name:data for name,data in manifest()}
        binary=bundle(as_zip=True)
        self.assertEqual(binary,bundle(as_zip=True))
        with zipfile.ZipFile(io.BytesIO(binary)) as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual({name:archive.read(name) for name in archive.namelist()},source)
        with tarfile.open(fileobj=io.BytesIO(bundle()),mode='r:gz') as tar:
            self.assertEqual({member.name:tar.extractfile(member).read() for member in tar},source)
        for filename in source:
            rel=Path(filename)
            self.assertNotIn('.local',rel.parts)
            self.assertNotIn('data',rel.parts)
            self.assertNotIn('dist',rel.parts)
            self.assertNotIn(rel.suffix,{'.pyc','.command','.log','.sqlite','.sqlite3','.ink','.key','.pem','.part'})

    def test_unlisted_files_stay_private(self):
        expected=dict(manifest())
        with TemporaryDirectory() as temp:
            root=Path(temp)
            for name,body in expected.items():
                (root/name).parent.mkdir(exist_ok=True,parents=True)
                (root/name).write_bytes(body)
            for name in ['docs/private.md','public/local.js','tests/secret.py','sample.sqlite3']:
                (root/name).write_text('local-only')
            with patch('ops.package.ROOT',root.resolve()):
                self.assertEqual(dict(manifest()),expected)
                self.assertNotIn('public/local.js',dict(manifest(runtime=True)))

    def test_runtime_and_static_file(self):
        runtime=dict(manifest(runtime=True))
        for key in ['server.py','notebook_api.py','ops/standalone.py','ops/__init__.py',
                    'public/index.html','public/app.js','public/boundless.svg','public/favicon.ico','public/apple-touch-icon.png','LICENSE']:
            self.assertIn(key,runtime)
        self.assertFalse(any(k.startswith(('tests/','docs/')) for k in runtime))
        self.assertEqual(bundle(runtime=True),bundle(runtime=True))
        with tarfile.open(fileobj=io.BytesIO(bundle(runtime=True)),mode='r:gz') as tar:
            self.assertEqual({member.name:tar.extractfile(member).read() for member in tar},runtime)
        html=generate()
        self.assertIn('Content-Security-Policy',html)
        for mime in ('image/svg+xml','image/x-icon','image/png'):
            self.assertIn('href="data:'+mime+';base64,',html)
        self.assertNotIn('href="/boundless.svg',html)
        self.assertIn('src="data:image/svg+xml;base64,',html)
        self.assertNotRegex(html,r'<script\s+src=|<link rel="stylesheet"')
        self.assertIn('"mode": "browser"',html)
        self.assertNotIn('"mode": "private"',html)

    def test_documentation_and_tool_schema(self):
        source=dict(manifest())
        self.assertEqual(json.loads(source['docs/openapi.json']),notebook_api.openapi())
        self.assertEqual(json.loads(source['package.json'])['version'],boundless.VERSION)
        agents=source['docs/agents.md'].decode()
        for tool in notebook_api.SPEC:
            self.assertIn('`'+tool+'`',agents)
        for name,data in source.items():
            if not name.endswith('.md'):
                continue
            text=data.decode()
            for snippet in re.findall(r'```json\n(.*?)\n```',text,re.S):
                parsed=json.loads(snippet)
                if 'operations' in parsed:
                    notebook_api.check_schema(parsed,notebook_api.TOOL_MAP['batch']['inputSchema'])
            for target in re.findall(r'\]\(([^) ]+)\)',text):
                if target.startswith(('https:','http:','#')):
                    continue
                from posixpath import normpath
                path=normpath((Path(name).parent/target.split('#')[0]).as_posix())
                self.assertIn(path,source,name+' references a missing document: '+path)


if __name__=='__main__':
    unittest.main()
