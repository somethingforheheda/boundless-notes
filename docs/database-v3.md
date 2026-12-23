# 数据库引擎开发与验收

数据库查询、公式、虚拟表格与选区逻辑位于 `engine/`。修改 TypeScript 后请运行 `npm run build:engine`，并一起提交生成的四个 `public/db-*.js` 文件。团队版再运行 `npm run build:team`。表格按可视区域挂载行列，看板、列表、画廊和时间线按批追加内容。数据格式沿用原工作区。

## 如何验证

先在项目内安装锁定的 Node 依赖，并使用装好团队版开发依赖的 Python 环境。浏览器测试需要本机 Chrome。非 macOS 环境请将 `CHROME_PATH` 设为可执行文件路径。

```sh
npm ci
npm run build:engine
npm run build:team
npm test
node --test tests/team/*.test.mjs
python3 -m pytest -q tests/team
node tests/browser-e2e-v3.mjs
node tests/browser-team-v3.mjs
node bench/run-bench.mjs --scenarios medium,extreme
```

- 单人版浏览器测试使用合成数据，覆盖公式保存、输入法、视图切换、移动视口和十万行末行定位。截图保存在忽略提交的 `bench/screenshots/`。
- 双账号测试启动临时回环服务，使用两个独立浏览器会话验证同一行不同列的编辑、同一文本格的冲突提示、撤销、重做和刷新后的持久化。退出时关闭服务并清除临时工作区。
- 普通单格编辑只记录受影响的记录。涉及新选项、关联或多条记录的修改保留工作区差异检查。新增编辑入口时，仅在回调只写一条记录时启用单记录快照。
- 改动公式、关联源、记录顺序或同步逻辑时，先让缓存命中，再验证修改后、移入回收站和恢复后的结果。检查单元格、筛选结果、下游公式与底部汇总是否一致。

## 性能指标

每种规模连续编辑 30 次。浏览器基准调用团队版的 Sync.change，覆盖单记录快照、差异计算、撤销记录和界面更新。它关闭网络提交计时器，避免把本地渲染时间当成服务端保存时间。

| 字段 | 含义 |
| --- | --- |
| editSyncP95Ms | 本地编辑调用至同步代码返回的第 95 百分位耗时 |
| editP95Ms | 本地编辑开始至下一次动画帧回调的第 95 百分位耗时 |
| serializeMs | 单独测量的工作区 JSON 序列化时间，未测量时为 null |
| scrollFps | 30 次滚动采样的平均帧率，显示上限 60 |
| jankRatioPct | 超过 20 毫秒的滚动帧占比 |

双账号测试单独输出从按下回车到另一浏览器看到新内容的耗时，包含防抖、回环通信、数据库提交和对端更新。公网网络与真实工作区的速度需另行测量。
