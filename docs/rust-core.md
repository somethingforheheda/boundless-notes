# 无界笔记 Rust 独立核心服务（阶段 A）

`rust/` 目录提供一个可选、零 `unsafe`（全 crate `#![forbid(unsafe_code)]`）、单二进制交付的 Rust + Axum 核心服务原型，目标是让个人版在**关闭 AI 后可以完全脱离 Python** 完成启动、笔记读写、流式附件存储、密码门禁、公式计算与在线热备，并与现有 Python `server.py` 保持 **100% 磁盘格式双向兼容**。

浏览器端继续保留经过字节码 VM 优化的纯 TypeScript 引擎（见 [database-v3.md](database-v3.md)），不引入浏览器 WASM 依赖，离线单 HTML（`boundless.html`）与原有 Python 服务均不受影响。

## 目录结构

- `rust/boundless-formula`：纯 Rust Formula 2.0 词法/语法解析器、栈式字节码 VM、列式 DAG 缓存与循环引用检测库，供后端原生执行公式（无需拉起 Node 或 Python）。
- `rust/boundless-core`：基于 Axum + Tokio + 内嵌 SQLite（WAL）的独立服务二进制：
  - `store.rs`：与 `server.py` / `media_store.py` 完全一致的 `notebook.sqlite3` 表结构与内容寻址目录（`images/`、`videos/`、`files/`、`uploads/`、`backups/`）；采用按页 `RawValue` 原始字节分片缓存，增量 `delta PUT` 避免整库反序列化与深拷贝。
  - `access.rs`：与 `web_access.py` 磁盘和协议完全互通的单用户密码门禁（`web-access.sqlite3`、`scrypt-17` 与 `pbkdf2-sha256-600000`、`__Host-inkstone` Cookie、滑动窗口限流、`/setup` 与 `/login` / `/logout`）。
  - `tools.rs`：原生 `/api/v1/info`、`/api/v1/tools` 与常用 `/api/v1/tools/{name}`（含 `if_revision` 乐观锁、`dry_run` 预览、`request_id` 幂等回执与原生 `eval_formula`）。
  - `ai_boundary.rs`：核心服务与可选 Python AI Sidecar 的窄边界（`boundless-ai-narrow-v1`）。关闭 AI 时返回 `503 ai_disabled` 且无需任何 Python 进程；开启 `--ai-url` 时仅向 AI 投影调用方明确授权的 `scope_page_ids`，并由 Core 拦截越权页面补丁（`422`）及执行最终乐观锁提交。
  - `main.rs`：双监听（本地回环 `--port` + 可选反向代理 `--web-host` / `--web-port`）、真正恒定内存的流式附件上传（`Body::into_data_stream`）与流式 Range 下载（`ReaderStream` 64 KiB 缓冲）。

## 构建与运行

```bash
# 编译单文件发布版（约 3–4 MB，内嵌 SQLite）
cd rust
cargo test --workspace
cargo build --release -p boundless-core

# 1. 个人私有模式（默认关闭 AI，完全脱离 Python）
./target/release/boundless-core private --port 18644 --data ../data --web ../public

# 2. 启用 HTTPS 反向代理密码门禁（兼容 web-access.sqlite3）
./target/release/boundless-core private \
  --port 18644 --web-host notes.example.org --web-port 18645 \
  --data ../data --web ../public

# 3. 可选挂载独立 Python AI Sidecar（仅授权窄上下文，不暴露 SQLite）
./target/release/boundless-core private \
  --port 18644 --data ../data --web ../public \
  --ai-url http://127.0.0.1:18650/propose

# 4. 零 Python 在线热备（SQLite Online Backup + 附件 SHA-256 逐文件校验）
./target/release/boundless-core backup --data ../data
```

## 窄 AI 边界请求示例

```json
{
  "prompt": "润色本页标题并总结要点",
  "scope_page_ids": ["p_public"],
  "apply": false
}
```

## 验证方式

```bash
# Rust 单元测试与零告警静态检查
cd rust && cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings

# 跨引擎互通（Python <-> Rust SQLite/附件/密码门禁）、流式大文件、工具 API 与窄 AI 边界回归
python3 tests/rust_core_check.py
```

## 桌面端（Windows / macOS）演进适配

`boundless-core` 已拆分为可嵌入库（`lib.rs` + `server::start_embedded`）与薄 CLI 入口（`main.rs`），天然契合未来的 **Tauri 2.0（macOS WKWebView + Windows WebView2）** 跨平台桌面客户端路线：

- **统一内核**：桌面壳直接将 `boundless-core` 作为 Cargo 依赖嵌入进程内，启动 `127.0.0.1:0` 临时回环端口服务现有纯 TypeScript 前端（`public/`），无需打包 Electron（~150 MB Chromium）或本地 Python 运行时，安装包可控制在 **~8–12 MB**。
- **跨平台存储兼容**：`store.rs` 已针对 Windows 处理目录 `fsync`（`#[cfg(unix)]`）与跨卷附件 `hard_link` → `copy` 回退，桌面端本地 SQLite 笔记库与自托管 Linux 服务器保持同一磁盘格式。
- **桌面端可选 AI**：用户不启用 AI 时零 Python 依赖；启用 AI 时既可直连远程/本地大模型 API，也可连接团队版或本地窄接口 AI Sidecar。

## 演进与回退

- 本阶段不替换线上团队版 Python 服务；任何时刻均可直接切回 `python3 server.py private --data ...`，原有 `notebook.sqlite3`、`web-access.sqlite3` 与附件目录无需迁移。
- 后续阶段 B 将在 `team/` 内把 AI Agent 抽离为独立的窄接口 Sidecar，阶段 C 再以现有团队版测试集作为契约，逐步迁移多账号权限与实时协同核心。
