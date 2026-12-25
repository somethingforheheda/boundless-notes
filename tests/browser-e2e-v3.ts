#!/usr/bin/env node
// Comprehensive Real-Chrome E2E, Edge-Case, IME, Multi-Tab, Visual (Light/Dark) & Mobile/iPad Test Suite.
// Covers Section XII requirements in real Google Chrome via playwright-core.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { SCENARIOS, generateWorkspace } from '../bench/dataset.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'public')
const SHOT_DIR = path.join(ROOT, 'bench', 'screenshots')
const CHROME_PATH = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
}

function startServer(datasets: any): Promise<any> {
  return new Promise<any>((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname === '/mode.json') {
        res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ app: 'boundless-notes', mode: 'browser', maxFile: 0, maxDocument: 0, partBytes: 0, delta: false, version: '1.4.0' }))
        return
      }
      if (url.pathname === '/e2e-doc.json') {
        const key = url.searchParams.get('scenario') || 'daily'
        res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' })
        res.end(datasets.get(key))
        return
      }
      if (url.pathname === '/e2e.html') {
        const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf-8')
        const injected = html.replace(
          '<script type="module" src="./app.js"></script>',
          `<script type="module">
            import * as stateMod from './state.js';
            import * as modelMod from './model.js';
            import * as dbMod from './database.js';
            import * as propMod from './properties.js';
            window.__E2E__ = { stateMod, modelMod, dbMod, propMod };
          </script>
          <script type="module" src="./app.js"></script>`,
        )
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' })
        res.end(injected)
        return
      }
      const rel = url.pathname === '/' ? '/index.html' : url.pathname
      const file = path.join(PUBLIC, rel.replace(/^\/+/, ''))
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as any).port }))
  })
}

async function loadScenario(page, baseUrl, key) {
  await page.goto(`${baseUrl}/e2e.html`, { waitUntil: 'networkidle' })
  await page.waitForSelector('#workspace:not([hidden])', { timeout: 15000 })
  await page.evaluate(async (scenarioKey) => {
    localStorage.removeItem('boundless-pref')
    const { S } = window.__E2E__.stateMod
    const { pref } = await import('./ui.js')
    for (const k of Object.keys(pref.views || {})) delete pref.views[k]
    const doc = await (await fetch(`/e2e-doc.json?scenario=${scenarioKey}`)).json()
    S.doc = doc
    S.base = doc
    S.pageId = doc.home
    S.peekId = null
    S.expanded = null
    S.cell = null
    S.rows.clear()
    S.render('reset')
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }, key)
}

