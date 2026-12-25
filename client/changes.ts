import type { Data } from './net'

// The server does not permit a single action to erase a persisted page. Turn
// undo of an insertion into a move to Trash. Redo restores the same stable ID.
export function softUndo(
  after: Data,
  before: Data,
  reverse: Data,
  stored: (k: 'pages' | 'dbs', id: string) => boolean,
) {
  const stamp = Date.now()
  const made = new Set(
    Object.keys(reverse.pages || {}).filter((id) => reverse.pages[id] === null && stored('pages', id)),
  )
  for (const id of made) {
    const p = after.pages[id]
    if (!p) continue
    before.pages[id] = { ...structuredClone(p), trash: stamp }
    if (!p.db || !before.dbs[p.db]) continue
    const db = before.dbs[p.db],
      next = after.dbs[p.db]
    // Record numbers are monotonic. Keep the reserved number and original position.
    db.seq = Math.max(db.seq, next?.seq || 0)
    const key = p.template ? 'templates' : 'order'
    if (!db[key].includes(id)) {
      const pos = next?.[key]?.indexOf(id) ?? -1
      db[key].splice(pos < 0 ? db[key].length : pos, 0, id)
    }
  }
  for (const id in reverse.dbs) {
    if (reverse.dbs[id] !== null || !stored('dbs', id)) continue
    const db = (before.dbs[id] = structuredClone(after.dbs[id]))
    if (made.has(db.page)) continue
    const blocks = after.pages[db.page]?.blocks || []
    const index = blocks.findIndex((b: Data) => b.db === id && !b.linked)
    db.trash = stamp
    if (index >= 0) db.removed = { block: blocks[index], index, rows: [...db.order, ...db.templates] }
  }
}
// A workspace backup belongs to its source instance. Remap page and database
// identifiers so that importing even the same backup twice creates independent
// personal copies. Block IDs, property IDs and asset hashes are local references.
export function privateCopy(source: Data, fresh: () => string) {
  const pages: Data = {},
    dbs: Data = {}
  const mapping = (table: Data) => new Map(Object.keys(table).map((id) => [id, fresh()]))
  const pids = mapping(source.pages),
    dids = mapping(source.dbs)
  const list = (ids: string[]) => ids.map((i) => pids.get(i)).filter(Boolean)
  const html = (value: string) =>
    value
      .replace(/\s+(?:data-person|data-bl-private|contenteditable)=["'][^"']*["']/gi, '')
      .replace(
        /(href=["']#\/|data-ref=["'])([\w-]+)/g,
        (_: string, k: string, id: string) => k + (pids.get(id) ?? 'unavailable'),
      )
  const colTypes = new Map<string, Map<string, string>>()
  for (const [id, val] of Object.entries<Data>(source.dbs)) {
    colTypes.set(dids.get(id)!, new Map((val.columns || []).map((c: Data) => [c.id, c.type])))
  }
  const remapRules = (rules: Data[], typesByCol: Map<string, string>): Data[] => {
    const out: Data[] = []
    for (const f of rules || []) {
      if (Array.isArray(f.filters)) {
        const nested = remapRules(f.filters, typesByCol)
        if (nested.length) out.push({ ...f, filters: nested })
        continue
      }
      const kind = typesByCol.get(f.col)
      if (kind === 'person') {
        if (['empty', 'notEmpty'].includes(f.op)) out.push(f)
        continue
      }
      if (kind === 'relation' && !['empty', 'notEmpty'].includes(f.op)) {
        if (Array.isArray(f.value)) {
          const next = list(f.value)
          if (next.length) out.push({ ...f, value: next })
        } else if (typeof f.value === 'string' && f.value) {
          const next = pids.get(f.value)
          if (next) out.push({ ...f, value: next })
        }
        continue
      }
      out.push(f)
    }
    return out
  }
  const remap = (block: Data) => {
    delete block.agentId
    if (block.type === 'table') block.cells = block.cells.map((row: string[]) => row.map(html))
    if (block.page) block.page = pids.get(block.page)
    if (block.db) block.db = dids.get(block.db)
    if (block.html) block.html = html(block.html)
    if (block.type === 'database' && block.db && Array.isArray(block.views)) {
      const typesByCol = colTypes.get(block.db) || new Map()
      for (const v of block.views) {
        if (Array.isArray(v.filters)) v.filters = remapRules(v.filters, typesByCol)
        if (Array.isArray(v.colors)) v.colors = remapRules(v.colors, typesByCol)
      }
    }
    return !((['page', 'link'].includes(block.type) && !block.page) || (block.type === 'database' && !block.db))
  }
  for (const [id, val] of Object.entries<Data>(source.dbs)) {
    const d = structuredClone(val)
    d.id = dids.get(id)
    d.page = pids.get(d.page)
    if (!d.page) throw Error('备份缺少数据库所在页面')
    d.order = list(d.order)
    d.templates = list(d.templates)
    if (d.default) d.default = pids.get(d.default)
    for (const col of d.columns) {
      if (col.target) {
        const nextTarget = dids.get(col.target)
        if (nextTarget) col.target = nextTarget
        else {
          delete col.target
          delete col.mirror
        }
      }
    }
    if (d.removed) {
      if (d.removed.block) remap(d.removed.block)
      d.removed.rows = list(d.removed.rows || [])
    }
    dbs[d.id] = d
  }
  for (const [id, val] of Object.entries<Data>(source.pages)) {
    const p = structuredClone(val)
    p.id = pids.get(id)
    p.parent = pids.get(p.parent) || null
    p.blocks = p.blocks.filter(remap)
    if (p.db) {
      p.db = dids.get(p.db)
      if (!dbs[p.db]) throw Error('备份缺少记录所属的数据库')
      for (const col of dbs[p.db].columns) {
        if (col.type === 'relation' && p.props[col.id]) p.props[col.id] = list(p.props[col.id])
        // People in another installation cannot be granted access by an imported file.
        if (col.type === 'person') delete p.props[col.id]
      }
    }
    pages[p.id] = p
  }
  return {
    pages,
    dbs,
    home: pids.get(source.home) || Object.keys(pages).find((id) => !pages[id].trash && !pages[id].parent),
  }
}
type Token = { style: 'same' | 'ins' | 'del'; text: string }
// Local preview, never a model call. Cap quadratic work on long rewrites.
export function textDifference(before: string, after: string): Token[] {
  const a = Array.from(before),
    b = Array.from(after),
    runs: Token[] = []
  function put(style: Token['style'], text: string) {
    if (!text) return
    const last = runs.at(-1)
    if (last?.style === style) last.text += text
    else runs.push({ style, text })
  }
  let left = 0,
    endA = a.length,
    endB = b.length
  while (left < endA && a[left] === b[left]) left++
  while (endA > left && endB > left && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  put('same', a.slice(0, left).join(''))
  const m = endA - left,
    n = endB - left
  if (m * n > 350000 || !m || !n) {
    put('del', a.slice(left, endA).join(''))
    put('ins', b.slice(left, endB).join(''))
  } else {
    const width = n + 1
    const cost = new Uint32Array((m + 1) * width)
    for (let i = m - 1; i >= 0; i--)
      for (let j = n - 1; j >= 0; j--) {
        const k = i * width + j
        cost[k] = a[left + i] === b[left + j] ? 1 + cost[k + width + 1] : Math.max(cost[k + width], cost[k + 1])
      }
    let i = 0,
      j = 0
    while (i < m || j < n) {
      const k = i * width + j
      if (i < m && j < n && a[left + i] === b[left + j]) {
        put('same', a[left + i++])
        j++
      } else if (i < m && (j === n || cost[k + width] >= cost[k + 1])) put('del', a[left + i++])
      else put('ins', b[left + j++])
    }
  }
  put('same', a.slice(endA).join(''))
  return runs
}


export function describePageScope(
  info: {
    areas?: Record<string, string>
    published?: Record<string, number>
    spaces?: { id: string; name: string; kind: string }[]
  } | null | undefined,
  pageId: string,
  now = Date.now(),
  pages?: Record<string, { parent?: string | null }>,
) {
  const published = (info?.published?.[pageId] || 0) > now
  let area = info?.areas?.[pageId]
  if (!area && pages) {
    const seen = new Set<string>()
    let cur: string | null | undefined = pageId
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      if (info?.areas?.[cur]) {
        area = info.areas[cur]
        break
      }
      cur = pages[cur]?.parent
    }
  }
  const space =
    area && area !== 'mine' && area !== 'shared'
      ? info?.spaces?.find((s) => s.id === area && s.kind === 'space')
      : undefined
  if (published) {
    return {
      pillIcon: 'globe',
      shareIcon: 'globe',
      text: '已公开',
      tip: space ? '已发布到网络（所属团队空间：' + space.name + '）· 点击管理分享' : '已发布到网络 · 点击管理分享',
      published: true,
    }
  }
  if (space) {
    return {
      pillIcon: 'home',
      shareIcon: 'people',
      text: space.name,
      tip: '所属团队空间：' + space.name + ' · 点击查看权限',
      published: false,
    }
  }
  if (area === 'shared') {
    return {
      pillIcon: 'people',
      shareIcon: 'people',
      text: '共享',
      tip: '已与他人共享 · 点击管理分享',
      published: false,
    }
  }
  return {
    pillIcon: 'lock',
    shareIcon: 'lock',
    text: '私人',
    tip: '仅自己可见 · 点击共享',
    published: false,
  }
}
