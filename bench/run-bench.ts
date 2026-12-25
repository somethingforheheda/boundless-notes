#!/usr/bin/env node
// Real-browser (Google Chrome via playwright-core) benchmark runner for Boundless Notes.
// Measures TTI, initial render, scroll FPS & jank%, cell edit P50/P95, filter, sort, search,
// formula recalculation, DOM node count, JS heap, long tasks, and memory delta after repeated ops.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { SCENARIOS, generateWorkspace } from './dataset.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'public')
const CHROME_PATH = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

// Share the page's actual state/model modules. Keep the transport out of this
// CPU/render benchmark; browser-team-v3 measures a real commit and peer update.
const syncBundle = await build({
  entryPoints: [path.join(ROOT,'client/sync.ts')], bundle: true, format: 'esm', write: false,
  plugins: [{name:'shared-public',setup(b) {
    b.onResolve({filter:/^\.\.\/public\//}, ({path}) => ({path:path.slice('../public'.length),external:true}))
  }}],
})
function startStaticServer(datasets: any): Promise<any> {
  return new Promise<any>((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname === '/bench-sync.js') {
        res.writeHead(200, { 'Content-Type': MIME['.js'] })
        res.end(syncBundle.outputFiles[0].contents)
        return
      }
      if (url.pathname === '/mode.json') {
        res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ app: 'boundless-notes', mode: 'browser', maxFile: 0, maxDocument: 0, partBytes: 0, delta: false, version: '1.4.0' }))
        return
      }
      if (url.pathname === '/bench-doc.json') {
        const key = url.searchParams.get('scenario') || 'small'
        const payload = datasets.get(key)
        if (!payload) {
          res.writeHead(404)
          res.end('Unknown scenario')
          return
        }
        res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' })
        res.end(payload.json)
        return
      }
      if (url.pathname === '/bench-harness.html') {
        const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf-8')
        // Inject a tiny bridge so the benchmark can seed S.doc cleanly without IndexedDB startup noise
        const injected = html.replace(
          '<script type="module" src="./app.js"></script>',
          `<script>
            window.__BENCH_LONGTASKS__ = [];
            try {
              const po = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  window.__BENCH_LONGTASKS__.push({ start: entry.startTime, duration: entry.duration });
                }
              });
              po.observe({ entryTypes: ['longtask'] });
            } catch {}
          </script>
          <script type="module">
            import * as stateMod from './state.js';
            import * as modelMod from './model.js';
            import * as dbMod from './database.js';
            import {Sync} from './bench-sync.js';
            window.__BOUNDLESS__ = { stateMod, modelMod, dbMod, Sync };
          </script>
          <script type="module" src="./app.js"></script>`,
        )
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' })
        res.end(injected)
        return
      }
      let rel = url.pathname === '/' ? '/index.html' : url.pathname
      const file = path.join(PUBLIC, rel.replace(/^\/+/, ''))
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      const ext = path.extname(file)
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' })
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: (addr as any).port })
    })
  })
}

function percentile(values, p) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return +sorted[Math.max(0, idx)].toFixed(2)
}

