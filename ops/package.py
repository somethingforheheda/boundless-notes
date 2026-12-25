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
app.js archive.js base.css blocks.js cells.js database.css database.js db-formula.js db-interact.js db-query.js db-virtual.js editor.css editor.js
formula.js history.js icons.js index.html boundless.svg apple-touch-icon.png favicon.ico layouts.js media.js motion.js motion.css migration.js model.js
navigation.js panels.js picker.js properties.js recents.js rich.js seed.js simple.js state.js storage.js
templates.js transfer.js ui.js uploads.js view-filters.js views.js
""".split()
DOCS = """
agents.md remote-mcp.md database-v3.md deploy.md guide.md migrate.md openapi.json
""".split()
TESTS = """
browser-e2e-v3.mjs browser-team-v3.mjs browser-storage.js browser-uploads.js browser_check.py cells.test.js client.test.js
formula-engine.test.js formulas.test.js interaction.test.js large_upload.py migration.test.js model.test.js query-engine.test.js recents.test.js stress-consistency.test.js test_api.py
test_backup.py test_media_store.py test_release.py test_server.py test_tunnel.py
test_web_access.py uploads.test.js motion.test.js picker.test.js panels.test.js view-filters.test.js virtual-engine.test.js browser-motion.js
""".split()
RUNTIME={'server.py','web_access.py','access.html','access.js','media_store.py','notebook_api.py','boundless.py','ops/__init__.py','ops/linux.py','ops/tunnel.py','ops/backup.py','ops/standalone.py','LICENSE'}
SOURCE={'README.md','README.en.md','CHANGELOG.md','SECURITY.md','CONTRIBUTING.md','.gitignore',
        '.dockerignore','package.json','Dockerfile','compose.yaml','ops/package.py','ops/deploy.py',
        'ops/verify.py','ops/backup.py','ops/standalone.py','ops/boundless-private.service','ops/boundless-browser.service',
        'ops/boundless-nginx.conf.example','ops/boundless-notes-private.service'}


# The opt-in team service has its own Python and frontend build. Only its source
# is included in a source release. The single-user deployment bundle is unchanged.
TEAM = """
__init__.py __main__.py connections.py conflicts.py oauth.py remote_mcp.py shared_agents.py tool_policy.py access.py agent_graph.py agent_model.py agents.py anchors.py ai.py ai_edits.py ai_review.py automation.py chat_trace.py conversation.py core.py extraction.py files.py
http.py inline_refs.py maintenance.py page_design.py permissions.py portraits.py providers.py retrieval.py rich.py schema.py sidebar.py social.py
tools.py usage.py workspace.py workspaces.py
""".split()
TEAM_UI = """
codex-prompt.ts connections.css connections.ts ai-config.ts agent-ui.ts answer.ts assistant.ts attachments.ts changes.ts chat.ts composer.ts entry.ts equations.ts inline.ts legacy.d.ts login.ts math.ts
draft.ts draft-model.ts trace.ts mentions.ts agent.css append-preview.ts members.ts net.ts panels.ts page-context.ts portraits.ts portrait-variants.ts portrait-editor.ts portrait.css settings.ts settings.css sidebar.ts sidebar.css social.ts sync.ts tasks.ts team.css team.ts widgets.ts
""".split()
TEAM_TESTS = """
client.test.mjs sync.test.mjs conftest.py test_oauth.py test_remote_mcp.py test_shared_agents.py test_tool_policy.py test_ai.py test_agent_graph.py test_chat_trace.py test_ai_insert.py test_portraits.py test_maintenance.py test_live.py test_policies.py test_transport.py test_workspace.py test_workspaces.py
""".split()
TEAM_LAB = """
fake_provider.py qa_team.py team_load.py team_mcp.py paint.js agent-bench/README.md agent-bench/benchmark.py
agent-bench/package-lock.json agent-bench/package.json agent-bench/requirements.in agent-bench/vercel.mjs
""".split()
SOURCE.update({'package-lock.json','ops/team-build.mjs','ops/engine-build.mjs','tsconfig.json','tsconfig.engine.json','engine/formula-engine.ts','engine/query.ts','engine/table-interaction.ts','engine/virtual.ts','bench/dataset.mjs','bench/run-bench.mjs','bench/prototypes-compare.mjs','pytest.ini','requirements-team.in',
               'requirements-team.txt','requirements-team-dev.txt','docs/team.md','docs/team-validation.md'})
for prefix,names in [('team/',TEAM),('client/',TEAM_UI),('tests/team/',TEAM_TESTS),('lab/',TEAM_LAB)]:
    SOURCE.update(prefix+name for name in names)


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
