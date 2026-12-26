# 无界笔记 Rust 独立核心服务（个人版可选实验实现）

`rust/` 目录提供一个**可选、实验性**、零 `unsafe`（全 crate `#![forbid(unsafe_code)]`）的 Rust + Axum 个人版核心服务实现，目标是在**关闭 AI 时允许个人版脱离 Python**完成启动、笔记读写、流式附件存储、密码门禁、公式计算与在线热备；实测已验证个人版 `notebook.sqlite3` 版本历史、内容寻址附件与 `web-access.sqlite3` 密码库在 Python `server.py` 与 Rust `boundless-core` 间可双向读写与删原目录隔离恢复，同时作为未来 **Windows / macOS（Tauri 2.0）桌面客户端** 的可嵌入本地内核。

> **架构定位与未覆盖范围声明**：
> - 浏览器端继续保留纯 TypeScript 引擎（见 [database-v3.md](database-v3.md)），**不引入浏览器 WASM**，离线单 HTML（`boundless.html`）不受影响。
> - **线上团队版暂缓迁移 Rust**（现有团队版 `team/workspace.py` 已采用按页/按库分表写入，实测万页单人写 P50 `5.6 ms`、4 人并发写 P50 `18.9 ms`，当前优先做首屏同步与前端渲染延迟定位，而非整套重写）。
> - **个人单用户版无多账号权限系统（RBAC）**：当前个人版仅将 AI 提案身份绑定到服务端验证的本机回环上下文（`local-owner`）或反代登录会话（`web-owner:<session>`），`scope_page_ids` 仅代表所有者选定的目标页面范围；**多账号服务端撤权、只读角色与跨账号审批属于团队版接入前置条件，目前个人版 HTTP 服务未覆盖**（仅在代码层提供 `ScopeAuthorizer` 服务端钩子及对应单元测试）。

## 目录结构

- `rust/boundless-formula`：纯 Rust Formula 2.0 词法/语法解析器、栈式字节码 VM、列式 DAG 缓存与循环引用检测库，供后端原生执行公式（无需拉起 Node 或 Python）。已与前端 `engine/formula-engine.ts` 统一边界语义：
  - Unicode 码点 `split`/`replaceAll`（不撕裂 Emoji 代理对）；
  - 精确对齐 ECMAScript 空白集合的 `trim`（去除 BOM `\uFEFF`，保留非 JS 空白 `U+0085`）；
  - 最短可往返浮点格式化（对齐 ECMAScript `Number::toString`，含 `1e-7`/`1e+21` 及大整数精确往返）；
  - 任意长度 `0x`/`0b`/`0o` 字面量按 IEEE-754 最近偶数舍入至 `f64`（溢出至 `Infinity` 时双方统一报错）；
  - 统一严格公历日期语法（支持 `YYYY-M-D` 与 `YYYY/M/D` 及可选时间/时区，禁止 `2026-02-30`、`2026-2-30`、`2026/02/30` 与无秒小数时间 `13:15.5Z` 等非法格式，四位年份含 `0099` 零填充与 UTC 构造一致）；
  - **真实系统时钟与显式时区策略**：`/api/v1/formula/eval` 与 `/api/v1/tools/eval_formula` 共用一次真实系统时刻（`SystemTime::now()`），时区偏移按「请求参数 `tz_offset_min`（`-720..=840`）→ 环境变量 `BOUNDLESS_TZ_OFFSET_MIN` → 默认 `0`（UTC）」解析；固定测试时钟仅用于确定性单元测试。
  - `tests/formula_parity_check.mjs` 对比 TypeScript 与 Rust 的 AST 和字节码结果。共 153 个用例，其中 84 个包含期望值或错误断言。Rust 字节码支持的表达式会额外校验字节码结果。
  - `tz_offset_min` 表示本次计算使用的固定 UTC 偏移。比如北京时间传 480，尼泊尔时间传 345。浏览器按系统时区处理夏令时，Rust 不会根据地名推算切换规则。测试按样本对应的本地时刻提供偏移。跨夏令时计算时，请注意固定偏移无法表示同一表达式中的两种不同偏移。
