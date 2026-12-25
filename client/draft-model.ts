import { query, visibleCols, sourceBlock, display, cell } from '../public/model.js'
import type { Data } from './net'

export const databaseKey = (op: Data): string | undefined => op.database || op.arguments.database_id

// Project the proposed operations only. This does not call change(), setCell() or the sync layer.
export function previewModel(doc: Data, did: string, ops: Data[], tab = 0) {
  const current = doc.dbs[did]
  const creation = ops.find((op) => op.tool === 'create_database')
  const base = creation?.arguments
  const cols: Data[] =
    creation?.columns ||
    (base
      ? [{ id: 'title', type: 'title', name: base.title_column || '名称' }, ...(base.columns || [])]
      : current?.columns || [{ id: 'title', type: 'title', name: '名称' }])
  const columns: Data[] = []
  const append = (col: Data) => {
    if (!columns.some((c) => (c.id === col.id && col.id) || c.name === col.name))
      columns.push({
        ...col,
        id: col.id || 'field-' + columns.length,
        options: (col.options || []).map((x: Data | string) => (typeof x === 'string' ? { name: x } : x)),
      })
  }
  cols.forEach(append)
  const page = creation?.target || current?.page || 'draft'
  const db = {
    ...current,
    id: did,
    title: base?.title || current?.title || '数据库',
    page,
    columns,
    order: [] as string[],
  }
  const copy: Data = { ...doc, pages: { ...doc.pages }, dbs: { ...doc.dbs, [did]: db } }
  const columnId = (key?: string) => (key ? columns.find((c) => c.id === key || c.name === key)?.id : undefined)
  const mainView = { name: '表格', layout: 'table', hidden: [], filters: [], sorts: [] }
  const creationView = creation?.view || (base?.layout ? {
    layout: base.layout,
    chart: base.chart,
    group: columnId(base.group_by),
    date: columnId(base.date_column),
    chartValue: columnId(base.chart_value),
  } : undefined)
  const views: Data[] = [{ ...mainView, ...creationView }]
  const records = new Map<string, Data>()
  for (const op of ops) {
    const a = op.arguments
    if (op.tool === 'add_property') {
      const prop = op.column || a?.column || (a?.name && a?.type ? a : null)
      if (prop) append(prop)
    }
    if (op.tool === 'create_view' || op.tool === 'update_view') {
      const existing =
        current && a.view_id && sourceBlock(doc, current)?.views?.find((v: Data) => v.id === a.view_id)
      const settings = op.view || {
        ...(existing || {}),
        ...a,
        group: a.group_by === '' ? undefined : columnId(a.group_by) || existing?.group,
        date: columnId(a.date_column) || existing?.date,
        chart: a.chart || existing?.chart,
        chartValue: a.chart_value === '' ? undefined : columnId(a.chart_value) || existing?.chartValue,
        filters: a.filters?.map((f: Data) => ({ ...f, col: columnId(f.property) })).filter((f: Data) => f.col) || existing?.filters || [],
        sorts: a.sorts?.map((f: Data) => ({ ...f, col: columnId(f.property) })).filter((f: Data) => f.col) || existing?.sorts || [],
        hidden: a.hidden?.map(columnId).filter(Boolean) || existing?.hidden || [],
      }
      const i = views.findIndex((v) => v.id && v.id === settings.id)
      views[i < 0 ? views.length : i] = { ...mainView, ...settings }
    }
    if (op.tool !== 'create_record' && op.tool !== 'update_record') continue
    const key = op.target || a.page_id || op.record
    if (!key) continue
    const p = copy.pages[key]
    const props = { ...p?.props }
    for (const col of columns) {
      const incoming = a.properties || {}
      if (op.fields && Object.hasOwn(op.fields, col.id)) props[col.id] = op.fields[col.id]
      else if (Object.hasOwn(incoming, col.id)) props[col.id] = incoming[col.id]
      else if (Object.hasOwn(incoming, col.name)) props[col.id] = incoming[col.name]
      else if (!p && col.type === 'status' && col.options?.length) props[col.id] = col.options[0].name
    }
    const parent = Object.hasOwn(a, 'parent_record_id') ? a.parent_record_id || page : p?.parent || page
    copy.pages[key] = {
      ...p,
      id: key,
      db: did,
      parent,
      title: a.title ?? p?.title ?? '',
      props,
      trash: false,
      template: false,
    }
    records.set(key, op)
  }
  const idx = Math.min(Math.max(tab, 0), views.length - 1),
    active = views[idx]
  // Show existing records only in view/structure previews. A record-only plan focuses on its exact changes.
  const withContext = !base && (views.length > 1 || !records.size)
  const order = new Set<string>(withContext ? current?.order : [])
  for (const id of records.keys()) order.add(id)
  db.order = [...order]
  const result: Data[] = query(copy, db, active)
  const visible: Data[] = visibleCols(db, active)
  const group =
    columns.find((c) => c.id === active.group) ||
    (!ops.some((op) => (op.view?.id === active.id && active.id) || op.arguments.group_by === '') &&
      (columns.find((c) => ['status', 'select', 'person'].includes(c.type)) ||
        (active.layout === 'chart' ? columns[0] : undefined)))
  const rows = result.slice(0, 100).map((p) => {
    const raw: Data = Object.create(null)
    const fields: Data = Object.create(null)
    for (const c of columns) {
      raw[c.id] = cell(copy, p, c)
      fields[c.id] = display(copy, p, c)
    }
    return { key: p.id, op: records.get(p.id), raw, fields }
  })
  return {
    columns: visible,
    schema: columns,
    views,
    idx,
    active,
    group: group || undefined,
    rows,
    name: db.title,
    total: result.length,
    changes: records.size,
    withContext,
  }
}
