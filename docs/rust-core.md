# 无界笔记 Rust 独立核心服务（个人版可选实验实现）

`rust/` 目录提供一个**可选、实验性**、零 `unsafe`（全 crate `#![forbid(unsafe_code)]`）的 Rust + Axum 个人版核心服务实现，目标是在**关闭 AI 时允许个人版脱离 Python**完成启动、笔记读写、流式附件存储、密码门禁、公式计算与在线热备，与现有 Python `server.py` 保持 **100% 磁盘格式双向兼容**，同时作为未来 **Windows / macOS（Tauri 2.0）桌面客户端** 的可嵌入本地内核。

> **架构定位说明**：
> - 浏览器端继续保留纯 TypeScript 引擎（见 [database-v3.md](database-v3.md)），**不引入浏览器 WASM**，离线单 HTML（`boundless.html`）不受影响。
> - **线上团队版暂缓迁移 Rust**（现有团队版 `team/workspace.py` 已采用按页/按库分表写入，实测万页单人写 P50 `5.6 ms`、4 人并发写 P50 `18.9 ms`，当前主要体验优化方向是首屏同步与前端渲染延迟，而非整套重写）。

## 目录结构

- `rust/boundless-formula`：纯 Rust Formula 2.0 词法/语法解析器、栈式字节码 VM、列式 DAG 缓存与循环引用检测库，供后端原生执行公式（无需拉起 Node 或 Python）。已与前端 `engine/formula-engine.ts` 统一全部边界语义（Unicode 码点 `split`/`replaceAll` 不撕裂 Emoji 代理对、`trim` 去除 BOM `\uFEFF`、`format` 对齐 ECMAScript 科学计数法、`toNumber` 支持 `0x`/`0b`/`0o` 字面量、严格拒绝 `2026-02-30` 等非法日历日期），通过 95 项无舍入精确差分校验。
- `rust/boundless-core`：可嵌入库（`lib.rs`）与薄 CLI 入口（`main.rs`），基于 Axum + Tokio + 内嵌 SQLite（WAL）：
  - `store.rs`：
    - 与 `server.py` / `media_store.py` 完全一致的 `notebook.sqlite3` 表结构与内容寻址目录（`images/`、`videos/`、`files/`、`uploads/`、`backups/`）。
    - **Commit-then-Publish（先落盘再发布）**：增量 `delta PUT` 先基于不可变 `&self` 构造 `ValidatedOverlay` 并拼装文档字节，**绝不在 SQLite `tx.commit()` 成功前修改内存分片缓存**；同时释放读锁避免写入阻塞并发读。若外部写入触发缓存重载失败，缓存进入 `Invalid` 状态并 **Fail-Closed（拒绝基于旧缓存读写或提交）**。
    - **在线热备覆盖完整恢复面**：`backup` 子命令使用 SQLite Online Backup API 同时热备 `notebook.sqlite3` 与 `web-access.sqlite3`（若存在），逐一校验 `PRAGMA integrity_check` 与附件 SHA-256，可在服务持续写入期间安全执行，且支持删除原目录后仅靠备份目录独立恢复版本、附件与密码登录。
  - `access.rs`：与 `web_access.py` 磁盘和协议双向互通的单用户密码门禁（`web-access.sqlite3`、`scrypt-17` 与 `pbkdf2-sha256-600000`、`__Host-inkstone` Cookie、滑动窗口限流、`/setup` 与 `/login` / `/logout`）。
  - `tools.rs`：原生 `/api/v1/info`、`/api/v1/tools` 与常用 `/api/v1/tools/{name}`（含 `if_revision` 乐观锁、`dry_run` 预览、`request_id` 幂等回执与原生 `eval_formula`）。
  - `ai_boundary.rs`：**两阶段不可变提案边界（`boundless-ai-narrow-v2`）**：
    - 关闭 AI 时返回 `503 ai_disabled`，无需任何 Python 进程。
    - **阶段 1（`POST /api/ai/propose`）**：仅向可选 Python AI Sidecar 投影调用方授权的 `scope_page_ids`，**只调用一次模型**，校验补丁未越权（越权返回 `422`）并校验页/块结构后，保存绑定 `actor`、`workspace`、`base_rev`、`base_pages` 与确切 `proposed_pages` 的不可变 `proposal_id` 返回预览（禁止单步 `apply: true` 跳过确认）。
    - **阶段 2（`POST /api/ai/proposals/{id}/apply`）**：**绝不重新调用模型**，按 `proposal_id` 幂等执行已批准的精确补丁；提交前重查 `actor` 与实时权限范围（撤权返回 `403 scope_revoked`），并执行 **3-Way 区块级合并与冲突检测**：同块并发编辑返回 `409 block_conflict` 保留用户修改，同页不同块并发编辑自动安全合并并保留双方修改，重复点击确认幂等返回 `already_applied: true`。
  - `server.rs`：双监听（本地回环 `--port` + 可选反向代理 `--web-host` / `--web-port`）、流式附件上传（`Body::into_data_stream`）与流式 Range 下载（`ReaderStream` 64 KiB 缓冲），同时暴露 `start_embedded` 供桌面壳内嵌。