- `rust/boundless-core`：可嵌入库（`lib.rs`）与薄 CLI 入口（`main.rs`），基于 Axum + Tokio + 内嵌 SQLite（WAL）：
  - `store.rs`：
    - 与 `server.py` / `media_store.py` 磁盘格式互通的 `notebook.sqlite3` 表结构与内容寻址目录（`images/`、`videos/`、`files/`、`uploads/`、`backups/`）。
    - **Commit-then-Publish（先落盘再发布）**：增量 `delta PUT` 先基于不可变 `&self` 暂存 `ValidatedOverlay` 并拼装文档字节，**绝不在 SQLite `tx.commit()` 成功前修改内存分片缓存**；提交期间不持有读锁阻塞并发读。若外部写入触发缓存重载失败，缓存置为 `Invalid` 并严格 **Fail-Closed**。
    - **在线热备覆盖完整恢复面**：`backup` 子命令经 SQLite Online Backup API 同时热备 `notebook.sqlite3` 与 `web-access.sqlite3`（若存在），校验 `PRAGMA integrity_check` 与附件 SHA-256，支持在持续写入期间安全热备及删除原目录后的隔离恢复。
  - `access.rs`：与 `web_access.py` 磁盘和协议双向互通的单用户密码门禁（`web-access.sqlite3`、`scrypt-17` 与 `pbkdf2-sha256-600000`、`__Host-inkstone` Cookie、滑动窗口限流、`/setup` 与 `/login` / `/logout`）。
  - `tools.rs`：原生 `/api/v1/info`、`/api/v1/tools` 与常用 `/api/v1/tools/{name}`（含 `if_revision` 乐观锁、`dry_run` 预览、`request_id` 幂等回执与原生 `eval_formula`）。
  - `ai_boundary.rs`：**两阶段不可变提案边界（`boundless-ai-narrow-v2`）**：
    - 关闭 AI 时返回 `503 ai_disabled`，无需任何 Python 进程。
    - **身份与授权全部取自服务端**：不信任请求体自报账号或权限列表；个人版由服务端根据连接通道或已验证 Cookie 派生 `VerifiedContext`，并绑定稳定的 `workspace_id`（不随改名漂移）。未来接入团队版时必须注入数据库驱动的 `ScopeAuthorizer`，在预览读取与确认提交两步分别执行服务端实时鉴权。
    - **阶段 1（`POST /api/ai/propose`）**：仅向可选 Python AI Sidecar 投影所有者选定的 `scope_page_ids`，**只调用一次模型**，拦截越权页面补丁（`422`）并生成含 `order_changed` 的 diff 预览，冻结不可变 `proposal_id` 返回（拒绝单步 `apply: true`）。
    - **阶段 2（`POST /api/ai/proposals/{id}/apply`）**：**绝不再调用模型**，按 `proposal_id` 校验服务端上下文与 `workspace_id`，执行**先定存活集、再合顺序、双侧锚点定位插入与槽内共同新增块序约束**的 3-way 区块级合并：保留已删除块不被重排复活、保留双侧锚点仍相邻的插入位置及双方共同新增块的兼容相对序，无法判定的重排、共同新增块反序或同块改删/改改冲突整体原子返回 `409 block_conflict`（跨页不落库）；重复确认走轻量回执幂等返回 `already_applied: true`。
    - **有界缓存与自动回收**：未确认提案受条目数与字节上限双重约束（超单条上限返回 `413`），确认成功后立即释放原页与补丁主体，仅留截断回复摘要的轻量回执且受独立字节上限（`DEFAULT_MAX_RECEIPT_BYTES = 512 KiB`）与条数上限约束，并由 60 秒后台定时任务回收过期提案与过期回执。
  - `server.rs`：双监听（本地回环 `--port` + 可选反向代理 `--web-host` / `--web-port`）、流式附件上传（`Body::into_data_stream`）与流式 Range 下载（`ReaderStream` 64 KiB 缓冲），暴露 `start_embedded` 供桌面壳内嵌。

## 构建、分发体积与运行

