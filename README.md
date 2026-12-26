<div align="center">
  <img src="public/boundless.svg" alt="无界笔记 · Boundless" width="76" height="76" />
  <h1>无界笔记 · Boundless</h1>
  <p><strong>开源、可私有部署的现代 Notion 替代品</strong></p>
  <p>块编辑器 · 三栏排版与 KaTeX 公式 · 8 视图数据库与原生图表 · 多工作区实时协作 · 大文件断点续传 · 内置 AI 与远程 MCP</p>
  <p>
    <a href="#45-秒产品演示">▶ 45 秒新版演示</a> ·
    <a href="README.en.md">English</a> ·
    <a href="#复制给-ai一键部署到你的服务器">一键部署</a> ·
    <a href="docs/guide.md">使用指南</a> ·
    <a href="docs/team.md">团队版与 AI</a> ·
    <a href="#rust-team">运行 Rust 团队版</a> ·
    <a href="#rust-core">试用 Rust 个人版</a> ·
    <a href="docs/remote-mcp.md">远程 MCP</a> ·
    <a href="docs/deploy.md">部署与备份</a> ·
    <a href="CHANGELOG.md">版本记录</a> ·
    <a href="LICENSE">MIT 许可证</a>
  </p>
</div>

---

**无界笔记（Boundless）** 把文档、多维表格和实时协作放在同一个自托管工作区里。笔记和附件由你保管。使用外部 AI 时，所选内容会发送给你配置的模型服务。

**团队版现已支持 Rust。** 日常笔记、权限校验、附件、实时协作和远程 MCP 都由 Rust 服务处理。需要内置 AI 时，再启用独立的 Python 进程。已有 Python 团队版可以沿用工作区数据。

