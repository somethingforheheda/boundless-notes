// Two independent browsers, real loopback ASGI, WebSocket sync and a disposable SQLite store.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import net from 'node:net'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const probe = net.createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://127.0.0.1:' + port
const service = spawn('python3', ['lab/qa_team.py', '--port', String(port)], {
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exited = once(service, 'exit')
let browser
try {
  await Promise.race([
    once(service.stdout, 'data'),
    exited.then(() => {
      throw Error('fixture stopped early')
    }),
  ])
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const errors = []
  async function open(username) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(6500)
    page.on('pageerror', (e) => errors.push(e.message))
    const post = async (action, data = {}) => {
      const response = await context.request.post(origin + '/api/team', {
        headers: { Origin: origin, 'X-Boundless': '1' },
        data: { action, ...data },
      })
      assert.equal(response.status(), 200, action + ' ' + response.status())
      return response.json()
    }
    await post('login', { username, password: 'boundless-sample' })
    return { page, post }
  }
  const a = await open('sample'),
    b = await open('chen')
  const target = (await b.post('sync')).user.id
  await a.post('grant', { page: 'library', target, role: 4 })
  const doc = (await a.post('sync')).doc
  const id = doc.dbs[doc.pages.library.blocks.find((x) => x.type === 'database').db].order[0]
  const initial = doc.pages[id].title
  const selector = '.db-row[data-row="' + id + '"]'
  const title = selector + ' [data-col="title"]'
  const source = selector + ' [data-col="source"]'
  const input = '#pop .cell-input'
  const newTitle = 'Shared edit V3',
    newUrl = 'https://example.com/edited'
  const waitText = (page, sel, text) =>
    page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text])
  async function edit(page, sel, value) {
    await page.locator(sel).press('F2')
    await page.locator(input).fill(value)
  }
  async function commit(page, key) {
    const received = page.waitForResponse(
      (r) => r.url() === origin + '/api/team' && r.request().postDataJSON()?.action === 'commit',
    )
    await page.keyboard.press(key)
    const res = await received
    assert.equal(res.status(), 200)
    assert.deepEqual(Object.keys(res.request().postDataJSON().delta.pages), [id])
  }
  for (const { page } of [a, b]) {
    await page.goto(origin + '/#/library')
    await page.waitForSelector(title)
  }
  // Keep a draft while the peer edits another column on the very same row.
  await edit(a.page, title, newTitle)
  await edit(b.page, source, newUrl)
  await commit(b.page, 'Enter')
  await waitText(a.page, source, 'example.com')
  assert.equal(await a.page.locator(input).inputValue(), newTitle)
  const start = performance.now()
  await commit(a.page, 'Enter')
  await waitText(b.page, title, newTitle)
  console.log(
    'Enter to peer visibility on loopback, including debounce (ms)',
    Math.round(performance.now() - start),
  )
  await commit(a.page, 'Control+z')
  await waitText(b.page, title, initial)
  await commit(a.page, 'Control+Shift+z')
  await waitText(b.page, title, newTitle)
  await b.page.reload()
  await waitText(b.page, title, newTitle)
  await waitText(b.page, source, 'example.com')
  // Editing the same cell must require a choice, including an in-place title update.
  await edit(a.page, title, 'unsaved draft')
  await edit(b.page, title, 'peer title')
  await commit(b.page, 'Enter')
  await waitText(a.page, title, 'peer title')
  await a.page.keyboard.press('Enter')
  await a.page.waitForSelector('#dialog .modal-foot')
  assert.match(await a.page.locator('#dialog').textContent(), /unsaved draft/)
  await a.page.locator('#dialog .modal-foot .border').click()
  const final = (await b.post('sync')).doc.pages[id]
  assert.equal(final.title, 'peer title')
  assert.equal(final.props.source, newUrl)
  assert.deepEqual(errors, [])
  console.log('PASS team: independent sessions, same-row edits, undo/redo, peer refresh, persisted data')

  // Full database + AI pane. A mounted last row can still be outside the screen.
  const page = a.page
  await page.setViewportSize({ width: 1480, height: 880 })
  const rows = Array.from({ length: 120 }, (_, i) => ['Row ' + (i + 1), i + 1, 10, '进行中'].join(','))
  rows.splice(119, 0, 'Untitled,,,未开始')
  const csv = ['任务,数量,单价,状态', ...rows].join('\n')
  await page.locator('#bar [aria-label="更多操作"]').click()
  await page
    .locator('#pop .item')
    .filter({ hasText: /^导入$/ })
    .click()
  const choosing = page.waitForEvent('filechooser')
  await page.getByText('CSV / TSV', { exact: true }).click()
  await (await choosing).setFiles({ name: 'Viewport.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.locator('.csv-fields [role=combobox]').nth(3).click()
  await page.getByRole('option', { name: '状态', exact: true }).click()
  await page.locator('#dialog .modal-foot .primary').click()
  await waitText(page, '.page-title', 'Viewport')
  await page.locator('.bl-floating-ai').click()
  await page.waitForSelector('.bl-pane')
  await page.waitForTimeout(600)
  await page.locator('.db-vhead .head-name').filter({ hasText: '数量' }).click()
  await page.locator('#pop .submenu-trigger').filter({ hasText: '计算' }).hover()
  await page
    .locator('#pop .submenu-pop .item')
    .filter({ hasText: /^求和$/ })
    .click()
  const total = '.db-vfooter .calc-cell.set .agg-value'
  await waitText(page, total, '7260')
  async function checkBounds(bottom = false) {
    const bounds = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s)?.getBoundingClientRect()
      const grid = rect('.full-vscroll'),
        foot = rect('.db-vfooter')
      const last = [...document.querySelectorAll('.db-vrow')].find((el) => el.textContent.includes('Row 120'))
      return {
        gap: rect('#scroll').right - grid.right,
        hidden: foot.bottom - innerHeight,
        left: rect('.calc-cell.set').left - rect('.head-cell[data-col-idx="1"]').left,
        last: last?.getBoundingClientRect().bottom,
        top: foot.top,
        outer: document.querySelector('#scroll').scrollTop,
      }
    })
    assert.ok(
      Math.abs(bounds.gap) < 2 && bounds.hidden <= 1 && Math.abs(bounds.left) < 1 && !bounds.outer,
      JSON.stringify(bounds),
    )
    if (bottom) assert.ok(bounds.last > 0 && bounds.last <= bounds.top, JSON.stringify(bounds))
  }
  await checkBounds()
  await edit(page, '.db-vrow:first-child [data-col-idx="1"]', '101')
  await page.keyboard.press('Enter')
  await waitText(page, total, '7360')
  await page.mouse.move(560, 500)
  await page.mouse.wheel(0, 12000)
  await page.waitForTimeout(600)
  await checkBounds(true)
  await page.setViewportSize({ width: 1340, height: 740 })
  await page.waitForTimeout(350)
  await page.mouse.wheel(0, 12000)
  await page.waitForTimeout(500)
  await checkBounds(true)
  await page.reload()
  await waitText(page, total, '7360')
  // Wait for the page entry transform before checking settled geometry.
  await page.waitForFunction(() => document.querySelector('.db-vfooter')?.getBoundingClientRect().bottom <= innerHeight)
  await checkBounds()
  assert.deepEqual(errors, [])
  console.log('PASS split view: sticky sum, updates, blank value, final row, resized viewport, reload')
} finally {
  try {
    await browser?.close()
  } finally {
    if (service.exitCode === null) service.kill('SIGINT')
    await exited
  }
}