实测空目录独立发行包体积（`darwin/arm64` release 构建，随功能补齐可能略有浮动）：
- `boundless-core` 可执行文件：**`~3.65 MB`**（内嵌 SQLite）
- 必需静态资源（`public/` + `access.html` + `access.js`）：**`1.12 MB`**
- **完整独立发行包总计：`~4.76 MB`**（已在脱离源码仓库的空目录完成端到端启动验收；Linux 目标平台的刷盘耗时与大附件连续峰值 RSS 仍须在目标 Linux 硬件单独实测）。

```bash
# 编译发布版与差分工具并运行 Rust 测试
cd rust
cargo test --workspace --release
cargo build --release -p boundless-core
cargo build --release -p boundless-formula --example diff_eval

# 1. 个人私有模式（默认关闭 AI，无需 Python）
./target/release/boundless-core private --port 18644 --data ../data --web ../public

# 2. 启用 HTTPS 反向代理密码门禁（兼容 web-access.sqlite3）
./target/release/boundless-core private \
  --port 18644 --web-host notes.example.org --web-port 18645 \
  --data ../data --web ../public

# 3. 可选挂载独立 Python AI Sidecar（仅授权选定上下文，不暴露 SQLite）
./target/release/boundless-core private \
  --port 18644 --data ../data --web ../public \
  --ai-url http://127.0.0.1:18650/propose

# 4. 零 Python 在线热备（服务运行写入期间同时热备 notebook.sqlite3 + web-access.sqlite3 + 附件）
./target/release/boundless-core backup --data ../data --out /path/to/backup
```

## 两阶段不可变 AI 提案示例

```bash
# 阶段 1：仅调用一次 AI 生成不可变提案与 diff 预览（不写库；身份由服务端连接/登录态派生）
POST /api/ai/propose
{
  "prompt": "润色第一段文案",
  "scope_page_ids": ["p_public"]
}
# -> 返回 { "proposal_id": "prop_...", "applied": false, "principal": "local-owner", "workspace_id": "ws_...", "base_rev": 2, "page_patches": {...}, "diff": {...} }

# 阶段 2：用户确认后按提案 ID 执行（绝不再调模型；校验服务端会话与 workspace_id + 3-way 区块合并 + 幂等）
POST /api/ai/proposals/prop_.../apply
{}
```

## 验证方式

从源码包根目录运行以下命令。需要 Rust 工具链、Node.js 和 Python。验证使用本机临时数据和模拟 AI 服务。

```bash
cargo clippy --locked --manifest-path rust/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --locked --manifest-path rust/Cargo.toml --workspace --release
cargo build --locked --manifest-path rust/Cargo.toml --workspace --release --bins --examples
node tests/formula_parity_check.mjs
python3 tests/rust_core_check.py
```

Rust 测试覆盖失败回滚、并发写入、区块合并、提案回收和服务端授权钩子。端到端测试会在本机启动临时实例，检查公式时钟、登录、两阶段 AI 提案、并发备份及空目录发行包。恢复测试会删除临时原始数据，再用 Python 和 Rust 分别检查恢复后的版本、标题、登录和附件内容。

## 桌面端（Windows / macOS）演进适配

`boundless-core` 已拆分为可嵌入库（`lib.rs` + `server::start_embedded`）与薄 CLI 入口（`main.rs`），适配未来 **Tauri 2.0（macOS WKWebView + Windows WebView2）** 跨平台桌面客户端路线：

- **统一内核**：桌面壳可直接将 `boundless-core` 作为 Cargo 依赖嵌入进程内，启动 `127.0.0.1:0` 临时回环端口服务现有纯 TypeScript 前端（`public/`），无需打包 Electron 或 Python 运行时。
- **跨平台存储兼容**：`store.rs` 已针对 Windows 处理目录 `fsync`（`#[cfg(unix)]`）与跨卷附件 `hard_link` → `copy` 回退，桌面端本地 SQLite 笔记库与自托管服务器保持同一磁盘格式。

## 回退说明

- 本实现为个人版可选实验模块，不替换线上团队版 Python 服务；已实测个人版 `notebook.sqlite3` 版本历史、附件目录与 `web-access.sqlite3` 密码库可与 `python3 server.py private --data ...` 双向读写并独立恢复（不含团队版多账号与协同数据）。
