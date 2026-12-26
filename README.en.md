<div align="center">
  <img src="public/boundless.svg" alt="Boundless Notes" width="76" height="76" />
  <h1>Boundless · 无界笔记</h1>
  <p><strong>An open-source, self-hosted modern Notion alternative</strong></p>
  <p>Block Editor · 3-Column &amp; KaTeX Equations · 8-View Databases &amp; Native Charts · Multi-Workspace Real-Time Collaboration · Resumable Large Uploads · Built-in AI &amp; Remote MCP</p>
  <p>
    <a href="#45-second-product-demo">▶ 45-Second Demo</a> ·
    <a href="README.md">简体中文</a> ·
    <a href="#deploy-to-your-server-with-an-ai-agent">Deploy with AI</a> ·
    <a href="docs/guide.md">Guide (ZH)</a> ·
    <a href="docs/team.md">Team &amp; AI (ZH)</a> ·
    <a href="#rust-team">Run Rust Team</a> ·
    <a href="#rust-core">Try Rust for personal notes</a> ·
    <a href="docs/remote-mcp.md">Remote MCP (ZH)</a> ·
    <a href="docs/deploy.md">Deployment</a> ·
    <a href="CHANGELOG.md">Changelog</a> ·
    <a href="LICENSE">MIT License</a>
  </p>
</div>

---

**Boundless** brings documents, databases, and live collaboration into one self-hosted workspace. You control the storage for your notes and attachments. When you use an external AI provider, Boundless sends the selected content to that provider.

**Team Edition now runs on Rust.** The Rust server handles notes, access control, attachments, live collaboration and remote MCP. Enable a separate Python worker for built-in AI. Existing Python team workspaces use the same data format.

