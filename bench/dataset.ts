// Deterministic synthetic dataset generator for Boundless Notes benchmarks & tests.
// Generates workspaces with Chinese long text, emoji, dates, multi-select tags,
// status, relations, rollups, formulas, nulls, groups, inline SVG mock images, and deep sub-items.

export const SCENARIOS = {
  small: { name: '小型数据库', rows: 100, cols: 10 },
  daily: { name: '日常数据库', rows: 1000, cols: 20 },
  medium: { name: '中型数据库', rows: 10000, cols: 30 },
  large: { name: '大型数据库', rows: 50000, cols: 50 },
  extreme: { name: '极限压力测试', rows: 100000, cols: 100 },
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STATUSES = [
  { name: '未开始', color: 'gray' },
  { name: '规划中', color: 'purple' },
  { name: '进行中', color: 'blue' },
  { name: '评审中', color: 'orange' },
  { name: '已完成', color: 'green' },
  { name: '已归档', color: 'brown' },
]

const PRIORITIES = [
  { name: 'P0 紧急', color: 'red' },
  { name: 'P1 高', color: 'orange' },
  { name: 'P2 中', color: 'yellow' },
  { name: 'P3 低', color: 'gray' },
]

const TAGS = [
  { name: '核心引擎', color: 'blue' },
  { name: '前端性能', color: 'green' },
  { name: '数据库', color: 'purple' },
  { name: '移动端', color: 'pink' },
  { name: '公式系统', color: 'orange' },
  { name: '协作同步', color: 'yellow' },
  { name: 'UI动效', color: 'red' },
  { name: '无障碍', color: 'brown' },
]

const EMOJIS = ['🚀', '⚡', '📊', '🧩', '🔥', '🌿', '🎯', '🛠️', '📱', '✨', '🧠', '📌']
const PHRASES = [
  '双向虚拟滚动容器与动态行高测量缓存优化方案',
  '支持十万级记录的高性能索引查询层设计与增量更新机制',
  '类 Notion Formula 2.0 依赖图拓扑重算及循环引用检测',
  '桌面端键盘选区、二维剪贴板粘贴与填充柄序列推断实现',
  'iPhone Safari 与 Android Chrome 触摸手势与安全区域适配',
  '多人实时同步场景下外部更新不打断单元格输入焦点保持策略',
  '画廊图片懒加载、看板跨列拖拽与时间线缩放交互体验打磨',
  '兼容单人离线 HTML 构建与团队权限受保护字段的渐进升级',
]

const MOCK_SVG_DATA =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96"><rect width="160" height="96" rx="8" fill="#2c3e50"/><circle cx="48" cy="48" r="22" fill="#4f8cff"/><rect x="82" y="30" width="56" height="12" rx="4" fill="#ecf0f1"/><rect x="82" y="50" width="38" height="10" rx="4" fill="#95a5a6"/></svg>',
  ).toString('base64')

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

function makeDate(rand, idx) {
  const year = 2025 + (idx % 2)
  const month = 1 + Math.floor(rand() * 12)
  const day = 1 + Math.floor(rand() * 28)
  const start = `${year}-${pad2(month)}-${pad2(day)}`
  if (idx % 5 === 0) {
    const endDay = Math.min(28, day + 1 + Math.floor(rand() * 6))
    const endMonth = endDay < day ? (month % 12) + 1 : month
    return { start, end: `${year}-${pad2(endMonth)}-${pad2(endDay)}` }
  }
  return start
}

/**
 * Build a complete Boundless workspace document matching schema: 1.
 */
