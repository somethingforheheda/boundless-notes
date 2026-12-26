# Rust 团队版

`rust/boundless-team` 提供独立的团队版 HTTP 服务。编辑器和团队数据格式保持不变。可以在 Linux 或 macOS 构建，使用同一代 Python 团队版创建的工作区，也可以在本机空目录初始化账号。

| 功能 | 运行位置 |
| --- | --- |
| 静态资源、会话、邀请、访问权限、公开分享、工作区 | Rust 和 SQLite |
| 笔记、数据库、历史、评论、通知、头像、断点续传和下载 | Rust 和 SQLite |
| 在线状态、光标、区块冲突、增量同步 | Rust WebSocket |
| 远程 MCP、OAuth、命令行、工具预览、确认与撤销 | Rust |
| 模型配置、流式回答、代理、文档提取、语音转写、计划任务 | 可选的本机 Python 进程 |
| 渲染、用户交互、浏览器公式与表格视图 | TypeScript |

## 本机启动

准备稳定版 Rust 和 Cargo、C 编译器、Node.js 24 与 npm。在源码根目录构建网页和服务。

```sh
npm ci
npm run build:engine
npm run build:team
cargo build --locked --release --manifest-path rust/Cargo.toml -p boundless-team
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" --port 29664
```

在本机浏览器打开 [无界笔记](http://127.0.0.1:29664/)。只允许在本机进行首次设置。未启用 AI 时，笔记、协作和 MCP 可以独立使用。AI 请求会返回服务不可用。

### 启用 AI

先按[团队版部署说明](team.md)建立 Python 3.12 虚拟环境并安装项目依赖。停止上一个进程后运行以下命令。

```sh
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" \
  --port 29664 --ai-python "$PWD/.local/venv/bin/python"
```

Rust 启动和监管 Python 子进程，通过私有 Unix 套接字转发已认证的 `/api/ai`、`/api/extract`、`/api/transcribe` 请求。Worker 再次验证账号和工作区，读取该账号配置的模型，沿用 LangGraph 和 Deep Agents。写入前从 Rust 取得当前协作者的编辑位置，完成后通知 Rust 广播同步信号。两个进程共享 SQLite 事务和附件，不经过外部 MCP。Worker 意外退出时自动重启，正在生成的内容不会自动重试。

## 替换现有团队服务

1. 使用[团队版备份和恢复流程](team.md)在隔离路径演练恢复，妥善保管原工作区的密钥。仅使用团队版目录，保留数据库、WAL、附件和子工作区。在升级前确认已有所有者且没有待认领数据。
2. 在同一个域名和相同数据目录上，先停旧进程，再启动新版本。保持原有密钥来源和运行身份。每个工作区仅运行一个主进程，避免重复调度和在线状态分裂。
3. 在现有 HTTPS 反向代理后添加启动参数 `--origin https://notes.example.org --web-port 29664 --cli-port 29663`。两个端口均只监听本机回环。只代理 Web 端口，保留原 Host、Origin、WebSocket 升级和 AI 流式响应。由反向代理覆盖客户端地址头。CLI 端口保持本机私有。
4. 检查 `/mode.json`、登录、静态资源、WebSocket 和 OAuth。Web 响应包含 `X-Boundless-Engine: rust`，`Server-Timing` 记录应用处理到响应头就绪的时间，排除网络和流式正文传输。
5. 若需回退，停掉 Rust 和其 Worker，使用同一份当前数据与相同密钥启动匹配的 Python 团队版。不要用旧备份覆盖切换后的新增内容。

工作区之间只按服务端生成的相同账号 ID 关联。分别在两个工作区注册的同名账号各自登录。MCP 仍受账号权限、授权范围及页面 AI 策略限制。区块冲突、共享页面确认和撤销均在服务端检查。

## 可复跑的验收

使用 Python 开发环境和已构建的网页。以下命令在回环地址上使用一次性示例目录。模型测试使用本地模拟响应。

```sh
export BOUNDLESS_TEAM_BIN="$PWD/rust/target/release/boundless-team"
cargo test --locked --manifest-path rust/Cargo.toml -p boundless-team
python tests/rust_team_compat.py
python tests/rust_team_compat.py --ai
python tests/rust_team_check.py
node tests/browser-team-v3.ts
python lab/team_load.py --clients 6 --pages 10000 --rounds 30
env -u BOUNDLESS_TEAM_BIN python lab/team_load.py --clients 6 --pages 10000 --rounds 30
```

- 可设置 `CHROME_PATH` 指向本机 Chromium 系浏览器。浏览器用例只允许访问示例站点。Linux 的进程恢复检查需要 `pgrep`。
- 安装过 Codex CLI 时可单独用 `BOUNDLESS_TEST_CODEX=1 python -m pytest tests/team/test_oauth.py::test_codex_mcp_login` 检查两种授权存储方式。测试使用临时 HOME 与 CODEX_HOME。
- `tests/rust_team_compat.py` 复用 HTTP 和 WebSocket 用例。直接替换 Python 时钟、模型或内部对象的测试继续由原 Python 测试套件覆盖。独立进程补测见 `tests/team/rust_wire.py` 和 `tests/rust_team_check.py`。
- 压测时间包括回环 HTTP、服务器处理和驱动端等待。首次同步从发起同步请求到读取全部响应字节。协作延迟从同一轮并发写入开始，到某客户端收到最后一笔变动并同步完成。Linux 的峰值 RSS 只统计被测服务进程，基础压测关闭 Rust 的 AI 子进程。这些指标不能代替公网浏览器的交互测量。