async function runScenario(browser, baseUrl, key, scenarioMeta, { screenshotDir, label }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(60000)

  const result: Record<string, any> = {
    scenario: key,
    name: SCENARIOS[key].name,
    rows: SCENARIOS[key].rows,
    cols: SCENARIOS[key].cols,
    dataBuildMs: scenarioMeta.buildMs,
    status: 'ok',
    error: null,
  }

  try {
    await page.goto(`${baseUrl}/bench-harness.html`, { waitUntil: 'networkidle' })
    await page.waitForSelector('#workspace:not([hidden])', { timeout: 15000 })

    // Fetch synthetic dataset in browser and measure load + initial render + TTI
    const loadMetrics = await page.evaluate(async (scenarioKey) => {
      const { S } = window.__BOUNDLESS__.stateMod
      const res = await fetch(`/bench-doc.json?scenario=${scenarioKey}`)
      const tParse0 = performance.now()
      const doc = await res.json()
      const parseMs = performance.now() - tParse0

      window.__BENCH_LONGTASKS__.length = 0
      const heapBefore = performance.memory?.usedJSHeapSize || 0

      // Swap workspace in memory (skipping IndexedDB write for pure engine measurement)
      const tRender0 = performance.now()
      S.doc = doc
      S.base = doc
      S.pageId = doc.home
      S.peekId = null
      S.expanded = null
      S.cell = null
      S.rows.clear()
      S.render('reset')
      const renderSyncMs = performance.now() - tRender0

      // Wait 2 rAF frames to capture actual paint / TTI
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const ttiMs = performance.now() - tRender0

      const domNodes = document.querySelectorAll('*').length
      const dbCells = document.querySelectorAll('.db-cell').length
      const dbRows = document.querySelectorAll('.db-row').length
      const heapAfter = performance.memory?.usedJSHeapSize || 0
      const longTasksInitial = window.__BENCH_LONGTASKS__.length

      return {
        parseMs: +parseMs.toFixed(2),
        renderSyncMs: +renderSyncMs.toFixed(2),
        ttiMs: +ttiMs.toFixed(2),
        domNodes,
        dbRows,
        dbCells,
        heapBeforeMB: +(heapBefore / 1048576).toFixed(2),
        heapAfterMB: +(heapAfter / 1048576).toFixed(2),
        longTasksInitial,
      }
    }, key)

    Object.assign(result, loadMetrics)

    if (screenshotDir && (key === 'daily' || key === 'medium')) {
      fs.mkdirSync(screenshotDir, { recursive: true })
      await page.screenshot({ path: path.join(screenshotDir, `${label}-${key}.png`) })
    }

    // Benchmark Query (filter, sort, search), Formula recalc, Scroll FPS, Cell Edit latency
    const opMetrics = await page.evaluate(async (rowCount) => {
      const { S } = window.__BOUNDLESS__.stateMod
      const { query, setCell, column, cell } = window.__BOUNDLESS__.modelMod
      const db = S.doc.dbs.bench_main_db
      const block = S.doc.pages[S.doc.home].blocks[0]
      const view = block.views[0]

      const measure = (fn) => {
        const t0 = performance.now()
        const out = fn()
        return { ms: +(performance.now() - t0).toFixed(2), out }
      }

      // 1. Filter (status == '进行中' AND qty >= 10)
      const filterView = {
        ...view,
        logic: 'and',
        filters: [
          { col: 'c_status', op: 'eq', value: '进行中' },
          { col: 'c_qty', op: 'gte', value: '10' },
        ],
      }
      const filterRes = measure(() => query(S.doc, db, filterView, ''))

      // 2. Multi-field Sort (status asc, qty desc)
      const sortView = {
        ...view,
        sorts: [
          { col: 'c_status', desc: false },
          { col: 'c_qty', desc: true },
        ],
      }
      const sortRes = measure(() => query(S.doc, db, sortView, ''))

      // 3. Full-text Search
      const searchRes = measure(() => query(S.doc, db, view, '双向虚拟滚动'))

      // 4. Formula recalculation across 500 records (or all if < 500)
      const formulaCol = column(db, 'c_score_f') || column(db, 'c_total')
      const sampleCount = Math.min(rowCount, 1000)
      const formulaRes = measure(() => {
        let sum = 0
        for (let i = 0; i < sampleCount; i++) {
          const p = S.doc.pages[db.order[i]]
          const v = cell(S.doc, p, formulaCol)
          if (typeof v === 'number') sum += v
        }
        return sum
      })

      // 5. Filter + Render end-to-end (apply filter into view and redraw)
      const tFilterRender0 = performance.now()
      view.filters = filterView.filters
      S.redrawRows(S.context(block.id))
      await new Promise((r) => requestAnimationFrame(r))
      const filterRenderMs = +(performance.now() - tFilterRender0).toFixed(2)
      view.filters = []
      S.redrawRows(S.context(block.id))
      await new Promise((r) => requestAnimationFrame(r))

      // 6. Fast vertical scroll FPS + jank ratio
      const scroller = document.querySelector('.db-vscroll') || document.querySelector('#scroll')
      const canvas = document.querySelector('.db-canvas')
      const frames = []
      const scrollSteps = 30
      const maxScroll = Math.max(200, scroller.scrollHeight - scroller.clientHeight)
      let prevTs = performance.now()
      for (let step = 1; step <= scrollSteps; step++) {
        scroller.scrollTop = Math.round((maxScroll * step) / scrollSteps)
        if (canvas && step % 3 === 0) {
          canvas.scrollLeft = Math.round(((canvas.scrollWidth - canvas.clientWidth) * (step % 10)) / 10)
        }
        await new Promise((r) => requestAnimationFrame(r))
        const now = performance.now()
        frames.push(now - prevTs)
        prevTs = now
      }
      scroller.scrollTop = 0
      if (canvas) canvas.scrollLeft = 0
      await new Promise((r) => requestAnimationFrame(r))

      const avgFrameMs = frames.reduce((a, b) => a + b, 0) / frames.length
      const scrollFps = +Math.min(60, 1000 / Math.max(1, avgFrameMs)).toFixed(1)
      const jankFrames = frames.filter((dt) => dt > 20).length // >20ms drops below 50fps
      const jankRatioPct = +((jankFrames / frames.length) * 100).toFixed(1)

      // Time change/undo bookkeeping + synchronous UI separately from frame latency.
      // There is no server here. Suppress the debounce callback after each edit.
      const qtyCol = column(db, 'c_qty')
      const editTimes = [], editSyncTimes = []
      const sync = new window.__BOUNDLESS__.Sync()
      sync.info = { roles: {}, records: {} }
      for (let i = 0; i < 30; i++) {
        const p = S.doc.pages[db.order[i % 10]]
        const hint = { type:'db', db:db.id, kind:'cell', rows:[p], colId:qtyCol.id, delta:true }
        const t0 = performance.now()
        sync.change('bench', () => setCell(S.doc,p,qtyCol,100+i), hint, p)
        editSyncTimes.push(performance.now()-t0)
        clearTimeout(sync.timer)
        sync.timer = 0
        await new Promise((r) => requestAnimationFrame(r))
        editTimes.push(performance.now()-t0)
      }
      if (sync.undoStack.length !== editTimes.length || sync.fullCheck || sync.affected.size !== 10)
        throw Error('Unexpected undo history or full-workspace fallback')
      const serializeMs = rowCount <= 50000 ? measure(() => JSON.stringify(S.doc).length).ms : null

      const heapEnd = performance.memory?.usedJSHeapSize || 0
      const domNodesEnd = document.querySelectorAll('*').length
      const longTasksTotal = window.__BENCH_LONGTASKS__.length

      return {
        filterQueryMs: filterRes.ms,
        filterMatches: filterRes.out.length,
        sortQueryMs: sortRes.ms,
        searchQueryMs: searchRes.ms,
        searchMatches: searchRes.out.length,
        formulaSampleCount: sampleCount,
        formulaRecalcMs: formulaRes.ms,
        filterRenderMs,
        scrollFps,
        jankRatioPct,
        editTimes,
        serializeMs,
        editSyncTimes,
        heapEndMB: +(heapEnd / 1048576).toFixed(2),
        domNodesEnd,
        longTasksTotal,
      }
    }, SCENARIOS[key].rows)

    result.filterQueryMs = opMetrics.filterQueryMs
    result.filterMatches = opMetrics.filterMatches
    result.sortQueryMs = opMetrics.sortQueryMs
    result.searchQueryMs = opMetrics.searchQueryMs
    result.searchMatches = opMetrics.searchMatches
    result.formulaSampleCount = opMetrics.formulaSampleCount
    result.formulaRecalcMs = opMetrics.formulaRecalcMs
    result.filterRenderMs = opMetrics.filterRenderMs
    result.scrollFps = opMetrics.scrollFps
    result.jankRatioPct = opMetrics.jankRatioPct
    result.editP50Ms = percentile(opMetrics.editTimes, 50)
    result.editP95Ms = percentile(opMetrics.editTimes, 95)
    result.editSyncP95Ms = percentile(opMetrics.editSyncTimes, 95)
    result.serializeMs = opMetrics.serializeMs
    result.heapEndMB = opMetrics.heapEndMB
    result.heapDeltaMB = +(opMetrics.heapEndMB - result.heapAfterMB).toFixed(2)
    result.domNodesEnd = opMetrics.domNodesEnd
    result.longTasksTotal = opMetrics.longTasksTotal
  } catch (err) {
    result.status = 'failed'
    result.error = err.message
  } finally {
    await context.close()
  }

  return result
}

