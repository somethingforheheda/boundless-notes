import * as Y from 'yjs'
import { softUndo } from './changes'
import { S, editing } from '../public/state.js'
import { NotebookStore, workspaceDelta, mergeChanges } from '../public/storage.js'
import { validateDoc, clone, same, uid, types, invalidateDB } from '../public/model.js'
import { applyUploads } from '../public/uploads.js'
import { plain, offsetOf, caret, fillRich } from '../public/rich.js'
import { $, toast, fail, dismiss, modal, modalHead, closeModal, div, btn, download } from '../public/ui.js'
import { renderSidebar, renderBar } from '../public/navigation.js'
import {
  send,
  config,
  base,
  type State,
  type Data,
  type Snapshot,
  type Version,
  type Page,
  type Block,
} from './net'

const kinds = ['pages', 'dbs'] as const
type Pack = { a: Data; b: Data; group: string; time: number }
type Caret = { id: string; block: string; index: number; before: string }
function capture(): Caret | undefined {
  const el = document.activeElement as HTMLElement
  const id = el?.closest<HTMLElement>('[data-doc]')?.dataset.doc
  if (!id || !el.matches('.rich,.page-title')) return
  return {
    id,
    block: el.closest<HTMLElement>('[data-bid]')?.dataset.bid || '',
    index: offsetOf(el),
    before: el.textContent || '',
  }
}
function minimalDiff(a: string, b: string) {
  let l = 0,
    r = 0
  while (l < a.length && a[l] === b[l]) l++
  while (r < a.length - l && r < b.length - l && a[a.length - r - 1] === b[b.length - r - 1]) r++
  if (l && /[\ud800-\udbff]/.test(a[l - 1])) l--
  if (r && /[\udc00-\udfff]/.test(a[a.length - r])) r--
  return { l, r }
}
function restore(c?: Caret) {
  if (!c) return
  const el = $(
    '[data-doc="' + c.id + '"] ' + (c.block ? '[data-bid="' + c.block + '"] .rich' : '.page-title'),
  )
  if (!el) return
  const after = el.textContent || ''
  if (c.before === after && document.activeElement === el && offsetOf(el) === c.index) return
  const doc = new Y.Doc(),
    t = doc.getText('body')
  t.insert(0, c.before)
  const rel = Y.createRelativePositionFromTypeIndex(t, c.index, -1)
  const { l, r } = minimalDiff(c.before, after)
  t.delete(l, c.before.length - l - r)
  t.insert(l, after.slice(l, after.length - r))
  const next = Y.createAbsolutePositionFromRelativePosition(rel, doc)?.index ?? c.index
  doc.destroy()
  caret(el, next)
}
function readableDraft(doc: Data) {
  if (!doc?.blocks) return JSON.stringify(doc, null, 2)
  return [
    doc.title,
    ...doc.blocks.map((b: Block) =>
      b.html ? plain(b.html) : b.caption || b.media?.name || '[' + b.type + ']',
    ),
    Object.keys(doc.props || {}).length ? JSON.stringify(doc.props, null, 2) : '',
  ].join('\n')
}
function patch(obj: Data, delta: Data) {
  for (const [k, v] of Object.entries(delta)) {
    if (k === 'pages' || k === 'dbs') {
      for (const [id, d] of Object.entries(v)) {
        if (d === null) delete obj[k][id]
        else obj[k][id] = clone(d)
      }
    } else if (k === 'page_order') {
      obj.pages = Object.fromEntries(
        [...new Set([...v, ...Object.keys(obj.pages)])]
          .filter((id) => obj.pages[id])
          .map((id) => [id, obj.pages[id]]),
      )
    } else obj[k] = clone(v)
  }
}
function inverse(old: Data, next: Data) {
  const delta = workspaceDelta(old, next)
  return clone(delta)
}
function copyRecord(old: Data, next: Data) {
  for (const k in old) if (!(k in next)) delete old[k]
  Object.assign(old, next)
}
// Undo uses only the local edit, and refuses to overwrite a changed region.
function rebaseText(from: string, to: string, current: string) {
  const { l, r } = minimalDiff(from, to)
  const removed = from.slice(l, from.length - r),
    added = to.slice(l, to.length - r)
  const right = from.slice(from.length - r, from.length - r + 10),
    left = from.slice(Math.max(0, l - 10), l)
  const match = left + removed + right,
    offset = current.indexOf(match)
  if (!match || offset < 0 || current.lastIndexOf(match) !== offset) return
  return current.slice(0, offset) + left + added + right + current.slice(offset + match.length)
}
function reconcile(from: Data, to: Data, cur: Data, throwOnConflict = true): Data {
  const result = mergeChanges(from, to, cur)
  if (result.conflicts.length) {
    for (const path of result.conflicts) {
      const keys = path.split('.')
      const field = keys.pop()
      const at = (o: Data) =>
        keys.reduce(
          (v: any, k: string) =>
            k === 'items' && Array.isArray(v) ? Object.fromEntries(v.map((b) => [b.id, b])) : v?.[k],
          o,
        )
      if (field === 'html' || field === 'title') {
        const values = [from, to, cur].map(at).map((x) => x?.[field])
        if (values.every((s) => typeof s === 'string')) {
          const replacement = rebaseText(values[0], values[1], values[2])
          if (replacement !== undefined) {
            at(result.doc)[field] = replacement
            continue
          }
        }
      }
      if (throwOnConflict) throw Error('其他人也改动了这里，已保留共享内容。')
    }
  }
  return result.doc
}