[Copy an AI deployment prompt](#deploy-to-your-server-with-an-ai-agent) · [Run locally](#rust-team) · [Switch from the Python team server](docs/rust-team.md)

## 45-Second Product Demo

> Click the animated preview below to open the full 45-second HD video with audio ([`docs/assets/boundless-demo.mp4`](docs/assets/boundless-demo.mp4), 1280×720).

[![Boundless Notes Product Demo — Click to watch full video with audio](docs/assets/demo-preview.gif)](docs/assets/boundless-demo.mp4)

| Chapter | What’s Shown |
| --- | --- |
| `00:00 – 00:05` | Modern workspace overview: 3-column KPI cards, KaTeX math equations, Favorites/Shared/Private sidebar & inline databases |
| `00:05 – 00:14` | Instant `/column` (`/柱状图`) slash creation: auto-wires Category & Value columns + paired Table view + 1-click sample seeding |
| `00:14 – 00:23` | 4 native chart types (Vertical Bar, Horizontal Bar, Line, Donut) with 1-click header controls + Table & Kanban Board views |
| `00:23 – 00:30` | Multi-workspace switcher, unified Notion-style Settings modal, Template Gallery & live Dark/Light theme wipe |
| `00:30 – 00:37` | Built-in AI assistant (scoped page/selection context & diff previews), multi-provider model config & 1-click Codex Remote MCP |
| `00:37 – 00:45` | Self-hosted TypeScript + Python/SQLite architecture & open-source overview |

---

## Visual Feature Tour

### 1. Block Editor, Multi-Column Layouts & KaTeX Equations

Every page is built from draggable, nestable blocks supporting 2- and 3-column layouts, inline and display KaTeX math formulas, callouts, toggles, syntax blocks, table of contents, web bookmarks, merged-cell simple tables, multi-block turn-into/move actions, and scroll-preserving sidebar navigation.

![Boundless modern workspace with 3-column cards, KaTeX equation, and native column chart](docs/assets/shot-workspace.png)

### 2. 8-View Databases & Native Interactive Charts (Manual + AI)

Every database record is a full page. Share one data source seamlessly across **Table, Board, List, Gallery, Calendar, Timeline, Chart, and Form** views. Chart views natively render **Vertical Bar (`column`), Horizontal Bar (`bar`), Line (`line`), and Donut (`donut`)** visualizations:

- **Instant slash creation**: Type `/column`, `/bar`, `/line`, `/donut`, or `/pie` (or Chinese equivalents) to create a chart database pre-equipped with Category & Value properties and a paired **Table** tab — plus empty-state buttons to jump straight to the table or seed starter rows.
- **1-click inline controls**: Switch chart type, grouping property, or numeric measure directly from the chart header (including 1-click **New number property** creation).
- **High-performance v3 engine**: TypeScript virtual scrolling handles 100k-row tables smoothly with frozen columns, multi-cell paste, bulk editing, 3-level filter groups, sub-items, Person properties, formulas, relations, and rollups.

<table>
  <tr>
    <td><img src="docs/assets/shot-charts.png" alt="Native chart with 1-click inline quick controls" /></td>
    <td><img src="docs/assets/shot-slash-chart.png" alt="Slash chart creation and 1-click sample data seeding" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Native column chart with 1-click inline type, group &amp; measure controls</sub></td>
    <td align="center"><sub>Slash chart creation with auto-paired Table view &amp; 1-click sample data</sub></td>
  </tr>
</table>

### 3. Multi-Workspace, Unified Settings & Real-Time Collaboration

- **Unified Notion-style Settings**: Manage account profile, theme/typography preferences, notifications, devices, members, team spaces, sidebar customization, import/export, AI providers, MCP connections, and activity logs in one searchable modal.
- **Isolated Multi-Workspaces**: Create and switch between multiple independent workspaces with isolated preferences and access boundaries.
- **Template Gallery, Trash & Version History**: Browse ready-made templates across personal, team, engineering, and content workflows, restore earlier page versions, and recover items cleanly from Trash.
- **Real-time collaboration** includes live cursors, `@mentions`, block comments and incremental sync. Choose view, comment or edit permissions for each public link.

![Unified Notion-style Settings modal](docs/assets/shot-settings.png)

### 4. Built-in AI Assistant & Remote MCP for Codex / Claude

- **Built-in AI**: Configure per-account OpenAI-compatible endpoints (automatic `/responses` and `/chat/completions` fallback; defaults to [api.qijixing.fun](https://api.qijixing.fun) when left blank). Supports selection rewrites, on-demand page/database reading, `@` page references, **native page chart creation**, streaming edit previews, and one-click undo.
- **Shared Custom Agents & Automations**: Define reusable agents scoped to specific pages/databases with per-member read or propose-edit permissions, plus scheduled and event-driven background tasks.
- **1-Click Remote MCP**: Connect Codex Desktop or Codex CLI over HTTPS using browser OAuth with granular per-page and per-database scopes, edit approvals, and one-click rollback.

<table>
  <tr>
    <td><img src="docs/assets/shot-ai.png" alt="Built-in AI assistant dock with scoped reading and previews" /></td>
    <td><img src="docs/assets/shot-mcp.png" alt="Remote MCP settings with 1-click Codex setup prompt" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Built-in AI assistant with step tracing &amp; diff previews before apply</sub></td>
    <td align="center"><sub>Remote MCP with 1-click Codex Desktop/CLI setup &amp; operation audit</sub></td>
  </tr>
</table>

---

## Editions at a Glance

| Edition | Best For | Storage | Highlights |
| --- | --- | --- | --- |
| **Team Edition** | Teams, multi-workspace, built-in AI & Remote MCP (Recommended) | Dedicated server dir (SQLite WAL + media store) | Invitations, granular ACLs, Yjs live collaboration, multi-workspace, built-in AI, OAuth Remote MCP, resumable 4 MiB chunk uploads |
| **Single-User Private** | Personal self-hosted notebook & local stdio MCP | Server `data/` dir (SQLite + typed media folders) | Zero frontend build, Python 3.9+ only, SSH tunnel or optional HTTPS password login, 24 local MCP & CLI tools |
| **Standalone HTML** | Instant offline trials or static hosting | Browser IndexedDB (portable `.ink` backups) | Single self-contained `dist/boundless.html` with no backend required |

The single-user edition has two backends. The default Python backend includes the local CLI and stdio MCP. The [experimental Rust backend](#rust-core) supports streaming attachments, formula evaluation, and online backups. The Rust and Python team servers share the same team data format.

---

## Deploy to Your Server with an AI Agent

Copy the prompt for your edition below to an AI coding agent with SSH access to your Linux server. **Keep passwords, private keys, and model API keys out of chat.**

<details open>
<summary><strong>Deploy Rust Team Edition (recommended, optional built-in AI)</strong></summary>

```text
Deploy and verify Boundless Rust Team Edition on my Linux server over my existing SSH connection.
Repository https://github.com/somethingforheheda/boundless-notes
Read docs/rust-team.md, docs/team.md, docs/remote-mcp.md and SECURITY.md.
Check the host, data path, installed version and dedicated domain. Ask before installing software,
creating credentials, or changing security settings or shared services. Keep passwords, private keys
and model keys out of chat. Leave other projects alone and do not reboot the host.

1. Check out main in a separate directory and record the commit. Check for stable Rust, Cargo, a C
   compiler and Node.js 24. From the repository root run npm ci, npm run build:engine, npm run build:team,
   then cargo build --locked --release --manifest-path rust/Cargo.toml -p boundless-team
   Use rust/target/release/boundless-team. Compose and ops/deploy.py target the single-user edition.
2. Keep team data in a dedicated persistent directory. Back up existing data, test restoration on a
   copy and keep a separate backup of the encryption key. For a Team upgrade, preserve the original
   workspace and keys and stop the old server before switching. Migrate single-user data first.
   For a new install start locally with --root <absolute-source-dir> --data <absolute-team-dir> --port 29664.
   Let me set up the owner through an SSH tunnel, then stop the temporary process.
3. For built-in AI, install requirements-team.txt in a Python 3.12 virtual environment. Add
   --ai-python <absolute-path-to-venv-python> so Rust can start and supervise the worker.
4. Keep --root and --data and run a single persistent instance. For HTTPS use
   --origin https://<dedicated-host> --web-port 29664 --cli-port 29663.
   Proxy only the loopback Web port. Keep the CLI port private. Preserve Host and authorization headers.
   Support WebSockets, streaming responses, 4 MiB chunks and MCP OAuth discovery.
   Without a domain, keep loopback mode and use SSH forwarding.
5. Check readiness at /mode.json and the X-Boundless-Engine: rust header. Check that anonymous users
   cannot read private notes. Test simultaneous edits, resumable uploads and restarts on disposable data.
   For remote MCP check discovery and HTTP 401 without credentials. Let me authorize in the browser.
   Report AI status, access instructions, commit, backups and rollback steps. Clean up test instances.
```

[Build and rollback](docs/rust-team.md) · [Backups and migration](docs/team.md) · [Remote MCP](docs/remote-mcp.md) (Chinese)

</details>

<details>
<summary><strong>Deploy the Python team server</strong></summary>

```text
Deploy the Boundless team edition over my existing SSH connection.
Repository https://github.com/somethingforheheda/boundless-notes
Read docs/team.md, docs/remote-mcp.md and SECURITY.md. Confirm the host, project directory and domain first.
Identify existing data and back it up. Keep other projects untouched. Never reboot the host.
Ask before installing software, creating credentials or changing shared services or security settings.
Keep passwords, private keys and model credentials out of chat.

1. Check out main and record the commit. Install requirements-team.txt in a Python 3.12 virtual environment.
   With Node.js 22 or 24, run npm ci, npm run build:engine and npm run build:team. Compose and ops/deploy.py target the single-user edition.
2. Use a separate persistent directory. Start python -m team --data <team-data-dir> --port 29664 on loopback.
   Let me set up the owner through an SSH tunnel. If migration is needed, follow the guide using a copy.
3. After setup, configure one persistent process using the same data directory. For a dedicated domain, add
   --origin https://<host>. Preserve Host, enable WebSocket upgrades for /live and /s/<code>/live,
   and pass streaming responses through the HTTPS reverse proxy without buffering.
   Allow complete 4 MiB attachment chunks. Check import, sync and transcription limits separately.
4. If remote MCP is enabled, follow docs/remote-mcp.md for discovery and authorization routes.
   Forward authentication headers. Check the advertised origin and verify that unauthenticated MCP requests return 401.
   Let me choose permissions in my browser.
5. Verify unauthenticated requests cannot access private notes or AI. Test live collaboration and upload resumption.
   Report the URL, commit, storage paths, key backup procedure and rollback steps.
```

</details>

<details>
<summary><strong>Python Single-User Deployment Prompt (Personal Server · Local stdio MCP)</strong></summary>

```text
Deploy Boundless on my Linux server. Run the commands and verify the result.
Repository https://github.com/somethingforheheda/boundless-notes

I want the same notes on every computer, with notes and attachments stored on the server.
Use my existing SSH connection. If needed, ask for my SSH alias or user@host and whether I have a subdomain.
Never ask for passwords or private keys. Explain and get my approval before installing software
or changing DNS, firewall rules or shared services.

1. Clone the repository into a separate local directory. Read docs/deploy.md and SECURITY.md.
   Check Python 3.9+, SQLite, systemd, permissions, disk space, ports and existing deployments.
   If notes already exist, locate and back them up first. Keep the old configuration and a rollback version.
   Leave other projects untouched and do not reboot the host.
2. Follow section 3 of the deployment guide to deploy private mode to /opt/boundless-notes.
   Follow section 4 to enable and verify startup at boot.
   Keep the data in /opt/boundless-notes/data/. Keep port 18644 on loopback only. Never expose it publicly.
3. With a domain, follow section 7 for HTTPS, certificate renewal and single-owner login.
   Proxy only 127.0.0.1:18645. For first setup, forward port 18644 over SSH and open
   http://127.0.0.1:18644/setup so I can set my own password of at least 12 characters.
   Without a domain, finish the private deployment, start local SSH forwarding and give me the local URL and reconnect command.
4. Verify the running service and data directory. For HTTPS, check that unauthenticated requests to
   /api/state return 401 and public requests to /setup return 404.
   Report the URL, deployed revision, data path, backup and upgrade commands, and anything still unverified.
```

</details>

---

## Run Locally

### Single-User Private Notebook (Python 3.9+, zero npm build)

```sh
python3 -B server.py private
```

Open [http://127.0.0.1:18644/](http://127.0.0.1:18644/). Switch interface language to English under **Settings → Preferences → Language**. For remote hosts, tunnel port `18644` over SSH:

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18644:127.0.0.1:18644 user@your-server
```

<a id="rust-team"></a>

### Run Rust Team Edition locally

On Linux or macOS, install stable Rust, Cargo, a C compiler and Node.js 24. Run these commands from the repository root.

```sh
npm ci
npm run build:engine
npm run build:team
cargo build --locked --release --manifest-path rust/Cargo.toml -p boundless-team
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" --port 29664
```

Open the [local workspace](http://127.0.0.1:29664/) to set up the owner account. You can now invite members, edit together and use MCP locally. Follow the [Rust deployment guide](docs/rust-team.md) for remote MCP over HTTPS.

**To enable built-in AI**, stop the server with `Ctrl+C`. Install the AI dependencies with Python 3.12 and restart the same workspace.

```sh
python3.12 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-team.txt
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" \
  --port 29664 --ai-python "$PWD/.local/venv/bin/python"
```

Set up your model provider in **Settings → AI & Models**. Rust starts a separate AI worker. Retry any interrupted generation manually.

<details>
<summary><strong>Run the Python team server</strong></summary>

You can continue using the [Python server](docs/team.md). Both backends share the Team data format. Run only one server per directory and back up the workspace and encryption key before switching.

```sh
python3.12 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-team.txt
npm ci && npm run build:engine && npm run build:team
.local/venv/bin/python -m team --data .local/team-workspace --port 29664
```

</details>

### Standalone Single-File HTML

```sh
python3 -B ops/standalone.py
```

Host `dist/boundless.html` on any static HTTPS server. Data stays in the browser’s IndexedDB and exports cleanly as `.ink` backups.

<a id="rust-core"></a>

### Try the experimental Rust core for personal notebooks

With Rust, Cargo, and a C compiler installed, run the following command from the repository root. The first run compiles the server and SQLite. With AI disabled by default, the server uses the bundled web assets and runs without Python.

```sh
cargo run --locked --release --manifest-path rust/Cargo.toml -p boundless-core -- private --port 18646 --data ./.local/rust-demo --web ./public
```

Open [http://127.0.0.1:18646/](http://127.0.0.1:18646/), write a sample note, and refresh to check that it persists. Press `Ctrl+C` to stop the server. Run the same command again to reopen your sample notebook.

- **Existing notes.** Back up first and try a copy of a single-user notebook. Give each running server its own data directory. Team Edition uses a separate database.
- **Formulas and backups.** The formula API supports `today()`, `now()`, date arithmetic, and a UTC offset. Online snapshots include version history, attachments, and the login database when configured.
- **Optional AI API.** Connect a separate local AI service to generate proposals. Approval applies the previewed changes. Edits to different blocks can merge, and a conflict stops the whole proposal before it writes.

<details>
<summary><strong>Copy this prompt to an AI agent for an isolated local trial</strong></summary>

```text
Try the Rust single-user backend from https://github.com/somethingforheheda/boundless-notes on my computer.
Check out main, record the commit, and read docs/rust-core.md. Check for Rust, Cargo, a C compiler,
and an available port. Ask me before installing missing tools. Use a fresh temporary data directory,
bind to loopback only, keep AI off, and leave all existing notebooks alone.
Follow the README to start the server. Check the home page and /api/health, create a sample note,
and verify that it survives a restart. Take an online backup, restore a copy in a second local
instance, check the note, and stop that second instance.
Report the trial URL, the data and backup locations, and how to stop the trial.
Leave existing services and public ports unchanged.
```

</details>

See the [Rust core guide (Chinese)](docs/rust-core.md) for build commands, two-phase AI proposals, backup and restore, and verification.

---

## AI, CLI & MCP Tools

### Team Edition: Built-in AI & Remote MCP

1. Open **Settings → AI & Models** to add an OpenAI-compatible provider (new/blank Base URL defaults to [api.qijixing.fun](https://api.qijixing.fun)). Keys are encrypted per account on the server.
2. In **Settings → MCP & Connections**, select **Desktop** or **Command line**, click **Copy setup prompt**, and paste it into Codex to authorize scoped page/database permissions in your browser.
3. Create shared custom agents under **AI & Models → Agents & Tasks** with member-level read or propose-edit rights and scheduled automation runs.

### Single-User CLI & Local stdio MCP

```sh
python3 -B boundless.py info
python3 -B boundless.py search "roadmap"
python3 -B boundless.py create "Reading log" --text "- [ ] Review architecture doc"
python3 -B boundless.py --read-only mcp
```

Remove `--read-only` only when granting write access. All mutations check optimistic revisions, move deletions to Trash, and support atomic `batch` writes. See the [24-tool Agent Guide](docs/agents.md) and [OpenAPI 3.1 Schema](docs/openapi.json).

---

## Backup, Migration & Architecture

- **Migration**: Import Notion Markdown + CSV export ZIPs or folders cleanly ([migration guide](docs/migrate.md)); export portable Markdown + CSV + media ZIPs or full `.ink` workspace archives anytime.
- **Backups** for Team Edition use [the team maintenance tools](docs/team.md). Keep a separate backup of the encryption key. For single-user Python notebooks, run `python3 -B server.py backup` and restore with `python3 -B ops/backup.py restore <snapshot> <target>`.
- **Rust Team** uses Axum, Tokio and SQLite WAL. The TypeScript client uses Yjs and the Rust server uses Yrs for rich text. WebSockets carry presence and sync notifications. People, agents and MCP clients can edit different blocks at the same time. Conflicting writes pause for review.
- **Optional AI worker** runs LangGraph, Deep Agents, document extraction, transcription and scheduled tasks over a private Unix socket. Rust restarts a failed worker while editing and sync stay available.
- **Verification** includes [shared backend tests and benchmarks](docs/rust-team.md), [session, token and upload continuity across a rollback](tests/rust_team_check.py) and [formula parity](tests/formula_parity_check.mjs).
- **Security & Scope**: Read [SECURITY.md](SECURITY.md) before public deployment and [CONTRIBUTING.md](CONTRIBUTING.md) for testing and release packaging. Third-party external calendar sync is not included; formulas support a documented subset; media playback depends on browser codecs.

Licensed under the [MIT License](LICENSE).