async function main() {
  const args = process.argv.slice(2)
  const labelIdx = args.indexOf('--label')
  const label = labelIdx >= 0 ? args[labelIdx + 1] : 'run'
  const outIdx = args.indexOf('--out')
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null
  const shotIdx = args.indexOf('--screenshots')
  const screenshotDir = shotIdx >= 0 ? args[shotIdx + 1] : null
  const onlyIdx = args.indexOf('--scenarios')
  const keys = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : Object.keys(SCENARIOS)

  const datasets = new Map()
  for (const key of keys) {
    if (!SCENARIOS[key]) throw Error(`Unknown scenario: ${key}`)
    const { doc, meta } = generateWorkspace(SCENARIOS[key])
    datasets.set(key, { meta, json: JSON.stringify(doc) })
  }

  const { server, port } = await startStaticServer(datasets)
  const baseUrl = `http://127.0.0.1:${port}`
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--enable-precise-memory-info', '--disable-gpu-vsync'],
  })

  const results = []
  try {
    for (const key of keys) {
      process.stderr.write(`[bench:${label}] running ${key} (${SCENARIOS[key].rows}x${SCENARIOS[key].cols})...\n`)
      const r = await runScenario(browser, baseUrl, key, datasets.get(key).meta, { screenshotDir, label })
      results.push(r)
      process.stderr.write(`  -> status=${r.status} TTI=${r.ttiMs}ms DOM=${r.domNodes} filter=${r.filterQueryMs}ms sort=${r.sortQueryMs}ms search=${r.searchQueryMs}ms editP95=${r.editP95Ms}ms fps=${r.scrollFps}\n`)
    }
  } finally {
    await browser.close()
    server.close()
  }

  const report = {
    label,
    timestamp: new Date().toISOString(),
    machine: { platform: process.platform, arch: process.arch, node: process.version },
    results,
  }
  const text = JSON.stringify(report, null, 2)
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true })
    fs.writeFileSync(outFile, text)
  }
  console.log(text)
  if (results.some(r=>r.status !== 'ok')) process.exitCode=1
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