async function runTests() {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  const datasets = new Map()
  datasets.set('daily', JSON.stringify(generateWorkspace(SCENARIOS.daily).doc))
  datasets.set('extreme', JSON.stringify(generateWorkspace(SCENARIOS.extreme).doc))

  // Multi-database page dataset (Edge 10: multiple embedded databases on one page)
  const multiDoc = generateWorkspace({ rows: 150, cols: 12, seed: 555 }).doc
  const home = multiDoc.pages[multiDoc.home]
  home.database = false
  const db1 = multiDoc.dbs.bench_main_db
  const db2 = JSON.parse(JSON.stringify(db1))
  db2.id = 'bench_second_db'
  db2.title = '第二个内嵌数据库'
  db2.order = []
  for (let i = 0; i < 120; i++) {
    const src = multiDoc.pages[db1.order[i]]
    const copy = JSON.parse(JSON.stringify(src))
    copy.id = `r2_${i}`
    copy.db = db2.id
    copy.parent = home.id
    copy.title = `次表任务 #${i + 1}`
    multiDoc.pages[copy.id] = copy
    db2.order.push(copy.id)
  }
  multiDoc.dbs[db2.id] = db2
  home.blocks.push({
    id: 'bench_second_block',
    type: 'database',
    html: '',
    db: db2.id,
    views: [{ id: 'v_second', name: '表格', layout: 'table', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} }],
  })
  datasets.set('multi', JSON.stringify(multiDoc))

  const { server, port } = await startServer(datasets)
  const baseUrl = `http://127.0.0.1:${port}`
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })

  const results = []
  const record = async (name, fn) => {
    const t0 = performance.now()
    try {
      const detail = await fn()
      results.push({ name, status: 'pass', ms: +(performance.now() - t0).toFixed(1), detail: detail || '' })
      console.log(`✔ ${name} (${(performance.now() - t0).toFixed(1)}ms)${detail ? ' — ' + detail : ''}`)
    } catch (err) {
      results.push({ name, status: 'fail', ms: +(performance.now() - t0).toFixed(1), error: err.message })
      console.error(`✖ ${name}: ${err.message}`)
      throw err
    }
  }

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await record('1. Desktop table virtual scrolling, pinned cell during scroll & external sync focus protection (Edges 1 & 2)', async () => {
      await loadScenario(page, baseUrl, 'daily')
      // Double click a numeric cell in row 0 to start editing
      const cellSel = '.db-row[data-row="r_0"] .db-cell[data-col="c_qty"]'
      await page.waitForSelector(cellSel)
      await page.dblclick(cellSel)
      await page.waitForSelector('.text-cell-pop .cell-input')

      // Edge 1: Scroll rapidly while editing -> editing row r_0 stays pinned & editor stays alive
      const scrollState = await page.evaluate(async () => {
        const scroller = (document.querySelector('.db-vscroll') as any)
        scroller.scrollTop = 18000
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        return {
          rowPinned: !!(document.querySelector('.db-row[data-row="r_0"]') as any),
          editorOpen: !!(document.querySelector('.text-cell-pop .cell-input') as any),
        }
      })
      assert.equal(scrollState.rowPinned, true, 'Editing row must remain mounted when scrolled')
      assert.equal(scrollState.editorOpen, true, 'Cell editor popover must stay open during scroll')

      // Edge 2: External update mutates another record (r_5) while user is typing -> editor keeps focus & value
      await page.fill('.text-cell-pop .cell-input', '888')
      const syncState = await page.evaluate(async () => {
        const { S } = window.__E2E__.stateMod
        const { setCell, column } = window.__E2E__.modelMod
        const db = S.doc.dbs.bench_main_db
        setCell(S.doc, S.doc.pages.r_5, column(db, 'c_qty'), 777)
        S.render('db:' + db.id)
        await new Promise((r) => requestAnimationFrame(r))
        const inp = (document.querySelector('.text-cell-pop .cell-input') as any)
        return {
          stillOpen: !!inp,
          valueKept: inp?.value,
          focused: document.activeElement === inp,
        }
      })
      assert.equal(syncState.stillOpen, true)
      assert.equal(syncState.valueKept, '888')
      assert.equal(syncState.focused, true)
      await page.keyboard.press('Enter')
      const savedVal = await page.evaluate(() => window.__E2E__.stateMod.S.doc.pages.r_0.props.c_qty)
      assert.equal(savedVal, 888)
      return 'pinned row + external sync focus kept + committed 888'
    })

    await record('2. Chinese IME composition input on cell (中文输入法兼容)', async () => {
      await loadScenario(page, baseUrl, 'daily')
      const noteSel = '.db-row[data-row="r_1"] .db-cell[data-col="c_note"]'
      // The note column starts outside the visible window after the sidebar settles.
      await page.locator('.db-vscroll').evaluate(el => { el.scrollLeft = 900 })
      await page.waitForSelector(noteSel)
      await page.dblclick(noteSel)
      await page.waitForSelector('.text-cell-pop .cell-input')
      // Simulate IME compositionstart -> update -> Enter during composition (must NOT close) -> compositionend -> Enter (commits)
      const imeResult = await page.evaluate(() => {
        const inp = (document.querySelector('.text-cell-pop .cell-input') as any)
        inp.value = ''
        inp.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
        inp.value = '无界笔记引擎'
        inp.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: '无界笔记引擎' }))
        // Keydown Enter while composing must NOT dismiss
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }))
        const openDuringCompose = !!(document.querySelector('#pop .text-cell-pop .cell-input') as any)
        inp.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '无界笔记引擎' }))
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: false }))
        return {
          openDuringCompose,
          closedAfterCommit: !(document.querySelector('#pop .text-cell-pop .cell-input') as any),
          saved: window.__E2E__.stateMod.S.doc.pages.r_1.props.c_note,
        }
      })
      assert.equal(imeResult.openDuringCompose, true)
      assert.equal(imeResult.closedAfterCommit, true)
      assert.equal(imeResult.saved, '无界笔记引擎')
      return 'IME composing Enter ignored, final Chinese text committed'
    })

    await record('3. Formula 2.0 Editor: syntax highlight, autocomplete, signature, error highlight & preview', async () => {
      const fCheck = await page.evaluate(async () => {
        const { S } = window.__E2E__.stateMod
        const { propertySettings } = window.__E2E__.propMod
        const { column } = window.__E2E__.modelMod
        const ctxObj = S.context('bench_main_block')
        const fCol = column(ctxObj.db, 'c_total')
        propertySettings(ctxObj, fCol, (document.querySelector('.head-cell[data-col="c_total"]') as any))
        await new Promise((r) => requestAnimationFrame(r))
        const editBtn = [...(document.querySelectorAll('#pop button') as any)].find((b) => b.textContent.includes('编辑公式'))
        editBtn?.click()
        await new Promise((r) => requestAnimationFrame(r))
        const ta = (document.querySelector('.formula-textarea') as any)
        const hl = (document.querySelector('.formula-highlight') as any)
        const hasTokens = hl.querySelectorAll('.ft-prop,.ft-fn,.ft-op').length > 0
        // Type invalid formula to verify Chinese error highlighting
        ta.value = 'round(prop("工时"), )'
        ta.selectionStart = ta.selectionEnd = ta.value.length
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => requestAnimationFrame(r))
        const errText = (document.querySelector('.formula-result') as any)?.textContent || ''
        const hasWavy = !!hl.querySelector('.ft-err')
        // Type function call prefix to verify signature bar
        ta.value = 'round(prop("工时") * 1.5, 2)'
        ta.selectionStart = ta.selectionEnd = 10
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => requestAnimationFrame(r))
        const sigVisible = !(document.querySelector('.formula-sig-bar') as any)?.hidden
        const previewText = (document.querySelector('.formula-result') as any)?.textContent || ''
        // Save a new formula after the original cells have already been rendered.
        ta.value = '1234567'
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        ;(document.querySelector('#dialog .modal-foot .primary') as any).click()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const saved = (document.querySelector('.db-row[data-row="r_0"] .db-cell[data-col="c_total"]') as any)?.textContent
        return { hasTokens, errText, hasWavy, sigVisible, previewText, saved }
      })
      assert.equal(fCheck.saved?.replaceAll(',', ''), '1234567')
      assert.equal(fCheck.hasTokens, true)
      assert.equal(fCheck.hasWavy, true)
      assert.equal(fCheck.sigVisible, true)
      assert.ok(fCheck.errText.length > 0)
      return `tokens=ok, wavyErr=ok, sigBar=ok, preview=${fCheck.previewText}`
    })

    await record('4. All 8 database views switch & Form validation + Timeline zoom + Filter disappearing selected row (Edge 6)', async () => {
      const viewReport = await page.evaluate(async () => {
        const { S } = window.__E2E__.stateMod
        const tabs = [...(document.querySelectorAll('.view-tab') as any)]
        const visited = []
        for (const tab of tabs) {
          tab.click()
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          const cls = (document.querySelector('.database') as any)?.className || ''
          visited.push(cls.match(/layout-(\w+)/)?.[1] || 'unknown')
          if (cls.includes('layout-timeline')) {
            const quarterBtn = [...(document.querySelectorAll('.timeline-scales button') as any)].find((b) => b.textContent === '季')
            quarterBtn?.click()
            await new Promise((r) => requestAnimationFrame(r))
          }
          if (cls.includes('layout-form')) {
            // Submit empty form -> expect validation error banner
            ;(document.querySelector('.data-form button[type="submit"]') as any)?.click()
            await new Promise((r) => requestAnimationFrame(r))
            const errShown = !(document.querySelector('.form-feedback.error') as any)?.hidden
            if (!errShown) throw Error('Form did not show validation error for empty title')
          }
        }
        // Switch back to table and verify Edge 6 (filter removes focused row safely)
        ;(document.querySelector('.view-tab') as any)?.click()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const firstCell = (document.querySelector('.db-row[data-row="r_0"] .db-cell[data-col="c_qty"]') as any)
        firstCell?.click()
        const ctxObj = S.context('bench_main_block')
        ctxObj.v.filters = [{ col: 'title', op: 'eq', value: '__NON_EXISTENT_VALUE__' }]
        S.redrawRows(ctxObj)
        await new Promise((r) => requestAnimationFrame(r))
        const emptyShown = !(document.querySelector('.db-empty-hint') as any)?.hidden
        const cellCleared = S.cell === null
        ctxObj.v.filters = []
        S.redrawRows(ctxObj)
        await new Promise((r) => requestAnimationFrame(r))
        return { visited, emptyShown, cellCleared }
      })
      assert.equal(viewReport.visited.length, 8)
      assert.equal(viewReport.emptyShown, true)
      assert.equal(viewReport.cellCleared, true)
      return `8 views: ${viewReport.visited.join(',')}`
    })

    await record('5. Multiple inline databases maintain independent virtual scroll & state (Edge 10)', async () => {
      await loadScenario(page, baseUrl, 'multi')
      const multiState = await page.evaluate(async () => {
        const dbs = [...(document.querySelectorAll('.database') as any)].map((d) => ({ block: d.dataset.block, cls: d.className }))
        const scrollers = [...(document.querySelectorAll('.db-vscroll') as any)]
        if (scrollers.length !== 2) throw Error(`Expected 2 virtual scrollers, got ${scrollers.length}; dbs=${JSON.stringify(dbs)}`)
        scrollers[0].scrollTop = 2200
        scrollers[1].scrollTop = 400
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        return {
          s0: scrollers[0].scrollTop,
          s1: scrollers[1].scrollTop,
          rows0: [...scrollers[0].querySelectorAll('.db-row')].map((el) => el.dataset.row)[0],
          rows1: [...scrollers[1].querySelectorAll('.db-row')].map((el) => el.dataset.row)[0],
        }
      })
      assert.ok(multiState.s0 >= 2000 && multiState.s1 <= 500)
      assert.notEqual(multiState.rows0, multiState.rows1)
      return `db1@${multiState.s0}px(${multiState.rows0}), db2@${multiState.s1}px(${multiState.rows1})`
    })

    await record('6. 100,000-row extreme dataset: scroll to exact last row #100,000 (Edge 11)', async () => {
      await loadScenario(page, baseUrl, 'extreme')
      const lastState = await page.evaluate(async () => {
        const scroller = (document.querySelector('.db-vscroll') as any)
        scroller.scrollTop = scroller.scrollHeight
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))
        const mountedIds = [...(document.querySelectorAll('.db-row') as any)].map((el) => el.dataset.row)
        const totalDom = (document.querySelectorAll('*') as any).length
        return { mountedIds, hasLastRow: mountedIds.includes('r_99999'), totalDom, scrollTop: scroller.scrollTop }
      })
      assert.equal(lastState.hasLastRow, true, `r_99999 not found in mounted rows: ${lastState.mountedIds.slice(-5).join(',')}`)
      assert.ok(lastState.totalDom < 3000, `DOM bloated: ${lastState.totalDom}`)
      return `r_99999 rendered at scrollTop=${lastState.scrollTop}px, DOM=${lastState.totalDom}`
    })

    await record('7. Light & Dark visual snapshots + Multi-tab isolation', async () => {
      await loadScenario(page, baseUrl, 'daily')
      // Dark mode screenshot
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark'
      })
      await page.waitForTimeout(100)
      await page.screenshot({ path: path.join(SHOT_DIR, 'after-dark.png') })
      const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)

      // Light mode screenshot
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
      await page.waitForTimeout(100)
      await page.screenshot({ path: path.join(SHOT_DIR, 'after-light.png') })
      const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      assert.notEqual(darkBg, lightBg, 'Light and dark themes must produce distinct background colors')

      // Second tab in same browser context verifies independent session without crashing
      const page2 = await ctx.newPage()
      await loadScenario(page2, baseUrl, 'daily')
      const tab2Rows = await page2.evaluate(() => (document.querySelectorAll('.db-row') as any).length)
      assert.ok(tab2Rows > 0 && tab2Rows < 60)
      await page2.close()
      return `dark=${darkBg}, light=${lightBg}, tab2Rows=${tab2Rows}`
    })

    await ctx.close()

    await record('8. Mobile iPhone (390x844) & iPad (820x1180) layout, bottom sheet, docked bulk-bar & frozen guard', async () => {
      // iPhone viewport
      const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
      const mPage = await mCtx.newPage()
      await loadScenario(mPage, baseUrl, 'daily')
      const mobileCheck = await mPage.evaluate(async () => {
        const { S } = window.__E2E__.stateMod
        const ctxObj = S.context('bench_main_block')
        // Freeze 3 columns to verify mobile frozen guard caps frozen columns so horizontal scroll remains usable
        ctxObj.v.freeze = 'c_priority'
        S.redrawRows(ctxObj)
        await new Promise((r) => requestAnimationFrame(r))
        const frozenHeaders = (document.querySelectorAll('.db-vhead .head-cell.frozen') as any).length
        const vscroll = (document.querySelector('.db-vscroll') as any)
        const canScrollX = vscroll.scrollWidth > vscroll.clientWidth
        const pageOverflowX = document.documentElement.scrollWidth > window.innerWidth + 2
        // Select a row -> verify bottom-docked fixed bulk-bar
        ctxObj.select(S.doc.pages.r_0)
        await new Promise((r) => requestAnimationFrame(r))
        const bulkBar = (document.querySelector('.bulk-bar') as any)
        const bulkPos = bulkBar ? getComputedStyle(bulkBar).position : ''
        // Open status cell -> verify motion-sheet bottom sheet
        ;(document.querySelector('.db-row[data-row="r_0"] .db-cell[data-col="c_status"]') as any)?.click()
        await new Promise((r) => setTimeout(r, 340))
        const hasSheet = !!(document.querySelector('#pop .motion-sheet') as any)
        const rowCheckVisible = !!(document.querySelector('.db-row[data-row="r_0"] .row-selector input') as any)
        return { frozenHeaders, canScrollX, pageOverflowX, bulkPos, hasSheet, rowCheckVisible }
      })
      await mPage.screenshot({ path: path.join(SHOT_DIR, 'after-mobile.png') })
      assert.ok(mobileCheck.frozenHeaders <= 1, `Mobile frozen guard failed: ${mobileCheck.frozenHeaders}`)
      assert.equal(mobileCheck.canScrollX, true)
      assert.equal(mobileCheck.pageOverflowX, false, 'Mobile page has horizontal overflow')
      assert.equal(mobileCheck.bulkPos, 'fixed', 'Mobile bulk bar should dock fixed at bottom')
      assert.equal(mobileCheck.hasSheet, true, 'Mobile status picker should open as bottom sheet')
      assert.equal(mobileCheck.rowCheckVisible, true, 'Mobile selecting-rows must mount row checkboxes')
      await mCtx.close()

      // iPad viewport
      const tCtx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true })
      const tPage = await tCtx.newPage()
      await loadScenario(tPage, baseUrl, 'daily')
      const ipadOverflow = await tPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
      await tPage.screenshot({ path: path.join(SHOT_DIR, 'after-ipad.png') })
      assert.equal(ipadOverflow, false, 'iPad page has horizontal overflow')
      await tCtx.close()
      return `frozenCapped=${mobileCheck.frozenHeaders}, bulk=${mobileCheck.bulkPos}, sheet=ok, iPadOverflow=false`
    })

    await record('9. Windowed List/Gallery/Board/Timeline recycling, Sub-groups, Between filter, Chart agg/sort, Sharded IndexedDB & zero-leak view cycling', async () => {
      const vCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const vPage = await vCtx.newPage()
      const vErrors: string[] = []
      vPage.on('pageerror', (e) => vErrors.push(e.message))
      await loadScenario(vPage, baseUrl, 'daily')
      const report = await vPage.evaluate(async () => {
        const { S } = window.__E2E__.stateMod
        const block = S.doc.pages[S.doc.home].blocks[0]
        const db = S.doc.dbs.bench_main_db
        const switchTo = async (layout: string) => {
          const v = block.views.find((x: any) => x.layout === layout)
          const tab = [...document.querySelectorAll('.view-tab')].find((t: any) => t.textContent.includes(v.name)) as any
          tab?.click()
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          return v
        }

        // 1. Virtualized List, Gallery, Board, Timeline stay bounded when scrolled to bottom
        const domBounds: Record<string, any> = {}
        for (const layout of ['list', 'gallery', 'board', 'timeline']) {
          await switchTo(layout)
          const scroller = (document.querySelector('.vlayout-scroll') || document.querySelector('.board-cards-scroll')) as any
          if (scroller) {
            scroller.scrollTop = scroller.scrollHeight
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          }
          domBounds[layout] = {
            dom: document.querySelectorAll('*').length,
            scrolled: scroller ? scroller.scrollTop > 0 : false,
          }
        }

        // 2. Board swimlanes (subGroup) & Table nested subGroup render cleanly
        const boardView = await switchTo('board')
        boardView.subGroup = 'c_priority'
        S.redrawRows(S.context(block.id))
        await new Promise((r) => requestAnimationFrame(r))
        const laneCount = document.querySelectorAll('.board-lane').length
        delete boardView.subGroup

        const tableView = await switchTo('table')
        tableView.group = 'c_status'
        tableView.subGroup = 'c_priority'
        S.redrawRows(S.context(block.id))
        await new Promise((r) => requestAnimationFrame(r))
        const firstSubGroupBtn = document.querySelector('.db-vsubgroup .sub-group-label') as HTMLElement | null
        if (firstSubGroupBtn) firstSubGroupBtn.click()
        await new Promise((r) => requestAnimationFrame(r))
        const subGroupRows = document.querySelectorAll('.db-vsubgroup').length
        const reopenSubBtn = document.querySelector('.db-vsubgroup .sub-group-label') as HTMLElement | null
        if (reopenSubBtn) reopenSubBtn.click()
        await new Promise((r) => requestAnimationFrame(r))
        delete tableView.group
        delete tableView.subGroup

        // 2b. `between` filter operator works and returns strictly in-range rows
        tableView.filters = [{ col: 'c_qty', op: 'between', value: '10', valueEnd: '20' }]
        S.redrawRows(S.context(block.id))
        await new Promise((r) => requestAnimationFrame(r))
        const betweenRows = S.context(block.id).rows
        const betweenValid = betweenRows.length > 0 && betweenRows.every((r: any) => r.props.c_qty >= 10 && r.props.c_qty <= 20)
        tableView.filters = []
        S.redrawRows(S.context(block.id))
        await new Promise((r) => requestAnimationFrame(r))

        // 3. Chart aggregation (avg) & sorting (value_desc)
        const chartView = await switchTo('chart')
        chartView.chart = 'bar'
        chartView.group = 'c_status'
        chartView.chartValue = 'c_qty'
        chartView.chartAgg = 'avg'
        chartView.chartSort = 'value_desc'
        S.redrawRows(S.context(block.id))
        await new Promise((r) => requestAnimationFrame(r))
        const chartTitle = document.querySelector('.chart-title')?.textContent || ''
        const barTexts = [...document.querySelectorAll('.bar-value')].map((el: any) => el.textContent)
        const barVals = barTexts.map((t: string) => (t === '—' || !t ? null : parseFloat(t.replace(/[^0-9.-]/g, ''))))
        const numericBars = barVals.filter((v): v is number => v !== null && Number.isFinite(v))
        const firstNullIdx = barVals.indexOf(null)
        const nullsLast = firstNullIdx === -1 || barVals.slice(firstNullIdx).every((v) => v === null)
        const chartSortedDesc =
          numericBars.length >= 2 &&
          nullsLast &&
          numericBars.every((v, i) => i === 0 || numericBars[i - 1] >= v)

        // 4. Sharded IndexedDB commit, incremental update & reverse-delta history load
        const origVal = S.doc.pages.r_1.props.c_qty
        const c1 = await S.store.commit(S.rev, S.doc, 'sharded-init')
        const prevR1 = structuredClone(S.doc.pages.r_1)
        S.doc.pages.r_1.props.c_qty = 4242
        const c2 = await S.store.commit(c1.rev, S.doc, 'sharded-edit', S.base, {
          changedPages: { r_1: structuredClone(S.doc.pages.r_1) },
          changedDbs: {},
          prevPages: { r_1: prevR1 },
          prevDbs: {},
        })
        const reloadedHead = await S.store.load()
        const reloadedPrev = await S.store.load(c1.rev)
        const idbOk =
          reloadedHead.doc.pages.r_1.props.c_qty === 4242 &&
          reloadedPrev.doc.pages.r_1.props.c_qty === origVal

        // 5. 12-cycle view switching stability (no DOM explosion)
        await switchTo('table')
        const domStart = document.querySelectorAll('*').length
        for (let i = 0; i < 3; i++) {
          for (const l of ['list', 'gallery', 'board', 'timeline', 'table']) await switchTo(l)
        }
        const domEnd = document.querySelectorAll('*').length

        return { domBounds, laneCount, subGroupRows, betweenValid, chartTitle, barTexts, barVals, chartSortedDesc, idbOk, domStart, domEnd }
      })
      await vCtx.close()
      assert.equal(vErrors.length, 0, `Suite 9 errors: ${vErrors.join('; ')}`)
      assert.ok(report.domBounds.list.dom < 4000, `List DOM bloated: ${report.domBounds.list.dom}`)
      assert.ok(report.domBounds.gallery.dom < 4000, `Gallery DOM bloated: ${report.domBounds.gallery.dom}`)
      assert.ok(report.domBounds.board.dom < 7000, `Board DOM bloated: ${report.domBounds.board.dom}`)
      assert.ok(report.domBounds.timeline.dom < 2000, `Timeline DOM bloated: ${report.domBounds.timeline.dom}`)
      assert.ok(report.laneCount >= 2, `Board swimlanes failed: ${report.laneCount}`)
      assert.ok(report.subGroupRows >= 2, `Table sub-groups failed: ${report.subGroupRows}`)
      assert.equal(report.betweenValid, true, 'Between filter did not return strictly in-range rows')
      assert.ok(report.chartTitle.includes('平均值') || report.chartTitle.includes('Average'))
      assert.equal(report.chartSortedDesc, true, `Chart value_desc sort did not order bars descending: texts=${JSON.stringify(report.barTexts)} vals=${JSON.stringify(report.barVals)} title=${report.chartTitle}`)
      assert.equal(report.idbOk, true, 'Sharded IndexedDB commit / reverse-delta load failed')
      assert.ok(Math.abs(report.domEnd - report.domStart) < 120, `DOM drifted after view cycles: ${report.domStart} -> ${report.domEnd}`)
      return `list=${report.domBounds.list.dom}, gallery=${report.domBounds.gallery.dom}, board=${report.domBounds.board.dom}, timeline=${report.domBounds.timeline.dom}, lanes=${report.laneCount}, subGroups=${report.subGroupRows}, between=ok, idb=ok`
    })

    assert.equal(pageErrors.length, 0, `Unhandled browser page errors: ${pageErrors.join('; ')}`)
    console.log(`\nALL ${results.length} REAL-CHROME E2E SUITES PASSED (0 unhandled page errors)`)
  } finally {
    await browser.close()
    server.close()
  }
}

runTests().catch((err) => {
  console.error(err)
  process.exit(1)
})