## 构建、分发体积与运行

实测空目录独立发行包体积（`darwin/arm64` release 构建）：
- `boundless-core` 可执行文件：**`3.60 MB`**（内嵌 SQLite）
- 必需静态资源（`public/` + `access.html` + `access.js`）：**`1.12 MB`**
- **完整独立发行包总计：`4.71 MB`**（已在脱离源码仓库的空目录中完成端到端验收；Linux 生产目标平台的刷盘性能与真实连续 RSS 峰值仍需在目标 Linux 硬件单独实测）。

```bash
# 编译发布版并运行单元测试
cd rust
cargo test --workspace --release
cargo build --release -p boundless-core

# 1. 个人私有模式（默认关闭 AI，无需 Python）
./target/release/boundless-core private --port 18644 --data ../data --web ../public

# 2. 启用 HTTPS 反向代理密码门禁（兼容 web-access.sqlite3）
./target/release/boundless-core private \
  --port 18644 --web-host notes.example.org --web-port 18645 \
  --data ../data --web ../public

# 3. 可选挂载独立 Python AI Sidecar（仅授权窄上下文，不暴露 SQLite）
./target/release/boundless-core private \
  --port 18644 --data ../data --web ../public \
  --ai-url http://127.0.0.1:18650/propose

# 4. 零 Python 在线热备（支持服务运行写入期间热备 notebook.sqlite3 + web-access.sqlite3 + 附件）
./target/release/boundless-core backup --data ../data --out /path/to/backup
```

## 两阶段不可变 AI 提案示例

```bash
# 阶段 1：仅调用一次 AI 生成不可变提案与 diff 预览（不写库）
POST /api/ai/propose
{
  "prompt": "润色第一段文案",
  "scope_page_ids": ["p_public"],
  "actor": "owner"
}
# -> 返回 { "proposal_id": "prop_...", "applied": false, "base_rev": 2, "page_patches": {...}, "diff": {...} }

# 阶段 2：用户确认后按提案 ID 执行（绝不再调模型；重查权限 + 3-way 区块冲突检测 + 幂等）
POST /api/ai/proposals/prop_.../apply
{
  "actor": "owner",
  "current_scope_page_ids": ["p_public"]
}
```

## 验证方式

```bash
# 1. Rust 静态检查（零警告）与单元测试（含回滚、缓存失效 Fail-Closed、并发 CAS、在线热备、3-way 区块合并、公式边界）
cd rust && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace --release

# 2. 端到端回归：在线并发写入热备 + 删原目录隔离恢复（Python & Rust 登录/版本/16 MiB 附件）、
#    AI 两阶段提案 5 大场景、工具幂等、公式一致性与空目录完整发行包验收
python3 tests/rust_core_check.py
```

## 桌面端（Windows / macOS）演进适配

`boundless-core` 已拆分为可嵌入库（`lib.rs` + `server::start_embedded`）与薄 CLI 入口（`main.rs`），适配未来 **Tauri 2.0（macOS WKWebView + Windows WebView2）** 跨平台桌面客户端路线：

- **统一内核**：桌面壳可直接将 `boundless-core` 作为 Cargo 依赖嵌入进程内，启动 `127.0.0.1:0` 临时回环端口服务现有纯 TypeScript 前端（`public/`），无需打包 Electron 或 Python 运行时。
- **跨平台存储兼容**：`store.rs` 已针对 Windows 处理目录 `fsync`（`#[cfg(unix)]`）与跨卷附件 `hard_link` → `copy` 回退，桌面端本地 SQLite 笔记库与自托管服务器保持同一磁盘格式。

## 回退说明

- 本实现为可选实验模块，不替换线上团队版 Python 服务；任何时刻均可直接切回 `python3 server.py private --data ...`，原有 `notebook.sqlite3`、`web-access.sqlite3` 与附件目录无需迁移。