export function generateWorkspace({ rows = 1000, cols = 20, seed = 20261223 } = {}) {
  const t0 = performance.now()
  const rand = mulberry32(seed)
  const now = 1797950000000

  const homeId = 'bench_home'
  const relPageId = 'bench_rel_page'
  const relDbId = 'bench_rel_db'
  const mainDbId = 'bench_main_db'
  const mainBlockId = 'bench_main_block'
  const mainViewId = 'bench_main_view'

  const pages: Record<string, any> = {}
  const dbs: Record<string, any> = {}

  // Target database for relations & rollups (24 records)
  const relOrder = []
  const relColumns = [
    { id: 'title', type: 'title', name: '项目名称', width: 220, options: [] },
    { id: 'rel_score', type: 'number', name: '权重', width: 100, options: [] },
    { id: 'rel_status', type: 'status', name: '阶段', width: 120, options: STATUSES.slice(0, 3) },
  ]
  const relCount = 24
  for (let i = 0; i < relCount; i++) {
    const id = `rel_r_${i}`
    relOrder.push(id)
    pages[id] = {
      id,
      parent: relPageId,
      db: relDbId,
      num: i + 1,
      title: `${EMOJIS[i % EMOJIS.length]} 关联模块 #${i + 1}`,
      created: now - (relCount - i) * 3600000,
      updated: now - i * 60000,
      icon: EMOJIS[i % EMOJIS.length],
      blocks: [{ id: `blk_rel_${i}`, type: 'text', html: '' }],
      props: {
        rel_score: (i + 1) * 10,
        rel_status: STATUSES[i % 3].name,
      },
    }
  }
  dbs[relDbId] = {
    id: relDbId,
    page: relPageId,
    title: '关联项目库',
    columns: relColumns,
    order: relOrder,
    seq: relCount,
    templates: [],
  }
  pages[relPageId] = {
    id: relPageId,
    parent: null,
    database: true,
    full: true,
    title: '关联项目库',
    created: now,
    updated: now,
    icon: '🗂️',
    blocks: [
      {
        id: 'bench_rel_block',
        type: 'database',
        html: '',
        db: relDbId,
        views: [{ id: 'bench_rel_view', name: '表格', layout: 'table', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} }],
      },
    ],
    props: {},
  }

  // Main database columns (at least 10 core typed columns + dynamically scaled extra columns)
  const columns: any[] = [
    { id: 'title', type: 'title', name: '任务名称', width: 280, options: [] },
    { id: 'c_status', type: 'status', name: '状态', width: 130, options: STATUSES },
    { id: 'c_priority', type: 'select', name: '优先级', width: 120, options: PRIORITIES },
    { id: 'c_tags', type: 'multi', name: '标签', width: 190, options: TAGS },
    { id: 'c_qty', type: 'number', name: '工时', width: 110, options: [], format: 'comma' },
    { id: 'c_price', type: 'number', name: '单价', width: 120, options: [], format: 'CNY' },
    { id: 'c_total', type: 'formula', name: '预算总额', width: 140, options: [], formula: 'prop("工时") * prop("单价")' },
    { id: 'c_due', type: 'date', name: '截止日期', width: 185, options: [], dateFormat: 'short' },
    { id: 'c_done', type: 'check', name: '完成', width: 92, options: [] },
    { id: 'c_rel', type: 'relation', name: '所属项目', width: 185, options: [], target: relDbId },
  ]

  if (cols >= 12) {
    columns.push({ id: 'c_rollup', type: 'rollup', name: '项目权重汇总', width: 140, options: [], rel: 'c_rel', prop: 'rel_score', aggregation: 'sum' })
    columns.push({ id: 'c_note', type: 'text', name: '详细说明', width: 260, options: [] })
  }
  if (cols >= 14) {
    columns.push({ id: 'c_score_f', type: 'formula', name: '综合评分', width: 140, options: [], formula: 'round(prop("预算总额") / 100 + prop("项目权重汇总"), 2)' })
    columns.push({ id: 'c_file', type: 'file', name: '附件预览', width: 145, options: [] })
  }
  if (cols >= 16) {
    columns.push({ id: 'c_url', type: 'url', name: '参考链接', width: 200, options: [] })
    columns.push({ id: 'c_id', type: 'id', name: '编号', width: 110, options: [], prefix: 'BN' })
  }

  let extraIdx = 1
  while (columns.length < cols) {
    const mod = extraIdx % 5
    const cid = `c_x_${extraIdx}`
    if (mod === 0) columns.push({ id: cid, type: 'number', name: `指标${extraIdx}`, width: 115, options: [] })
    else if (mod === 1) columns.push({ id: cid, type: 'text', name: `备注${extraIdx}`, width: 170, options: [] })
    else if (mod === 2) columns.push({ id: cid, type: 'select', name: `分类${extraIdx}`, width: 125, options: PRIORITIES })
    else if (mod === 3) columns.push({ id: cid, type: 'check', name: `核验${extraIdx}`, width: 95, options: [] })
    else columns.push({ id: cid, type: 'date', name: `里程碑${extraIdx}`, width: 150, options: [], dateFormat: 'short' })
    extraIdx++
  }

  const order = new Array(rows)
  const extraCols = columns.slice(16)
  const hasRollup = cols >= 12
  const hasFile = cols >= 14
  const hasUrl = cols >= 16

  for (let i = 0; i < rows; i++) {
    const id = `r_${i}`
    order[i] = id
    // Deep sub-items: create 4-level hierarchy for first 5% of rows (capped at 400 roots)
    let parent = homeId
    if (i > 0 && i % 20 === 1 && i < 4000) parent = `r_${i - 1}`
    else if (i > 1 && i % 20 === 2 && i < 4000) parent = `r_${i - 1}`
    else if (i > 2 && i % 20 === 3 && i < 4000) parent = `r_${i - 1}`

    const emoji = EMOJIS[i % EMOJIS.length]
    const phrase = PHRASES[i % PHRASES.length]
    const isNullish = i % 17 === 0
    const props: Record<string, any> = {}

    if (!isNullish) {
      props.c_status = STATUSES[Math.floor(rand() * STATUSES.length)].name
      props.c_priority = PRIORITIES[Math.floor(rand() * PRIORITIES.length)].name
      const tagA = TAGS[Math.floor(rand() * TAGS.length)].name
      const tagB = TAGS[(Math.floor(rand() * TAGS.length) + 1) % TAGS.length].name
      props.c_tags = tagA === tagB ? [tagA] : [tagA, tagB]
      props.c_qty = 1 + Math.floor(rand() * 40)
      props.c_price = 50 + Math.floor(rand() * 20) * 25
      props.c_due = makeDate(rand, i)
      props.c_done = rand() > 0.65
      props.c_rel = [relOrder[i % relCount]]
    } else {
      props.c_status = ''
      props.c_done = false
    }

    if (hasRollup) {
      props.c_note =
        i % 9 === 0
          ? `${phrase} —— 第 ${i + 1} 条超长中文说明文本，用于测试自动换行、动态行高缓存以及滚动锚点稳定性 ${emoji}${emoji}。`
          : i % 5 === 0
            ? ''
            : `${phrase} #${i + 1}`
    }
    if (hasFile && i % 10 === 0) {
      props.c_file = [{ name: `preview-${i}.svg`, type: 'image/svg+xml', url: MOCK_SVG_DATA }]
    }
    if (hasUrl && i % 4 === 0) {
      props.c_url = `https://example.com/tasks/${i + 1}?view=grid`
    }

    for (let k = 0; k < extraCols.length; k++) {
      const ec = extraCols[k]
      if ((i + k) % 7 === 0) continue // sparse nulls
      if (ec.type === 'number') props[ec.id] = ((i * 7 + k * 13) % 1000) + 1
      else if (ec.type === 'text') props[ec.id] = `字段${k + 1}-记录${i + 1}`
      else if (ec.type === 'select') props[ec.id] = PRIORITIES[(i + k) % PRIORITIES.length].name
      else if (ec.type === 'check') props[ec.id] = (i + k) % 3 === 0
      else if (ec.type === 'date') props[ec.id] = `2026-${pad2(((i + k) % 12) + 1)}-${pad2(((i + k) % 28) + 1)}`
    }

    pages[id] = {
      id,
      parent,
      db: mainDbId,
      num: i + 1,
      title: `${emoji} 任务 ${i + 1}：${phrase.slice(0, 18)}`,
      created: now - (rows - i) * 1000,
      updated: now - (rows - i) * 500,
      icon: i % 3 === 0 ? emoji : '',
      blocks: i < 200 ? [{ id: `b_${i}`, type: 'text', html: `正文摘要 ${i + 1} · ${phrase}` }] : [],
      props,
    }
  }

  dbs[mainDbId] = {
    id: mainDbId,
    page: homeId,
    title: `压测数据库 (${rows}×${cols})`,
    columns,
    order,
    seq: rows,
    templates: [],
    subitems: true,
  }

  const views = [
    { id: mainViewId, name: '表格', layout: 'table', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: { c_qty: 'sum', c_total: 'avg' } },
    { id: 'v_board', name: '看板', layout: 'board', group: 'c_status', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_list', name: '列表', layout: 'list', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_gallery', name: '画廊', layout: 'gallery', preview: hasFile ? 'c_file' : 'content', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_calendar', name: '日历', layout: 'calendar', date: 'c_due', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_timeline', name: '时间线', layout: 'timeline', date: 'c_due', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_chart', name: '图表', layout: 'chart', group: 'c_status', chart: 'bar', chartValue: 'c_qty', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { id: 'v_form', name: '表单', layout: 'form', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
  ]

  pages[homeId] = {
    id: homeId,
    parent: null,
    database: true,
    full: true,
    title: `压测数据库 (${rows}×${cols})`,
    created: now,
    updated: now,
    icon: '📊',
    blocks: [
      {
        id: mainBlockId,
        type: 'database',
        html: '',
        db: mainDbId,
        views,
      },
    ],
    props: {},
  }

  const buildMs = +(performance.now() - t0).toFixed(2)
  return {
    doc: {
      schema: 1,
      name: 'Boundless Bench',
      home: homeId,
      pages,
      dbs,
      favorites: [],
    },
    meta: { rows, cols, buildMs, homeId, mainDbId, mainBlockId, mainViewId },
  }
}
