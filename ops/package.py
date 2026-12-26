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
agents.md remote-mcp.md database-v3.md rust-core.md rust-team.md deploy.md guide.md migrate.md openapi.json
assets/boundless-demo.mp4 assets/demo-preview.gif assets/demo-poster.png
assets/shot-workspace.png assets/shot-charts.png assets/shot-slash-chart.png
assets/shot-settings.png assets/shot-ai.png assets/shot-mcp.png
""".split()
TESTS = """
ambient.d.ts browser-e2e-v3.ts browser-team-v3.ts browser-storage.ts browser-storage.js browser-uploads.ts browser-uploads.js browser-motion.ts browser-motion.js browser_check.py rust_core_check.py rust_team_check.py rust_team_compat.py formula_parity_check.mjs
cells.test.ts cells.test.js client.test.ts client.test.js formula-engine.test.ts formula-engine.test.js formulas.test.ts formulas.test.js
interaction.test.ts interaction.test.js large_upload.py migration.test.ts migration.test.js model.test.ts model.test.js
motion.test.ts motion.test.js panels.test.ts panels.test.js picker.test.ts picker.test.js query-engine.test.ts query-engine.test.js
recents.test.ts recents.test.js stress-consistency.test.ts stress-consistency.test.js uploads.test.ts uploads.test.js
view-filters.test.ts view-filters.test.js virtual-engine.test.ts virtual-engine.test.js
test_api.py test_backup.py test_media_store.py test_release.py test_server.py test_tunnel.py test_web_access.py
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
http.py worker.py inline_refs.py maintenance.py page_design.py permissions.py portraits.py providers.py retrieval.py rich.py schema.py sidebar.py social.py
tools.py usage.py workspace.py workspaces.py
""".split()
TEAM_UI = """
codex-prompt.ts connections.css connections.ts ai-config.ts agent-ui.ts answer.ts assistant.ts attachments.ts changes.ts chat.ts composer.ts entry.ts equations.ts inline.ts legacy.d.ts login.ts math.ts
draft.ts draft-model.ts trace.ts mentions.ts agent.css append-preview.ts members.ts net.ts panels.ts page-context.ts portraits.ts portrait-variants.ts portrait-editor.ts portrait.css settings.ts settings.css sidebar.ts sidebar.css social.ts sync.ts tasks.ts team.css team.ts widgets.ts
""".split()
TEAM_TESTS = """
client.test.ts client.test.mjs sync.test.ts sync.test.mjs conftest.py rust_wire.py test_oauth.py test_remote_mcp.py test_shared_agents.py test_tool_policy.py test_ai.py test_agent_graph.py test_chat_trace.py test_ai_insert.py test_portraits.py test_maintenance.py test_live.py test_policies.py test_transport.py test_workspace.py test_workspaces.py
""".split()
TEAM_LAB = """
fake_provider.py qa_team.py team_process.py team_load.py team_mcp.py paint.ts paint.js agent-bench/README.md agent-bench/benchmark.py
agent-bench/package-lock.json agent-bench/package.json agent-bench/requirements.in agent-bench/vercel.ts
""".split()
WEB_TS = """
access.ts app.ts archive.ts blocks.ts cells.ts database.ts db-formula.d.ts db-interact.d.ts db-query.d.ts db-virtual.d.ts editor.ts formula.ts history.ts icons.ts layouts.ts media.ts migration.ts model.ts motion.ts navigation.ts panels.ts picker.ts properties.ts recents.ts rich.ts seed.ts simple.ts state.ts storage.ts templates.ts transfer.ts types.ts ui.ts uploads.ts view-filters.ts views.ts
""".split()
RUST_CORE = """
Cargo.toml Cargo.lock
boundless-formula/Cargo.toml boundless-formula/examples/diff_eval.rs
boundless-formula/src/lib.rs boundless-formula/src/builtins.rs boundless-formula/src/bytecode.rs
boundless-formula/src/date.rs boundless-formula/src/eval.rs boundless-formula/src/graph.rs
boundless-formula/src/lexer.rs boundless-formula/src/parser.rs boundless-formula/src/value.rs
boundless-core/Cargo.toml boundless-core/tests/merge_regression.rs
boundless-core/src/lib.rs boundless-core/src/main.rs boundless-core/src/server.rs
boundless-core/src/store.rs boundless-core/src/access.rs
boundless-core/src/tools.rs boundless-core/src/ai_boundary.rs
boundless-team/Cargo.toml boundless-team/src/admin.rs boundless-team/src/auth.rs
boundless-team/src/common.rs boundless-team/src/dispatch.rs boundless-team/src/expired.html
boundless-team/src/files.rs boundless-team/src/grants.rs boundless-team/src/http.rs
boundless-team/src/live.rs boundless-team/src/main.rs boundless-team/src/markdown.rs
boundless-team/src/mcp.rs boundless-team/src/missing.html boundless-team/src/oauth.rs
boundless-team/src/overlay.rs boundless-team/src/preferences.rs boundless-team/src/projection.rs
boundless-team/src/reach.rs boundless-team/src/refs.rs boundless-team/src/review.rs
boundless-team/src/rich.rs boundless-team/src/schema.rs boundless-team/src/schema.sql
boundless-team/src/scope.rs boundless-team/src/sharing.rs boundless-team/src/site.rs
boundless-team/src/social.rs boundless-team/src/store.rs boundless-team/src/tool_api.rs
boundless-team/src/tool_db.rs boundless-team/src/tool_scope.rs boundless-team/src/tool_write.rs
boundless-team/src/tools.json boundless-team/src/worker.rs boundless-team/src/workspaces.rs
""".split()
SOURCE.update({'package-lock.json','ops/team-build.mjs','ops/team-build.ts','ops/engine-build.mjs','ops/engine-build.ts','ops/web-build.ts','tsconfig.json','tsconfig.engine.json','tsconfig.web.json','tsconfig.scripts.json','engine/formula-engine.ts','engine/query.ts','engine/table-interaction.ts','engine/virtual.ts','bench/dataset.ts','bench/run-bench.ts','bench/prototypes-compare.ts','pytest.ini','requirements-team.in',
               'requirements-team.txt','requirements-team-dev.txt','docs/team.md','docs/team-validation.md'})
for prefix,names in [('team/',TEAM),('client/',TEAM_UI),('web/',WEB_TS),('tests/team/',TEAM_TESTS),('lab/',TEAM_LAB),('rust/',RUST_CORE)]:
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
