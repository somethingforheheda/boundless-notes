# Boundless

[▶ Watch the 48-second demo](#48-second-demo) · [简体中文](README.md) · [Connect Codex](#connect-codex-to-the-team-edition) · [MIT](LICENSE) · [Security](SECURITY.md) · [Team edition and model setup (Chinese)](docs/team.md)

Boundless is an open-source, self-hosted alternative to Notion with large file uploads and MCP support. Each database record opens as an editable page. Tables, boards, lists, galleries, calendars, timelines, charts and forms share the same data. Write in blocks, paste a spreadsheet range, attach media or use a local AI client to edit individual blocks.

## Copy this prompt to deploy with an AI agent

Choose the team edition for remote MCP with browser sign-in, invitations, real-time collaboration and built-in AI. For local notes and stdio MCP, use the [single-user prompt](#single-user-deployment-prompt).

<details>
<summary><strong>Team deployment prompt</strong></summary>

```text
Deploy the Boundless team edition over my existing SSH connection.
Repository https://github.com/somethingforheheda/boundless-notes
Read docs/team.md, docs/remote-mcp.md and SECURITY.md. Confirm the host, project directory and domain first.
Identify existing data and back it up. Keep other projects untouched. Never reboot the host.
Ask before installing software, creating credentials or changing shared services or security settings.
Keep passwords, private keys and model credentials out of chat.

1. Check out main and record the commit. Install requirements-team.txt in a Python 3.12 virtual environment.
   With Node.js 22 or 24, run npm ci and npm run build:team. Compose and ops/deploy.py target the single-user edition.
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

[Team setup, models and migration (Chinese)](docs/team.md)

</details>

### Single-user deployment prompt

Give the entire prompt to an agent that can run terminal commands and connect to your server over SSH. It will ask for any missing details. **Keep passwords and private keys out of chat.**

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

With a domain, sign in over HTTPS after the initial setup. Without a domain, keep the SSH connection open while using the notebook. See the [deployment guide](docs/deploy.md).

## 48-second demo

Follow a sample coastal photo diary from a to-do list to a board and gallery. See MCP add two recording tasks to the same workspace.

https://github.com/user-attachments/assets/4c6359f5-b74e-4349-b694-646b334515a5

## Run the private notebook

Use Python 3.9 or newer with SQLite support. No package installation or frontend build is required.

```sh
python3 -B server.py private
```

Open [the private workspace](http://127.0.0.1:18644/). To switch the interface to English, open the workspace menu in the bottom left and select **界面语言**. The editable example pages are in Chinese.

For a remote host, run the server there and open a tunnel on your computer.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18644:127.0.0.1:18644 user@your-server
```

Keep the private endpoint on loopback. The single-user private service uses the existing SSH connection and has no built-in account system. Any process that can access the private endpoint can read and modify the workspace. Use trusted hosts.

## Serve the browser edition

```sh
python3 -B server.py browser
```

Visit [the browser workspace](http://127.0.0.1:18643/). Pages and files remain in IndexedDB in the current browser profile and origin. A different browser, host or port has a separate workspace. Export an `.ink` backup before clearing site data.

For a static deployment, run `python3 -B ops/standalone.py`. Serve `dist/boundless.html` from an HTTPS-enabled static host. It contains the application code. Use a backup to move actual notes.

## Work with an AI client

### Built-in AI for teams

In **AI & Models**, add a provider and check the Base URL before entering your API key. New and blank addresses default to [api.qijixing.fun](https://api.qijixing.fun). You can use another OpenAI-compatible HTTPS endpoint. Include `/v1` yourself if the provider requires it. Fetching models sends your key to the selected provider. Choose a model that supports tools and save.

| Goal | How it works |
| --- | --- |
| Rewrite a paragraph | Select blocks in the editor. The selection does not automatically include databases on the page. |
| Summarize a project | Attach the whole page in the sidebar. The agent receives its content and layout and can read permitted subpages and embedded records on demand. |
| Compare notes | Type `@` to reference a page. Open the reference without losing the conversation. |
| Keep editing | Remember approval for one page within the same account and chat. Simple text edits on that page can then proceed without repeated prompts. |

AI and MCP can edit separate blocks while other people work on the same page. A conflicting write stops for review. Model settings, keys and conversations are private to each account. Anonymous visitors cannot use built-in AI.

### Share a custom agent

In **AI & Models → Agents & Tasks**, choose sources and let individual members read or propose edits. Sharing an agent grants no extra access to notes. Manual runs use each member’s model and quota. Scheduled and event-driven runs use the creator’s model and produce private drafts. [Agent settings and run history (Chinese)](docs/team.md#自定义代理与共享).

### Connect Codex to the team edition

With remote MCP over HTTPS, each member signs in with their own account. No personal token is required.

1. Open **Settings & Members → MCP**. Choose **Desktop** for the app or **Command line** for Codex CLI.
2. Select **Copy setup prompt** and send it in the corresponding Codex chat. The prompt asks Codex to reuse a working connection.
3. In your browser, choose the pages, databases and actions to allow. Enable page and record creation if you want Codex to add notes.
4. Try “Use boundless to list the pages I authorized. Show only titles.” Return to MCP settings to review pending changes, undo edits, narrow access or disconnect.

The app and CLI may store credentials separately. If you use both, you may need to authorize each once. See the [remote MCP guide (Chinese)](docs/remote-mcp.md) for other clients, local scripts and SSH connections.

### Single-user tools

The single-user private endpoint supports a JSON API, a command-line client and a stdio MCP bridge without an extra listener or API key.

```sh
python3 -B boundless.py info
python3 -B boundless.py search "research"
python3 -B boundless.py create "Reading log" --text "- [ ] Review the paper"
python3 -B boundless.py openapi
```

Configure an MCP client to start `python3 /absolute/path/to/boundless.py --read-only mcp`. Remove `--read-only` only for a client that should edit notes. Read the latest revision before edits. Deletion moves a page to Trash. Batch writes are atomic. See the [agent guide](docs/agents.md) and the [machine-readable schema](docs/openapi.json).

## Backup and recovery

To import a Notion Markdown & CSV export, select **Import files or backup** in the workspace menu, then choose a ZIP file or an extracted directory. Review the counts and confirm to add a separate page tree. See the [migration guide](docs/migrate.md). **Export Markdown & media** creates a ZIP of active pages, CSV tables and linked uploads. This interchange format omits view settings, comments and older versions.

The workspace menu exports an `.ink` file containing pages, databases and linked uploads. On the server, `python3 -B server.py backup` writes a verified snapshot directory under `data/backups/`. Keep the entire snapshot. It includes SQLite history and independent copies of all indexed files under `images/`, `videos/` and `files/`. Incomplete uploads remain in `data/uploads/`. Restore a snapshot with `python3 -B ops/backup.py restore data/backups/TIMESTAMP recovered`, substituting the actual directory name. You can also pass an `.ink` file or a legacy 1.0 SQLite backup.

To upgrade from 1.0, stop writes, keep an independent backup and run `python3 -B ops/backup.py restore ./data ./recovered` with the new code as the service user. Passing the source directory preserves partial uploads too. Check the copy with `python3 -B server.py private --port 18648 --data recovered` before switching the service to that directory. Retain the original data and code for rollback.

## Scope

The [team edition](docs/team.md) adds invitation-only accounts, permissions, public links, real-time collaboration and built-in AI with per-account model settings. Use a separate data directory and follow the migration section of the team guide for an existing notebook. Calendar account sync is unavailable. Formulas support a documented subset. Video and audio formats depend on the browser. Uploads are limited by available storage and optional operator settings. For deployment details, including optional Linux Docker Compose, see [the deployment guide](docs/deploy.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and release packaging.
