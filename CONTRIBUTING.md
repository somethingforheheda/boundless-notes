# 参与开发

[README](README.md) · [安全说明](SECURITY.md) · [部署](docs/deploy.md)

单人版使用浏览器原生模块、Python 3.9 以上的标准库和 SQLite。前端测试使用 Node.js 22 或更新版本。运行单人版无需安装 npm 或 pip 包。

[团队版](docs/team.md)使用 Python 3.12 和 TypeScript。先在独立环境中安装 `requirements-team-dev.txt`，执行 `npm ci` 和 `npm run test:team`。`team/static/` 存放构建产物，发布源码时不提交该目录。

## 目录

| 位置 | 主要职责 |
| --- | --- |
| `public/app.js`、`navigation.js`、`ui.js` | 路由、侧栏、窗口、快捷键和可复用控件 |
| `public/editor.js`、`blocks.js`、`rich.js` | 内容块、选择范围、拖动和富文本 |
| `public/simple.js`、`cells.js` | 简单表格、单元格合并、颜色和行列变化 |
| `public/database.js`、`views.js`、`layouts.js`、`properties.js` | 表格、视图、分组和属性 |
| `public/model.js`、`formula.js` | 文档结构、筛选、汇总、公式解释器 |
| `public/storage.js`、`state.js`、`history.js` | 双存储、版本检查、重试、草稿与冲突处理 |
| `public/media.js`、`transfer.js`、`archive.js`、`migration.js` | 媒体上传、播放器、备份、Markdown 和 ZIP |
| `team/`、`client/` | 团队版账号、权限、实时协作、内置 AI 和浏览器界面 |
| `server.py` | HTTP 服务、存储、分片上传、版本和备份 |
| `notebook_api.py`、`boundless.py` | 操作定义、命令行以及 MCP 标准输入输出服务 |
| `ops/` | 独立网页、发布包、校验、项目部署和备份工具 |
| `tests/` | 本地、浏览器与大文件回归测试 |

## 开发

在项目根目录运行 `python3 -B server.py private --port 19644 --data .local/dev`。开发时可直接打开 [源模块入口](http://127.0.0.1:19644/index.html)。修改浏览器模块后刷新即可。新增文件或修改 Python 代码后重启开发进程。

正常首页 `/` 在服务启动时用 `ops/standalone.py` 合并模块，减少跨网络的请求。静态资源 URL 含内容摘要。修改或新增模块后，重新启动开发服务并同时检查打包首页和单文件页面。

1. 模块使用单行具名导入。引用同目录下文件，写作 `import {a,b} from './example.js'`。不要引入循环依赖。打包器不支持默认导出、导入别名或动态模块。
2. 页面、属性、记录、块和视图使用各自的稳定 ID。显示名可以修改。增加字段时兼容已有工作区。对真实数据运行转换前，在隔离的副本上验证导出和恢复。
3. 通过 `change` 提交可撤销的用户操作。文本连续输入使用 `typing`。富文本进入 DOM 前用 `cleanHTML` 处理。公式通过受限表达式解释器计算。
4. 在 `notebook_api.SPEC` 描述新增接口。读操作同时列入 `READS`。修改已有内容的工具列入 `GUARDED`。覆盖预演、过期版本、锁定页面和被拒绝时无副作用的场景。
5. 更新中英文界面文案、用户手册和测试。保留可访问名称，检查键盘操作、窄屏和深浅色。

## 验证

```sh
python3 -B -m unittest discover -s tests -v
node --test tests/*.test.js
python3 -B tests/large_upload.py
python3 -B tests/browser_check.py
```

前两条是自动化回归。服务端测试在临时目录和本机随机端口运行。大文件脚本使用 257 MiB 样本做完整上传、回读、摘要与尾部分段检查。运行前留出约 1 GiB 临时磁盘空间。

最后一条命令启动供浏览器手工点击的临时检查页。依次打开 [私有存储测试](http://127.0.0.1:19744/check.html) 和 [本地存储测试](http://127.0.0.1:19743/check.html)，点击 `Run checks`，确认出现 `All storage checks passed`。测试使用生成的文件和图片。它会在浏览器测试来源留下示例数据。用 Ctrl C 结束临时服务。请使用单独的测试端口。

接口定义更新后，在项目根目录同步 JSON。

```sh
python3 -B -c 'import json, notebook_api; print(json.dumps(notebook_api.openapi(), ensure_ascii=False, indent=2))' > docs/openapi.json
```

## 发布

```sh
python3 -B ops/standalone.py
python3 -B ops/package.py
python3 -B ops/package.py --runtime
```

`dist` 中的 ZIP 与 tar.gz 是可分发的源码。单文件 HTML 是浏览器版。运行包只包含服务器需要的文件。使用 `SHA256SUMS.txt` 与 `runtime.sha256` 核对输出。

发行包只包含 `ops/package.py` 中列出的文件。新增源码、测试或文档时，请同步更新清单。发布前请解压到新目录并重新运行测试。检查归档中没有实际笔记、数据库、备份、日志、个人启动器、密钥或私有地址。更新版本号时同步检查 `package.json`、服务、打包器、命令行和 OpenAPI。

## 反馈问题

描述操作步骤、实际结果、预期结果、浏览器与系统版本、保存模式。优先使用全新的示例工作区复现。涉及个人资料和安全问题时，请参考[报告问题说明](SECURITY.md)。
