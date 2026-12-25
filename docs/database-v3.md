# 数据库引擎开发与验收

数据库查询、公式、虚拟化与选区核心位于 `engine/`。修改 TypeScript 后请运行 `npm run build:engine`（同步生成 `public/db-*.js` 与 `public/*.js`），团队版再运行 `npm run build:team`。数据格式继续保持 `schema: 1` 向后兼容。

## 核心架构特性

- **公式字节码虚拟机与列式 DAG 缓存（`engine/formula-engine.ts`）**：纯算术、比较、条件分支、局部变量（`let`/`lets`）与高频内置函数在零 `eval` 的扁平字节码栈机上执行；`FormulaDependencyGraph` 使用零分配快照校验并预绑定列引用，计算缓存采用列式布局（`colId -> recordId`）并支持中间公式复用。
- **查询倒排索引与前缀缩窄（`engine/query.ts`）**：对 `select`、`status`、`multi`、`check`、`person`、`relation` 等离散列懒构建倒排位置表（支持多条件 `AND` 交集、多选 `OR` 并集与增量失效）；搜索前缀缩窄同时支持带筛选与子项目模式，聚合计算提供零分配数值热路径。
- **全视图窗口化虚拟回收（`engine/virtual.ts`、`web/database.ts`、`web/layouts.ts`）**：
  - **表格（Table）**：双向行列虚拟滚动、Fenwick Tree 动态行高、超过 800 万像素的高度压缩映射、行节点池复用、多列冻结与悬停底部汇总。
  - **列表（List） / 画廊（Gallery） / 看板（Board） / 时间线（Timeline）**：全部切换为基于 `AdaptiveVirtualizer` 的窗口化挂载与离屏回收（画廊按视口宽度自适应分块，看板每列独立虚拟滚动并支持水平泳道子分组，时间线单轨道网格替代逐日按钮），离页与切视图自动销毁 `ResizeObserver` 与滚动监听。
  - **日历（Calendar）**：按当前月视图 42 天窗口单趟 $O(R)$ 分桶，避免 $42 \times R$ 重复过滤。
  - **视图能力**：支持表格/看板二级子分组（`subGroup`）、数字/日期「介于（`between`）」区间筛选、图表多聚合方式（求和/平均/中位数/最小/最大）与排序（降序/升序/按名称）、大表关联选择器候选截断。
- **浏览器离线版分片 IndexedDB 存储（`web/storage.ts`、`web/state.ts`）**：IndexedDB 升级至 v2，新增 `pages` 与 `dbs` 分片对象仓库及逆向增量版本历史；大文档单格/批量编辑采用写时复制与分片增量提交，无需每次全量 `structuredClone` 或 `JSON.stringify`，并自动兼容既有 v1 数据。

## 如何验证

先在项目内安装锁定的 Node 依赖，并使用装好团队版开发依赖的 Python 环境。浏览器测试需要本机 Chrome。非 macOS 环境请将 `CHROME_PATH` 设为可执行文件路径。

```sh
npm ci
npm run build:engine
npm run build:team
npm test
node --test tests/team/*.test.mjs
python3 -m pytest -q tests/team
node tests/browser-e2e-v3.ts
node tests/browser-team-v3.ts
node bench/run-bench.ts --scenarios medium,extreme
```

- 单人版浏览器测试使用合成数据，覆盖公式字节码/编辑器、输入法、8 种视图切换、全视图窗口回收、子分组、图表聚合排序、分片 IndexedDB 与历史回溯、移动视口以及十万行末行定位。截图保存在忽略提交的 `bench/screenshots/`。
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