[复制 AI 部署提示词](#复制给-ai一键部署到你的服务器) · [在本机运行](#rust-team) · [从 Python 团队版切换](docs/rust-team.md)

## 45 秒产品演示

> 点击下方动图可直接打开带配乐的完整版演示视频（[`docs/assets/boundless-demo.mp4`](docs/assets/boundless-demo.mp4)，1280×720 · 45 秒）。

[![无界笔记新版产品演示（点击观看完整有声视频）](docs/assets/demo-preview.gif)](docs/assets/boundless-demo.mp4)

| 时间段 | 演示内容 |
| --- | --- |
| `00:00 – 00:05` | 现代工作区总览：三栏 KPI 排版、KaTeX 数学公式、收藏/共享/私人侧边栏与内嵌数据库 |
| `00:05 – 00:14` | 输入 `/柱状图` 秒建图表：自动生成「分类」「数值」列与配套数据表，支持一键「填入示例数据」 |
| `00:14 – 00:23` | 原生 4 种图表（柱状图 / 条形图 / 折线图 / 环形图）顶部 1 键切换，同一份数据联动表格与看板 |
| `00:23 – 00:30` | 多工作区切换、对齐 Notion 的统一设置弹窗、模板中心与深浅双主题无缝切换 |
| `00:30 – 00:37` | 内置 AI 助手（页面/选区上下文、修改预览）、多模型配置与一键连接 Codex 远程 MCP |
| `00:37 – 00:45` | TypeScript + Python/SQLite 自托管技术架构与开源生态总览 |

---

## 核心特性实景展示

### 1. 现代块编辑器、三栏排版与 KaTeX 公式

每个页面由可自由拖放、嵌套与批量转换的内容块组成，支持两栏 / 三栏自由分栏、行内与块级 KaTeX 数学公式、标注框、折叠块、代码块、目录、网页书签、合并单元格简单表格，以及带侧边栏滚动位置保持的顺滑导航体验。

![无界笔记现代工作区：三栏指标卡片、KaTeX 数学公式与原生柱状图](docs/assets/shot-workspace.png)

### 2. 8 视图数据库与原生可视化图表（手动 & AI 均原生支持）

数据库中的每一条记录本身也是一篇完整页面。同一数据源支持 **表格、看板、列表、画廊、日历、时间线、图表、录入表单** 8 种视图无缝切换；图表视图原生提供 **柱状图、条形图、折线图、环形图** 4 种图形：

- **斜杠直建**：正文输入 `/柱状图`、`/条形图`、`/折线图`、`/环形图` 或 `/饼图`，自动创建带「分类」「数值」列及配套 **数据表** 标签的组件；空表时提供「切到数据表录入」「新建记录」「填入示例数据」一键引导。
- **顶部 1 键控制**：图表右上角直接内置 **图表类型 / 分组依据 / 统计值** 三个快捷下拉，支持一键「新建数值列」，无需翻找深层菜单。
- **高性能表格引擎**：TypeScript 虚拟滚动支撑 10 万级数据行，支持列冻结、跨格粘贴、批量编辑、三层嵌套筛选条件组、子项目树、人员列与公式/关联/汇总属性。

<table>
  <tr>
    <td><img src="docs/assets/shot-charts.png" alt="原生图表与顶部 1 键快捷控制栏" /></td>
    <td><img src="docs/assets/shot-slash-chart.png" alt="输入 /柱状图 秒建图表并一键填入示例数据" /></td>
  </tr>
  <tr>
    <td align="center"><sub>原生柱状图与顶部 1 键切换图型 / 分组 / 统计值</sub></td>
    <td align="center"><sub>输入 <code>/柱状图</code> 自动配齐数据表，一键填入示例数据即刻成图</sub></td>
  </tr>
</table>

### 3. 多工作区、统一设置中心与团队实时协作

- **对齐 Notion 的统一设置弹窗**：将账号、外观偏好、通知、设备、成员、团队空间、侧边栏自定义、导入导出、AI 与模型、MCP 连接与活动日志全部收拢在一处，支持设置内实时搜索。
- **多工作区隔离**：按需创建多个独立工作区并快速切换，每个工作区独立保存偏好与数据边界。
- **模板中心、回收站与历史版本**：内置开箱即用的个人/团队/研发模板库，支持页面历史快照回溯与精细回收站恢复。
- **实时协同**支持协作者光标、`@提及`、区块评论和增量同步。公开链接可设为查看、评论或编辑。

![统一设置弹窗：偏好、工作空间、成员、AI 与模型及 MCP 连接](docs/assets/shot-settings.png)

### 4. 内置 AI 助手与一键远程 MCP（支持 Codex / Claude）

- **内置 AI 助手**：支持按账号独立配置 OpenAI 兼容供应商（自动适配 `/responses` 与 `/chat/completions`，新建或留空 Base URL 默认支持 [api.qijixing.fun](https://api.qijixing.fun)）。支持选区改写、整页按需阅读、`@` 引用页面、**直接创建原生图表数据库组件**、流式草稿预览与一键撤销。
- **共享自定义代理与自动化**：可为团队成员创建限定资料范围的专属代理，支持定时与事件驱动后台任务。
- **远程 MCP 与 Codex 一键接入**：内置 OAuth 浏览器细粒度授权，在「设置 → MCP 与连接」选择 Codex 桌面端或命令行，复制提示词即可自动完成接入，所有敏感写入支持审批与撤销。

<table>
  <tr>
    <td><img src="docs/assets/shot-ai.png" alt="内置 AI 助手侧边栏与按需阅读预览" /></td>
    <td><img src="docs/assets/shot-mcp.png" alt="MCP 与连接：一键复制 Codex 配置提示词与权限审计" /></td>
  </tr>
  <tr>
    <td align="center"><sub>内置 AI 助手：页面上下文、步骤追踪与修改前预览</sub></td>
    <td align="center"><sub>远程 MCP：一键复制 Codex 配置提示词与细粒度操作审计</sub></td>
  </tr>
</table>

---

## 三种运行模式对比

| 模式 | 适用场景 | 数据与附件位置 | 核心能力 |
| --- | --- | --- | --- |
| **团队版（Team）** | 多人协作、多工作区、内置 AI、远程 MCP（推荐） | 独立服务器目录（SQLite WAL + 独立附件库） | 邀请注册、权限控制、Yjs 实时协同、多工作区、内置 AI、OAuth 远程 MCP、大文件断点续传 |
| **单人私有版（Private）** | 个人跨电脑自托管、本机 CLI 与 stdio MCP | 服务器 `data/` 目录（SQLite + 分类型附件目录） | 零前端构建、仅需 Python 3.9+、SSH 隧道或可选 HTTPS 单人密码、24 个本地 MCP 工具 |
| **单文件网页版（Standalone）** | 离线试用、纯静态网站托管 | 当前浏览器 IndexedDB（`.ink` 备份迁移） | 单个自包含 `dist/boundless.html`，无需后端服务器 |

单人私有版现在有两种后端。默认的 Python 后端提供本地 CLI 和 stdio MCP。[实验性的 Rust 后端](#rust-core)可独立运行，支持流式附件传输、公式计算和在线备份。团队版的 Rust 服务和 Python 服务沿用同一套团队数据格式。

---

## 复制给 AI，一键部署到你的服务器

将对应版本的整段提示词发给具备 SSH 操作能力的 AI（如 Codex / Claude Code / Antigravity），即可自动完成检查、部署与验证。**请勿在对话中发送服务器密码、私钥或模型 API Key。**

<details open>
<summary><strong>Rust 团队版部署提示词（推荐，内置 AI 可选）</strong></summary>

```text
请通过已有 SSH 连接，在我的 Linux 服务器上部署无界笔记 Rust 团队版并验收。
仓库 https://github.com/somethingforheheda/boundless-notes
先读 docs/rust-team.md、docs/team.md、docs/remote-mcp.md 和 SECURITY.md。
确认目标主机、数据目录、已有版本和专用域名。安装软件、创建凭据、修改安全设置或共享服务前先问我。
不要索取密码、私钥或模型 Key，不改其他项目，不重启主机。

1. 从 main 取源码，记录提交号。在独立目录检查 Rust 稳定版、Cargo、C 编译器和 Node.js 24。
   在仓库根目录执行 npm ci、npm run build:engine、npm run build:team，然后执行
   cargo build --locked --release --manifest-path rust/Cargo.toml -p boundless-team
   使用 rust/target/release/boundless-team。仓库的 Compose 和 ops/deploy.py 用于单人版。
2. 用独立的持久化目录存放团队数据。已有数据先备份，在副本上验证恢复，单独保管加密密钥。
   已有团队版升级时保留原工作区和密钥，切换前停旧服务。单人库先按迁移指南转换。
   新安装先用 --root <源码绝对路径> --data <团队数据绝对路径> --port 29664 在本机启动，
   通过 SSH 转发让我在浏览器设置所有者。完成后停止临时进程。
3. 如需内置 AI，在独立 Python 3.12 虚拟环境安装 requirements-team.txt，
   给 Rust 加 --ai-python <虚拟环境的 Python 绝对路径>，由它管理 AI 进程。
4. 保留 --root 和 --data，配置单实例常驻服务。HTTPS 模式使用
   --origin https://<专用域名> --web-port 29664 --cli-port 29663。
   只反代本机 Web 端口，CLI 端口保持私有。保留 Host 和认证头，支持 WebSocket、
   流式响应、4 MiB 上传分片与 MCP OAuth 发现。无域名时继续用本机端口和 SSH 转发。
5. 核查 /mode.json 就绪和 X-Boundless-Engine: rust 响应头。验证未登录不能读私有笔记，
   用隔离样例测试双人编辑、附件续传和重启恢复。启用远程 MCP 时验证发现地址与未授权 401，
   浏览器授权由我完成。说明 AI 是否启用、访问方式、版本、备份与回退步骤，清理测试实例。
```

[构建、更新与回退](docs/rust-team.md) · [团队版备份与恢复](docs/team.md) · [连接远程 MCP](docs/remote-mcp.md)

</details>

<details>
<summary><strong>Python 团队版部署提示词（沿用原有 Python 服务）</strong></summary>

```text
请通过已有 SSH 连接帮我部署无界笔记团队版，仓库为 https://github.com/somethingforheheda/boundless-notes 。
先读 docs/team.md、docs/remote-mcp.md 与 SECURITY.md。确认服务器、独立目录和域名。如已有数据，先确认版本和备份。
不要覆盖旧库、改动其他项目或重启主机。安装软件、创建凭据、修改安全设置和共享服务前先征求同意。
不要让我把密码、私钥或模型 Key 发到对话里。

1. 从 main 获取源码并记录提交号。使用独立的 Python 3.12 环境，安装 requirements-team.txt。
   用 Node.js 22 或 24 执行 npm ci、npm run build:engine 和 npm run build:team。仓库里的 Compose 和 ops/deploy.py 只部署单人版。
2. 给团队版使用独立、持久化的数据目录。首次运行 python -m team --data <团队数据目录> --port 29664。
   只监听回环地址。通过 SSH 本地转发让我在浏览器完成所有者设置。若需迁移，先按文档在副本上操作。
3. 首次设置完成后，使用同一数据目录配置单实例常驻服务。若有域名，增加 --origin https://<专用域名>，
   配置 HTTPS 反向代理，保留 Host，支持 /live 及 /s/<分享代码>/live 的 WebSocket 和流式响应。
   确认附件上传接口可接收完整的 4 MiB 分片。为导入、同步和转写分别检查请求体限制。
4. 如果启用远程 MCP，按 docs/remote-mcp.md 配置授权发现和回调所需的路由，保留认证请求头。
   检查公开发现接口返回正确的站点地址，未带凭据的 MCP 请求返回 401。让我本人在浏览器选择权限。
5. 验证未登录不能访问私有笔记和 AI 接口，用测试页检查实时协作和大文件续传。
   给我访问方式、版本、数据目录、密钥备份说明和回退步骤。
```

详见 [团队版运行、模型配置与迁移指南](docs/team.md) 和 [远程 MCP 配置说明](docs/remote-mcp.md)。

</details>

<details>
<summary><strong>Python 单人版部署提示词（轻量个人自托管 · 本机 stdio MCP）</strong></summary>

```text
请直接帮我部署无界笔记（Boundless），执行命令并验证结果。
仓库 https://github.com/somethingforheheda/boundless-notes

我要在不同电脑上打开同一套笔记，笔记和附件都保存在我的 Linux 服务器上。
使用已有 SSH 连接。缺少信息时，先问我 SSH 别名（或用户名@主机）和可用的子域名。
不要索取私钥或密码。安装软件、改 DNS、防火墙或共享服务前，先说明改动并等我确认。

1. 在本地独立目录克隆仓库，阅读 docs/deploy.md 和 SECURITY.md。
   检查 Python 3.9+、SQLite、systemd、权限、剩余空间、端口和已有部署。
   如果已有笔记，先核对数据目录并备份，保留原配置和回退版本。不要覆盖其他项目或重启主机。
2. 按部署指南第 3 节部署 private 模式到 /opt/boundless-notes，按第 4 节配置并验证开机自启。
   数据保存在 /opt/boundless-notes/data/。18644 只允许本机访问，绝不能对公网开放。
3. 有域名时按第 7 节配置 HTTPS、证书续期和单人密码。只代理 127.0.0.1:18645。
   首次通过 SSH 本地转发打开 http://127.0.0.1:18644/setup，让我自己设置至少 12 个字符的密码。
   没有域名时先完成私有部署，建立 SSH 本地转发，给我可直接打开的本机地址和重连命令。
4. 实测服务和数据目录。若启用 HTTPS，验证公网未登录访问 /api/state 返回 401、/setup 返回 404。
   最后给我访问链接、部署版本、数据位置、备份与升级命令。说明哪些步骤还需要我完成。
```

详见 [单人版部署与备份指南](docs/deploy.md)。

</details>

---

## 本机快速运行

### 1. 零依赖运行单人私有版（Python 3.9+）

```sh
python3 -B server.py private
```

打开 [http://127.0.0.1:18644/](http://127.0.0.1:18644/) 即可使用。空行输入 `/` 插入任意内容块或 `/柱状图` 新建图表，按 `⌘ K` / `Ctrl K` 全局速搜。若运行在远程 Linux 服务器上，可通过 SSH 隧道访问：

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18644:127.0.0.1:18644 user@your-server
```

<a id="rust-team"></a>

### 2. 本机运行 Rust 团队版

在 Linux 或 macOS 上准备 Rust 稳定版、Cargo、C 编译器和 Node.js 24。从仓库根目录运行以下命令。

```sh
npm ci
npm run build:engine
npm run build:team
cargo build --locked --release --manifest-path rust/Cargo.toml -p boundless-team
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" --port 29664
```

打开 [本机工作区](http://127.0.0.1:29664/) 创建所有者账号。现在就可以邀请成员、协作编辑和使用本机 MCP。要通过 HTTPS 连接远程 MCP，请按 [Rust 部署指南](docs/rust-team.md) 配置专用域名。

**启用内置 AI** 时，先按 `Ctrl+C` 停止刚才的进程。用 Python 3.12 安装 AI 依赖，再启动同一个工作区。

```sh
python3.12 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-team.txt
rust/target/release/boundless-team --root "$PWD" --data "$PWD/.local/team-workspace" \
  --port 29664 --ai-python "$PWD/.local/venv/bin/python"
```

进入「设置 → AI 与模型」配置自己的模型服务。Rust 会启动独立的 AI 进程。中断的生成请求需要手动重试。

<details>
<summary><strong>使用原有 Python 团队版</strong></summary>

已有 Python 环境的用户也可以沿用 [Python 启动方式](docs/team.md)。两个后端使用相同的团队数据格式，同一目录只运行一个主服务。切换前先备份工作区和密钥。

```sh
python3.12 -m venv .local/venv
.local/venv/bin/python -m pip install -r requirements-team.txt
npm ci && npm run build:engine && npm run build:team
.local/venv/bin/python -m team --data .local/team-workspace --port 29664
```

</details>

### 3. 打包单文件纯前端版本

```sh
python3 -B ops/standalone.py
```

将生成的 `dist/boundless.html` 放到任意 HTTPS 静态主机即可使用（笔记保存在当前浏览器 IndexedDB，随时可导出 `.ink` 完整备份）。

<a id="rust-core"></a>

### 4. 试用 Rust 个人版内核（实验性）

准备好 Rust、Cargo 和 C 编译器，在仓库根目录运行下面的命令。首次运行会编译程序和 SQLite。默认关闭 AI 时，只需 Rust 服务和仓库自带的网页资源。

```sh
cargo run --locked --release --manifest-path rust/Cargo.toml -p boundless-core -- private --port 18646 --data ./.local/rust-demo --web ./public
```

打开 [http://127.0.0.1:18646/](http://127.0.0.1:18646/)，写一条示例笔记，刷新后检查内容是否保留。按 `Ctrl+C` 停止服务。再次执行同一条命令会打开刚才的示例库。

- **已有笔记**请先备份，在单人库副本上验证。为每个运行中的服务使用独立数据目录，团队版继续使用自己的数据库。
- **公式和备份**支持 `today()`、`now()`、日期运算与在线快照。公式接口可以指定 UTC 偏移量，快照包含版本历史、附件和已配置的登录库。
- **可选 AI 接口**需要另行接入本地 AI 服务。确认时执行已预览的提案。不同区块的修改可合并，冲突时整份提案暂停写入。

<details>
<summary><strong>复制给 AI，在本机隔离试用 Rust 内核</strong></summary>

```text
请在本机试运行 https://github.com/somethingforheheda/boundless-notes 的 Rust 单人版。
从 main 获取源码，阅读 docs/rust-core.md，记录提交号。检查 Rust、Cargo、C 编译器和空闲端口。
缺少工具时先问我。使用新的临时数据目录，仅监听本机，保持 AI 关闭，不连接已有笔记。
按 README 启动服务，检查首页和 /api/health，用示例笔记验证重启后可读。
在服务运行时创建备份，启动另一个本机实例，仅用备份副本验证恢复，再停止验证实例。
告诉我试用地址、数据和备份位置、停止命令。不修改现有服务，不开放公网端口。
```

</details>

构建、双阶段 AI 提案、备份恢复和测试命令见 [Rust 内核指南](docs/rust-core.md)。

---

## 完整功能清单

- **块编辑与排版**：多级子页面、图标/封面、反向链接、收藏、侧栏滚动保持、两栏/三栏自由分栏、Markdown 快捷输入、富文本配色、行内与块级 KaTeX 数学公式、标注框、折叠列表、代码块、目录、书签、简单表格（合并单元格/配色/一键转数据库）、多块框选批量转换/移动/转为子页。
- **8 种数据库视图与原生图表**：表格、看板、列表、画廊、日历、时间线、表单、**原生图表（柱状图 / 条形图 / 折线图 / 环形图）**；支持 18 种属性类型（含人员列、日期范围、文件、公式、关联、汇总）、10 万行虚拟滚动、列冻结、拖拽重排、跨格粘贴、三层条件组筛选、子项目层级与列统计。
- **多工作区、模板与治理**：对齐 Notion 的统一设置弹窗、多工作区创建与隔离切换、模板中心（个人/团队/工程/内容分类）、页面历史版本回溯、升级版回收站、通知中心、`@提及` 与区块评论、可设置查看、评论或编辑权限的公开链接。
- **媒体与开放迁移**：图片灯箱与图注、浏览器原生音视频分段播放、大文件 4 MiB 分片断点续传与内容去重、无单附件体积付费门槛；支持 [Notion Markdown + CSV 导出包迁入](docs/migrate.md)，以及含附件 ZIP、CSV、Markdown、TSV、`.ink` 便携包和服务端 SQLite 快照备份。
- **AI 与 MCP 生态**：
  - 团队版内置 AI 助手（每账号独立模型与加密 Key、Responses/Chat 自动降级兼容、页面/选区精准上下文、原生页面图表创建、流式预览与撤销、共享自定义代理与定时任务）。
  - 团队版 HTTPS 远程 MCP（浏览器 OAuth 细粒度授权、一键 Codex 桌面端/命令行提示词、审批与撤销日志）。
  - 单人版命令行客户端 `boundless.py` 与标准输入输出 MCP（24 个工具，支持 `--read-only`、预演、版本冲突检查与原子批量写入）：

```sh
python3 -B boundless.py info
python3 -B boundless.py search "增长"
python3 -B boundless.py create "今日记录" --text "- [ ] 整理周报"
python3 -B boundless.py --read-only mcp
```

详见 [24 个工具与本地 MCP 指南](docs/agents.md) 及 [OpenAPI 3.1 定义](docs/openapi.json)。

---

## 技术架构与工程质量

- **全仓库 TypeScript 前端**：编辑器（`web/`）、数据库 v3 虚拟化与查询/公式引擎（`engine/`）及团队协作/AI 客户端（`client/`）统一使用 TypeScript 编写，经 `esbuild` 与独立规范校验产出浏览器 ESM 与单文件 HTML。
- **Rust 团队服务**使用 Axum、Tokio 和 SQLite WAL。浏览器用 Yjs，Rust 用 Yrs 合并富文本修改。WebSocket 传递协作者状态和同步通知。人工、AI 和 MCP 可以同时编辑不同区块，冲突写入会暂停。
- **可选 AI 进程**通过本机 Unix 套接字与 Rust 通信，负责 LangGraph、Deep Agents、文档提取、转写和计划任务。AI 进程意外退出后，Rust 会重启它，笔记保存和同步仍可用。
- **验证**可按 [Rust 团队版指南](docs/rust-team.md) 复跑两种后端的接口和性能对照。[切换测试](tests/rust_team_check.py)覆盖登录状态、令牌刷新、分片上传和回退。[公式差分测试](tests/formula_parity_check.mjs)对比前后端计算结果。

---

## 数据边界、安全与许可

- 私有单人版默认仅监听 `127.0.0.1`；公网部署请务必启用 HTTPS 密码入口或使用带完整账号权限系统的[团队版](docs/team.md)，上线前请先阅读 [SECURITY.md](SECURITY.md)。
- 单人版与团队版使用独立的数据目录；从单人版迁移到团队版请按 [迁移说明](docs/team.md) 在副本上验证后切换。
- 外部日历双向同步与第三方账号托管暂未提供；公式支持常用函数子集，音视频解码取决于浏览器能力。
- 本项目采用 [MIT 许可证](LICENSE) 开源。界面与交互设计参考了 Notion 的块编辑、多视图数据库、属性系统与工作区设置理念，所有编辑器、数据库引擎、存储与 AI/MCP 协议均独立实现。
