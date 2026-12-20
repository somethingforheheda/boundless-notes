# Boundless

[简体中文](README.md) · [MIT](LICENSE) · [Security](SECURITY.md)

Boundless is an open-source, self-hosted alternative to Notion with large file uploads and MCP support. Each database record opens as an editable page. Tables, boards, lists, galleries, calendars, timelines, charts and forms share the same data. Write in blocks, paste a spreadsheet range, attach media or use a local AI client to edit individual blocks.

For remote browser access, enable the optional single-owner HTTPS endpoint described in the [deployment guide](docs/deploy.md). Set the initial password from the private endpoint. Only proxy the authenticated port (18645 by default). Keep the private port on loopback.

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

Keep the private endpoint on loopback. Boundless uses the existing SSH connection and has no built-in account system. Any process that can access the private endpoint can read and modify the workspace. Use trusted hosts.

## Serve the browser edition

```sh
python3 -B server.py browser
```

Visit [the browser workspace](http://127.0.0.1:18643/). Pages and files remain in IndexedDB in the current browser profile and origin. A different browser, host or port has a separate workspace. Export an `.ink` backup before clearing site data.

For a static deployment, run `python3 -B ops/standalone.py`. Serve `dist/boundless.html` from an HTTPS-enabled static host. It contains the application code. Use a backup to move actual notes.

## Work with an AI client

The private endpoint supports a JSON API, a command-line client and a stdio MCP bridge. No additional listener or API key is required.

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

Boundless is a personal workspace. It has no team accounts, permissions, built-in AI chat or calendar integrations. Formulas support a documented subset. Video and audio formats depend on the browser. Uploads are limited by available storage and optional operator settings. For deployment details, including optional Linux Docker Compose, see [the deployment guide](docs/deploy.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and release packaging.