export class Sync {
  info!: State
  access = 0
  versions: Version = { pages: {}, dbs: {} }
  socket?: WebSocket
  ended = false
  online: Data[] = []
  private undoStack: Pack[] = []
  private redoStack: Pack[] = []
  nextMeeting?: string
  private dirty = false
  private pending?: { body: Data; serial: number }
  private paused = false
  private busy?: Promise<void>
  private extra = false
  private compose = false
  private focusTimer = 0
  private timer = 0
  private reason = ''
  private pendingAiWrite = false
  private affected = new Set<string>()
  private fullCheck = false
  private status(value: string) {
    S.status = value
    document.dispatchEvent(new CustomEvent('ink:status'))
  }
  get admin() {
    return ['owner', 'admin'].includes(this.info.user.kind)
  }
  get public() {
    return this.info.public
  }
  canNew(parent?: Page) {
    const ok = parent ? !this.public && this.canEdit(parent) : this.info.canCreate
    if (!ok) toast('当前权限无法在这里创建页面')
    return ok
  }
  role(p?: Page) {
    return p ? (this.info.roles[p.id] ?? (this.public ? 0 : 5)) : 0
  }
  canEdit(p: Page) {
    return this.role(p) >= (p.db || this.info.records[p.id] ? 3 : 4) && !p.locked
  }
  async initialize() {
    types.person = ['人员', 'Person', 'smile']
    S.store = new NotebookStore()
    S.store.private = true
    S.store.tab = uid()
    S.store.config = config
    const snapshot = await send<Snapshot>('sync')
    this.updateInfo(snapshot)
    S.doc = validateDoc(snapshot.doc)
    S.base = clone(S.doc)
    this.status('saved')
    document.body.classList.add('bl-team')
    if (this.public) document.body.classList.add('bl-anon')
    if (!this.info.canCreate) document.body.classList.add('bl-limited')
    window.boundlessName = (id) => this.info.people.find((p) => p.id === id)?.name || '成员'
    window.addEventListener('bl:end', () => {
      this.ended = true
      this.socket?.close()
    })
    window.addEventListener('beforeunload', (e) => {
      if (this.dirty || this.pending || S.uploads) {
        e.preventDefault()
        e.returnValue = ''
      }
    })
    window.addEventListener('pagehide', () => {
      if (this.dirty) void this.flush()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.flush()
      else void this.refresh()
    })
    window.addEventListener('online', () => void this.refresh())
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) location.reload()
    })
    document.addEventListener('compositionstart', () => (this.compose = true))
    document.addEventListener('compositionend', () => {
      this.compose = false
      setTimeout(() => this.refresh(), 50)
    })
    for (const ev of ['selectionchange', 'focusin', 'focusout', 'input'])
      document.addEventListener(ev, () => this.signal())
    for (const ev of ['focus', 'blur']) window.addEventListener(ev, () => this.signal())
  }
  updateInfo(data: Snapshot) {
    S.rev = data.rev
    if (data.full) {
      this.access = data.access
      this.versions = data.versions
      this.info = { ...data }
      for (const k of ['doc', 'versions']) delete (this.info as Data)[k]
      config.upload = data.upload
    } else {
      for (const k of kinds) Object.assign(this.versions[k], data.versions[k])
      for (const k of [
        'roles',
        'areas',
        'owners',
        'dbRoles',
        'rules',
        'schemaLocked',
        'readOnly',
        'records',
        'aiBlocked',
      ] as const)
        Object.assign(this.info[k], data[k] || {})
    }
  }
  change(
    label: string,
    fn: () => void,
    refresh: any,
    p?: Page,
    group = '',
    scope: 'page' | 'workspace' = 'workspace',
  ) {
    if (!S.doc || this.ended || this.paused) return
    if (
      p &&
      this.info.roles[p.id] !== undefined &&
      this.role(p) < (p.db || this.info.records[p.id] ? 3 : 4) &&
      !(this.role(p) === 3 && p.blocks.some((b) => b.type === 'database'))
    ) {
      toast('当前页面没有编辑权限')
      return
    }
    // Only page-scoped typing and plain cell edits have a one-record write set.
    // A grouped database rename also changes the database and possibly its source page.
    const cellOnly =
      !!p &&
      refresh?.type === 'db' &&
      refresh.kind === 'cell' &&
      refresh.delta === true &&
      refresh.rows?.length === 1 &&
      refresh.rows[0] === p &&
      p.db === refresh.db &&
      S.doc.dbs[p.db]?.columns.some((c: Data) => c.id === refresh.colId && c.type !== 'relation')
    const single = !!((scope === 'page' || cellOnly) && p && !p.database && p === S.doc.pages[p.id])
    const snap = () => (single ? { pages: { [p!.id]: clone(p!) }, dbs: {} } : clone(S.doc))
    const before = snap()
    try {
      fn()
    } catch (err) {
      if (single) copyRecord(p!, before.pages[p!.id])
      else S.doc = before
      S.render()
      fail(err)
      return
    }
    if (p && S.doc.pages[p.id] === p) p.updated = Date.now()
    const after = single ? snap() : S.doc
    const a = inverse(after, before),
      b = inverse(before, after)
    if (Object.keys(b).length) {
      const at = Date.now(),
        last = this.undoStack.at(-1)
      if (kinds.some((k) => Object.values(b[k] || {}).some((v) => v === null))) {
        // Permanent purges are intentionally irreversible, including via a stale undo stack.
        this.undoStack = []
      } else if (
        group &&
        last?.group === group &&
        at - last.time < 900 &&
        same(Object.keys(last.b.pages || {}), Object.keys(b.pages || {}))
      ) {
        last.b = b
        last.time = at
      } else this.undoStack.push({ a, b, group, time: at })
      if (this.undoStack.length > 70) this.undoStack.shift()
      this.redoStack = []
      if (single) this.affected.add(p!.id)
      else this.fullCheck = true
      this.schedule(label)
    }
    if (refresh) S.render(refresh)
  }
  uploaded(id: string, result: Data) {
    for (const stack of [this.undoStack, this.redoStack])
      for (const entry of stack)
        for (const data of [entry.a, entry.b]) {
          if (data.pages)
            applyUploads(
              { pages: Object.fromEntries(Object.entries(data.pages).filter((x) => x[1])) },
              new Map([[id, result]]),
            )
        }
    this.fullCheck = true
    this.schedule('上传附件')
  }
  canUndo(redo: boolean) {
    return !!(redo ? this.redoStack : this.undoStack).length
  }
  undo(redo = false) {
    if (this.paused) return
    dismiss()
    const stack = redo ? this.redoStack : this.undoStack
    const e = stack.at(-1)
    if (!e) return
    const expected = clone(S.doc),
      desired = clone(S.doc)
    patch(expected, redo ? e.a : e.b)
    patch(desired, redo ? e.b : e.a)
    try {
      if (!redo)
        for (const kind of kinds)
          for (const id in e.a[kind]) {
            if (e.a[kind][id] === null && !same(expected[kind][id], S.doc[kind][id])) {
              throw Error('新增内容已被更新，无法直接撤销')
            }
          }
      if (!redo)
        softUndo(
          expected,
          desired,
          e.a,
          (kind, key) => !!(this.versions[kind][key] || this.pending?.body.delta[kind]?.[key]),
        )
      const result = reconcile(expected, desired, S.doc)
      if (!redo) e.a = inverse(expected, desired)
      for (const k of kinds)
        for (const id in result[k]) if (this.info.roles[id] === 0) throw Error('访问权限已变化')
      S.doc = validateDoc(result)
      stack.pop()
      ;(redo ? this.undoStack : this.redoStack).push(e)
      e.group = ''
      this.fullCheck = true
      this.schedule(redo ? '重做' : '撤销')
      S.render()
    } catch (err) {
      fail(err)
    }
  }
  private schedule(label: string) {
    S.editSerial++
    this.reason = label || '编辑笔记'
    // A keystroke during the debounce interval can replace the display label.
    if (
      [
        'AI · 替换选区',
        'AI · 插入内容',
        'AI 自动填充',
        '插入 AI 回复',
        '更新 AI 区块',
        '完成会议速记',
      ].includes(label)
    )
      this.pendingAiWrite = true
    this.status('saving')
    const was = this.dirty
    this.dirty = true
    if (!was || !this.timer) this.timer = window.setTimeout(() => this.flush(), 155)
  }
  private async request(pull: boolean) {
    const retry = this.pending
    const dirty = this.dirty || !!retry
    if (this.compose || this.ended || this.paused || (!dirty && !pull)) return
    this.timer = 0
    const delta: Data = {}
    if (dirty && !retry) {
      if (this.fullCheck) Object.assign(delta, workspaceDelta(S.base, S.doc))
      else {
        const changes: Data = {}
        for (const id of this.affected) if (S.doc.pages[id]) changes[id] = S.doc.pages[id]
        delta.pages = changes
      }
    }
    const sent = retry?.body.delta || clone(delta)
    const versions: Version = { pages: {}, dbs: {} }
    for (const k of kinds)
      for (const id in sent[k] || {}) if (this.versions[k][id]) versions[k][id] = this.versions[k][id]
    const data: Data = retry?.body || { since: S.rev, access: this.access }
    if (dirty && !retry) {
      if (this.nextMeeting) {
        data.meeting = this.nextMeeting
        this.nextMeeting = undefined
      }
      Object.assign(data, { versions, delta: sent, request: uid(), label: this.reason.slice(0, 320) })
      if (this.pendingAiWrite) {
        data.aiWrite = true
        this.pendingAiWrite = false
      }
      this.pending = { body: data, serial: S.editSerial }
    }
    this.dirty = !!retry && retry.serial !== S.editSerial
    this.affected.clear()
    this.fullCheck = this.dirty
    try {
      const snap = await send<Snapshot>(dirty ? 'commit' : 'sync', data)
      if (this.ended) return
      this.pending = undefined
      if (this.compose) {
        while (this.compose && !this.ended) await new Promise((r) => setTimeout(r, 45))
      }
      this.apply(snap, sent)
      if (S.disconnected) document.dispatchEvent(new CustomEvent('ink:reconnected'))
      S.disconnected = false
      if (!this.dirty) this.status('saved')
      else if (!this.paused) this.extra = true
    } catch (e: any) {
      if (this.ended) return
      if (e.status === 403 || e.status === 422 || e.status === 409 || e.status === 400 || e.status === 413) {
        this.pending = undefined
        this.paused = true
        this.dirty = true
        this.fullCheck = true
        this.status('conflict')
        const was = clone(S.doc)
        let head: Snapshot
        try {
          head = await send<Snapshot>('sync')
        } catch {
          this.paused = false
          this.status('offline')
          if (!this.ended) this.timer = window.setTimeout(() => this.refresh(), 3000)
          return
        }
        const forced = e.status === 403
        const reload = () => {
          this.dirty = false
          this.paused = false
          S.doc = clone(head.doc)
          S.base = clone(head.doc)
          this.apply(head, {}, true)
          this.undoStack = []
          this.redoStack = []
          this.status('saved')
          void this.refresh()
        }
        if (forced || head.access !== this.access) {
          // Remove revoked content immediately. Independently typed personal text on
          // another page can safely resume when its original revision is unchanged.
          const carry: Data = {}
          if (head.access !== this.access && !this.public) {
            for (const id in was.pages) {
              if (
                !head.owners[id] ||
                head.versions.pages[id] !== this.versions.pages[id] ||
                !S.base.pages[id]
              )
                continue
              const p = was.pages[id],
                origin = S.base.pages[id]
              if (p.db || p.database || same(p, origin) || !same(head.doc.pages[id], origin)) continue
              const strip = (v: Page) => ({
                ...v,
                title: '',
                updated: 0,
                blocks: v.blocks.map((b) => ({ ...b, html: '' })),
              })
              if (same(strip(p), strip(origin))) carry[id] = p
            }
          }
          reload()
          if (Object.keys(carry).length) {
            Object.assign(S.doc.pages, carry)
            this.fullCheck = true
            this.schedule('恢复独立编辑')
            S.render()
          }
          toast(e.message)
          return
        }
        const changes = workspaceDelta(S.base, was)
        const ids = Object.keys(changes.pages || {})
        const id = ids.length === 1 && !changes.dbs ? ids[0] : ''
        const local = was.pages[id],
          remote = head.doc.pages[id]
        if (
          e.status === 409 &&
          id &&
          local &&
          remote &&
          S.base.pages[id] &&
          head.roles[id] >= (remote.db ? 3 : 4)
        ) {
          const merged = reconcile({ page: S.base.pages[id] }, { page: local }, { page: remote }, false).page
          this.dirty = false
          this.paused = false
          S.doc = clone(head.doc)
          S.base = clone(head.doc)
          this.apply(head, {}, true)
          this.resolveConflict('pages', id, merged, remote)
          return
        }
        modal(
          [
            modalHead('需要核对修改'),
            div('modal-body', e.message, '。可以导出本次修改，再载入共享版本。'),
            div(
              'modal-foot',
              btn(
                'download',
                '导出修改',
                () => download(new Blob([JSON.stringify(changes)]), 'boundless-draft.json'),
                'btn border',
              ),
              btn(
                'refresh',
                '重新载入',
                () => {
                  closeModal()
                  reload()
                },
                'btn primary',
              ),
            ),
          ],
          {
            strict: true,
            cls: 'strict',
            close: () => {
              if (this.paused) reload()
            },
          },
        )
        return
      }
      this.fullCheck = true
      this.dirty = dirty || this.dirty
      S.disconnected = true
      this.status('offline')
      this.extra = false
      clearTimeout(this.timer)
      this.timer = window.setTimeout(() => this.refresh(), 3000)
    }
  }
  apply(data: Snapshot, sent: Data = {}, reset = false) {
    const saved = capture(),
      doc = S.doc,
      old = S.base
    const affected = new Set<string>()
    const touchedDbs = new Set<string>()
    const fresh = data.full
    const revoked = new Set<string>(),
      restricted = new Set<string>()
    if (fresh) {
      for (const [id, role] of Object.entries(this.info.roles))
        if (!data.roles[id] || role > data.roles[id]) revoked.add(id)
      for (const [id, role] of Object.entries(this.info.dbRoles)) {
        const incoming = data.doc.dbs[id]
        if (
          !incoming ||
          role > data.dbRoles[id] ||
          data.readOnly[id]?.some((c) => !this.info.readOnly[id]?.includes(c)) ||
          old.dbs[id]?.columns.some((column: Data) => !incoming.columns.some((c: Data) => c.id === column.id))
        )
          restricted.add(id)
      }
    }
    const fullSync =
      fresh &&
      (reset ||
        Object.keys(data.aiBlocked).some((key) => !this.info.aiBlocked[key]) ||
        revoked.size > 0 ||
        restricted.size > 0)
    if (fullSync) {
      this.undoStack = []
      this.redoStack = []
      if (reset) this.dirty = false
      this.fullCheck = this.dirty
      this.affected.clear()
      S.cell = null
      S.rows.clear()
      S.expanded = null
      dismiss()
      closeModal()
      S.team.resetUI()
    }
    this.updateInfo(data)
    let render = false,
      nav = fresh
    for (const k of kinds) {
      const incoming = data.doc[k] as Data
      const before = old[k]
      if (fresh) {
        for (const id of Object.keys(before)) {
          if (id in incoming) continue
          if (k === 'dbs') touchedDbs.add(id)
          else if (doc.pages[id]?.db) touchedDbs.add(doc.pages[id].db)
          delete before[id]
          delete doc[k][id]
          render = true
        }
      }
      for (const [id, server] of Object.entries(incoming)) {
        const previous = sent[k]?.[id] || before[id]
        before[id] = clone(server)
        const live = doc[k][id]
        const resetItem =
          fullSync &&
          (reset ||
            revoked.has(id) ||
            restricted.has(id) ||
            restricted.has(live?.db) ||
            live?.blocks?.some((b: Block) => restricted.has(b.db) || revoked.has(b.page)))
        if (!resetItem && same(server, previous) && live) continue
        if (same(live, server)) continue
        let next = server
        if (!resetItem && previous && live && !same(previous, live)) {
          try {
            next = reconcile({ item: previous }, { item: live }, { item: server }).item
          } catch {
            this.status('conflict')
            this.dirty = true
            this.fullCheck = true
            const merged = reconcile({ item: previous }, { item: live }, { item: server }, false).item
            this.resolveConflict(k, id, merged, server)
            continue
          }
        }
        if (k === 'pages') {
          affected.add(id)
          if (live?.db) touchedDbs.add(live.db)
          if (next?.db) touchedDbs.add(next.db)
        } else if (k === 'dbs') touchedDbs.add(id)
        if (k === 'pages' && live && next && this.paintText(live, next)) {
          if (live.title !== next.title) {
            nav = true
            if (next.db || S.doc.pages[S.pageId]?.blocks.some((b: Block) => b.page === id)) render = true
          }
          for (let i = 0; i < live.blocks.length; i++) live.blocks[i].html = next.blocks[i].html
          live.title = next.title
          live.updated = next.updated
        } else {
          doc[k][id] = next
          nav = true
          if (k === 'dbs' || id === S.pageId || id === S.peekId || next?.db) render = true
        }
      }
    }
    for (const key of ['home', 'favorites', 'name']) {
      if (fullSync || same(doc[key], sent[key] ?? old[key]) || !this.dirty) {
        if (!same(doc[key], (data.doc as Data)[key])) nav = true
        doc[key] = clone((data.doc as Data)[key])
      }
      old[key] = clone((data.doc as Data)[key])
    }
    if (fullSync || (!doc.pages[S.pageId] && Object.keys(doc.pages).length)) render = true
    // Capture changes before applying server data to both snapshots. Comparing
    // the two after the merge misses schema-only updates and removed records.
    if (fullSync || [...touchedDbs].some((id) => !doc.dbs[id])) {
      for (const db of Object.values(doc.dbs || {})) if (db) invalidateDB(db)
    } else {
      for (const id of touchedDbs) invalidateDB(doc.dbs[id], doc)
    }
    if (render) {
      const editingPop = !fullSync && document.querySelector('#pop .cell-input')
      const onlyDbPages =
        editingPop &&
        affected.size > 0 &&
        [...affected].every((id) => doc.pages[id]?.db) &&
        !affected.has(S.pageId || '') &&
        !affected.has(S.peekId || '')
      if (onlyDbPages) {
        const dbIds = new Set([...affected].map((id) => doc.pages[id]?.db).filter(Boolean))
        for (const dbId of dbIds) S.render('db:' + dbId)
      } else {
        S.render()
      }
    } else if (nav) {
      renderSidebar()
      renderBar()
    }
    if (affected.size || render) restore(saved)
    if (this.online.length && (render || nav || affected.size)) S.team.paint()
    if (fresh) S.team.updated()
  }
  private resolveConflict(k: string, id: string, local: Data, remote: Data) {
    this.paused = true
    this.dirty = true
    this.status('conflict')
    const choose = (next: Data) => {
      S.doc[k][id] = clone(next)
      this.paused = false
      this.fullCheck = true
      closeModal()
      this.schedule('合并改动')
      S.render()
    }
    modal(
      [
        modalHead('同一处内容有其他修改'),
        div(
          'modal-body',
          div('bl-note', '请对比两份内容。确定前可以下载草稿。'),
          div(
            'bl-compare',
            ...[local, remote].map((p, i) =>
              div('bl-conflict', i ? '共享版本' : '保留我的修改', div('bl-quote', readableDraft(p))),
            ),
          ),
        ),
        div(
          'modal-foot',
          btn(
            'download',
            '备份草稿',
            () => download(new Blob([readableDraft(local)]), 'boundless-draft.txt'),
            'btn border',
          ),
          btn(null, '采用共享版本', () => choose(remote), 'btn border'),
          btn(null, '采用我的版本', () => choose(local), 'btn primary'),
        ),
      ],
      {
        strict: true,
        cls: 'strict',
        width: 760,
        close: () => {
          if (this.paused) choose(remote)
        },
      },
    )
  }
  private paintText(live: Page, next: Page) {
    const stripped = (p: Page) => ({
      ...p,
      title: '',
      updated: 0,
      blocks: p.blocks.map((b) => ({ ...b, html: '' })),
    })
    if (!same(stripped(live), stripped(next))) return false
    const area = $('[data-doc="' + live.id + '"]')
    if (!area) return true
    for (let i = 0; i < live.blocks.length; i++) {
      const b = next.blocks[i]
      if (live.blocks[i].html === b.html) continue
      const el = $('[data-bid="' + b.id + '"] .rich', area)
      if (!el) return false
      fillRich(el, b.html)
    }
    const h = $('.page-title', area)
    if (h && live.title !== next.title) h.textContent = next.title
    return true
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = 0
    if (this.busy) await this.busy
    if (this.dirty && !this.paused && !this.compose && !this.ended) {
      await this.run(false)
      if (this.dirty && !this.paused && !S.disconnected) return this.flush()
    }
  }
  async refresh() {
    if (this.busy) {
      this.extra = true
      return this.busy
    }
    return this.run(true)
  }
  private async run(pull: boolean) {
    if (this.busy) return this.busy
    this.busy = this.request(pull)
    try {
      await this.busy
    } finally {
      this.busy = undefined
      if (this.extra && !this.paused && !this.ended) {
        this.extra = false
        queueMicrotask(() => void this.refresh())
      }
    }
  }
  async connected() {
    await this.refresh()
    return !S.disconnected
  }
  signal() {
    if (this.focusTimer) return
    this.focusTimer = window.setTimeout(() => {
      this.focusTimer = 0
      if (this.socket?.readyState !== 1 || this.ended) return
      const c = capture(),
        sel = getSelection()
      const msg: Data = { user: this.info.user.id, page: S.team.ai.inChatPage() ? '' : editing()?.id || '' }
      const active = document.activeElement as HTMLElement | null
      if (
        document.hasFocus() && c && c.id === msg.page && active?.isContentEditable &&
        sel?.focusNode && active.contains(sel.anchorNode) && active.contains(sel.focusNode)
      ) {
        const range = document.createRange()
        range.selectNodeContents(active)
        range.setEnd(sel.focusNode, sel.focusOffset)
        Object.assign(msg, { block: c.block || '_title', start: c.index, end: range.toString().length })
      }
      const row = active?.closest<HTMLElement>('.db-row[data-row]')?.dataset.row
      if (row || (active?.closest('#pop .cell-input') && S.cell?.p)) msg.row = row || S.cell.p
      this.socket.send(JSON.stringify(msg))
    }, 65)
  }
  connect() {
    if (this.ended) return
    const socket = (this.socket = new WebSocket(location.origin.replace(/^http/, 'ws') + base + '/live'))
    socket.onopen = () => {
      this.signal()
      void this.refresh()
    }
    socket.onmessage = (e) => {
      const packet = JSON.parse(e.data)
      if (packet.events.includes('sync')) void this.refresh()
      if (packet.events.includes('portraits') && !this.public) {
        void send('me')
          .then(({ user, people }) => {
            if (this.ended || user.id !== this.info.user.id) return
            const changed = this.info.user.portrait !== user.portrait
            this.info.user = user
            this.info.people = people
            if (changed) S.render('nav')
            S.team.paint()
            S.team.socialEvent()
          })
          .catch(() => {})
      }
      if (packet.events.includes('discussion') || packet.events.includes('ping')) S.team.socialEvent()
      if (packet.presence && packet.page === editing()?.id) {
        const busy = this.online.some((peer) => peer.id !== this.info.user.id)
        this.online = packet.presence
        if (busy !== this.online.some((peer) => peer.id !== this.info.user.id))
          document.querySelector('[data-pane="chat"]')?.dispatchEvent(new Event('bl:presence'))
        S.team.paint()
      }
    }
    socket.onclose = () => {
      if (this.ended) return
      this.online = []
      document.querySelector('[data-pane="chat"]')?.dispatchEvent(new Event('bl:presence'))
      S.team.paint()
      void this.refresh()
      window.setTimeout(() => this.connect(), 2200)
    }
  }
}
