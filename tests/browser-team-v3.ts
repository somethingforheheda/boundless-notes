// Two independent browsers, real loopback HTTP, WebSocket sync and a disposable SQLite store.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import net from 'node:net'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const probe = net.createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = (probe.address() as any).port
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://127.0.0.1:' + port
const service = spawn('python3', ['lab/qa_team.py', '--guided', '--port', String(port)], {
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
  async function open(username, options = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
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
      if (process.env.BOUNDLESS_TEAM_BIN) assert.equal(response.headers()['x-boundless-engine'], 'rust')
      return response.json()
    }
    await post('login', { username, password: 'boundless-sample' })
    return { page, post }
  }
  // Test the clipboard payload in isolation without touching the user's clipboard.
  {
    const { page } = await open('sample')
    try {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (value) => {
              window.copiedPrompt = value
            },
          },
        })
      })
      await page.goto(origin + '/#/desk')
      await page.locator('#scroll .block').first().waitFor({ state: 'attached' })
      await page.keyboard.press('Control+,')
      await page.locator('.bl-settings-nav').getByText('MCP 与连接', { exact: true }).click()
      const panel = page.locator('.bl-settings-inner')
      const setup = panel.locator('.mc-setup')
      await setup.waitFor()
      assert.equal(await setup.locator('[aria-pressed=true]').innerText(), '桌面端')
      assert.ok(!(await panel.innerText()).includes('/mcp'))
      assert.equal(await panel.locator('input[readonly]').count(), 0)
      for (const [width, mode] of [
        [1440, 'desktop'],
        [375, 'cli'],
        [375, 'desktop'],
      ]) {
        await page.setViewportSize({ width, height: 800 })
        await setup.locator('[data-mode=' + mode + ']').click()
        await page.evaluate(() => {
          window.copiedPrompt = ''
        })
        await setup.getByRole('button', { name: /复制配置提示词/ }).click()
        const text = await page.evaluate(() => window.copiedPrompt)
        assert.ok(text.includes(origin) && text.includes('workspace_info'))
        assert.ok(!text.includes(origin + '/mcp') && !text.includes('codex mcp add'))
        assert.equal(text.includes('--enable secret_auth_storage'), mode === 'desktop')
        assert.equal(await setup.locator('[aria-pressed=true]').getAttribute('data-mode'), mode)
        assert.ok(await setup.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      }
      const tokenButton = panel.getByText('创建个人令牌', { exact: true })
      assert.equal(await tokenButton.isVisible(), false)
      await panel.locator('.mc-advanced summary').click()
      assert.equal(await tokenButton.isVisible(), true)
      console.log('PASS desktop and CLI prompts on desktop and mobile, hidden endpoint and advanced tokens')
    } finally {
      await page.context().close()
    }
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

  // Use physical coordinates so the test hits the real backdrop, even if
  // the target behind it is clickable or Playwright would wait for it.
  async function hit(page, locator, touch = false) {
    const box = await locator.boundingBox()
    assert.ok(box)
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
  }
  for (const touch of [false, true]) {
    const { page: desk } = await open(
      'sample',
      touch ? { hasTouch: true, isMobile: true, viewport: { width: 430, height: 900 } } : {},
    )
    try {
      await desk.goto(origin + '/#/desk')
      const date = desk.locator('.record-list [data-tip="计划日期"]').first()
      const row = desk.locator('.record-list .card-name').nth(1)
      const menu = desk.locator('#bar [aria-label="更多操作"]')
      const act = (el) => (touch ? el.tap() : el.click())
      await date.waitFor()
      await act(date)
      await desk.locator('#pop .date-pop').waitFor()
      await act(desk.locator('#pop [aria-label="下个月"]'))
      await desk.locator('#pop .date-pop').waitFor()
      const target = touch ? menu : row
      await hit(desk, target, touch)
      await desk.locator('#pop:empty').waitFor({ state: 'attached' })
      assert.equal(await desk.locator('#peek>*').count(), 0)
      await act(target)
      if (!touch) {
        await desk.locator('#peek .peek-panel').waitFor()
        await hit(desk, desk.locator('#sidebar [aria-label="收起侧边栏"]'))
        assert.equal(await desk.locator('#workspace.closed').count(), 0)
        await desk.locator('#peek:empty').waitFor({ state: 'attached' })
        assert.equal(await desk.locator('#pop>*').count(), 0)
        await act(menu)
      }
      await desk.locator('#pop .popover').waitFor()
      await hit(desk, menu, touch)
      await desk.locator('#pop:empty').waitFor({ state: 'attached' })
      assert.equal(await desk.locator('[data-panel-lock]').count(), 0)
      if (touch) {
        const entries = desk.locator('#scroll .record-list')
        assert.equal(await entries.first().locator('.row-tools').isVisible(), false)
        const cdp = await desk.context().newCDPSession(desk)
        const hold = (type: any, point?: any) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: point ? [point] : [],
          })
        const start = await entries.first().locator('.card-name').boundingBox()
        const end = await entries.nth(1).boundingBox()
        const x = start.x + 12
        const id = await entries.first().getAttribute('data-row')
        await hold('touchStart', { x, y: start.y + start.height / 2 })
        await desk.locator('.record-list.hold-ready').waitFor()
        await hold('touchMove', { x, y: end.y + end.height - 7 })
        await desk.locator('.record-list.drop-after').waitFor()
        await hold('touchEnd')
        await desk.waitForFunction(
          (id) => (document.querySelectorAll('.record-list')[1] as any)?.dataset.row === id,
          id,
        )
        assert.equal(await desk.locator('#peek>*').count(), 0)
        console.log('PASS touch hold to reorder list with no visible handle')
      }
      console.log('PASS calendar, menu and outside click isolation', touch ? 'touch' : 'mouse')
    } finally {
      await desk.context().close()
    }
  }

  // A filtered list without a grouping property still accepts row drops.
  const { page: desk } = await open('sample')
  try {
    await desk.goto(origin + '/#/desk')
    const list = desk.locator('#scroll .record-list')
    const ids = () => list.evaluateAll((rows) => rows.map((r) => r.dataset.row))
    const handle = desk.locator('.b-database > .block-handle')
    await list.first().waitFor()
    const [first, second, third] = await ids()
    await desk.locator('.database .db-title').first().hover()
    await desk.waitForFunction(
      () => getComputedStyle(document.querySelector('.b-database > .block-handle')).opacity === '1',
    )
    await list.nth(1).locator('.card-name').hover()
    await desk.waitForFunction(
      () => getComputedStyle(document.querySelector('.b-database > .block-handle')).opacity === '0',
    )
    assert.ok(await handle.count())
    const tools = list.nth(1).locator('.row-tools')
    await tools.locator('.row-grip').hover()
    const geometry = await tools.evaluate((bar) => {
      const r = bar.parentElement.getBoundingClientRect()
      return [...bar.children].map((el) => {
        const b = el.getBoundingClientRect()
        return [b.x, Math.abs(b.y + b.height / 2 - r.y - r.height / 2)]
      })
    })
    assert.ok(geometry[0][0] < geometry[1][0] && geometry[1][0] < geometry[2][0])
    assert.ok(geometry.every(([, y]) => y <= 1))
    assert.equal(await tools.evaluate((el) => getComputedStyle(el).opacity), '1')
    await tools.locator('input').check()
    assert.equal(await list.nth(1).evaluate((el) => el.classList.contains('selected-row')), true)
    await tools.locator('input').uncheck()
    await tools.locator('.row-grip').click()
    await desk.locator('#pop [aria-label="在下方插入"]').waitFor()
    await desk.keyboard.press('Escape')
    async function move(from, to, after) {
      await list.nth(from).hover()
      const grip = list.nth(from).locator('.row-grip')
      await grip.hover()
      const g = await grip.boundingBox(),
        t = await list.nth(to).boundingBox()
      const x = g.x + g.width / 2
      const y = t.y + t.height * (after ? 0.75 : 0.25)
      await desk.mouse.down()
      await desk.mouse.move(x, y, { steps: 12 })
      await desk.mouse.move(x, y)
      await desk.waitForSelector('.record-list.' + (after ? 'drop-after' : 'drop-before'))
      const saved = desk.waitForResponse(
        (r) => r.url() === origin + '/api/team' && r.request().postDataJSON()?.action === 'commit',
      )
      await desk.mouse.up()
      assert.equal((await saved).status(), 200)
      await desk.reload()
      await list.first().waitFor()
    }
    await move(0, 2, true)
    assert.deepEqual(await ids(), [second, third, first])
    await move(2, 0, false)
    assert.deepEqual(await ids(), [first, second, third])
    await list.first().hover()
    await list.first().locator('.row-insert').click()
    await desk.locator('#peek .page-title').waitFor()
    assert.equal((await ids()).length, 4)
    assert.deepEqual(
      (await ids()).filter((_, i) => i !== 1),
      [first, second, third],
    )
    console.log('PASS list controls, gutter drag both directions, reload, insert below')
  } finally {
    await desk.context().close()
  }

  // Full database + AI pane. A mounted last row can still be outside the screen.
  const page = a.page
  await page.setViewportSize({ width: 1480, height: 880 })
  const rows = Array.from({ length: 120 }, (_, i) => ['Row ' + (i + 1), i + 1, 10, '进行中'].join(','))
  rows.splice(119, 0, 'Untitled,,,未开始')
  const csv = ['任务,数量,单价,状态', ...rows].join('\n')
  await page.locator('#bar [aria-label="更多操作"]').click()
  await page
    .locator('#pop .page-menu-actions .item')
    .filter({ hasText: /^导入$/ })
    .click()
  const choosing = page.waitForEvent('filechooser')
  await page.getByText('CSV / TSV', { exact: true }).click()
  await (await choosing).setFiles({ name: 'Viewport.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const fields = page.locator('.csv-fields [role=combobox]')
  await fields.nth(2).click()
  await page.locator('.pick-layer:not([inert])').waitFor()
  await hit(page, fields.nth(3))
  assert.equal(await fields.nth(2).getAttribute('aria-expanded'), 'false')
  assert.equal(await fields.nth(3).getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('#dialog .modal').count(), 1)
  console.log('PASS nested dropdown closes without forwarding the click')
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
  const total = '.db-vfooter .calc-cell[data-col-idx="1"] .agg-value'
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
        left: rect('.calc-cell[data-col-idx="1"]').left - rect('.head-cell[data-col-idx="1"]').left,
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
  const lastRow = page.locator('.db-vrow').filter({ hasText: 'Row 120' })
  await lastRow.locator('.row-name').hover()
  const lastTools = lastRow.locator('.row-tools')
  const rowId = await lastRow.getAttribute('data-row')
  const endGrip = lastTools.locator('.row-grip')
  await endGrip.hover()
  const controlXs = await lastTools.evaluate((el) => [...el.children].map((n) => n.getBoundingClientRect().x))
  assert.ok(controlXs[0] < controlXs[1] && controlXs[1] < controlXs[2])
  await lastTools.locator('input').check()
  assert.equal(await page.locator('.db-vrow.selected-row').getAttribute('data-row'), rowId)
  await lastTools.locator('input').uncheck()
  await endGrip.click()
  await page.locator('#pop [aria-label="在下方插入"]').waitFor()
  await page.keyboard.press('Escape')
  console.log('PASS virtual table shows ordered row controls on correct recycled record')
  await page.setViewportSize({ width: 1340, height: 740 })
  await page.waitForTimeout(350)
  // The previous last-row grip is now outside the resized viewport.
  await page.mouse.move(560, 500)
  await page.mouse.wheel(0, 12000)
  await page.waitForTimeout(500)
  await checkBounds(true)
  await page.reload()
  await waitText(page, total, '7360')
  // Wait for the page entry transform before checking settled geometry.
  await page.waitForFunction(
    () => document.querySelector('.db-vfooter')?.getBoundingClientRect().bottom <= innerHeight,
  )
  await checkBounds()
  assert.deepEqual(errors, [])
  console.log('PASS split view: sticky sum, updates, blank value, final row, resized viewport, reload')

  await page.goto(origin + '/#/desk')
  await page.reload()
  await page.locator('.bl-floating-ai').click()
  const prompt = page.locator('.bl-prompt')
  const png = readFileSync('public/apple-touch-icon.png').toString('base64')
  const files = page.locator('.bl-files .bl-file')
  const paste = async () => {
    await prompt.evaluate((el, png) => {
      const dt = new DataTransfer()
      dt.items.add(
        new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }),
      )
      dt.items.add(new File(['attachment text'], 'doc.txt', { type: 'text/plain' }))
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }))
    }, png)
    await page.waitForSelector('.bl-file:nth-child(2):not(.reading):not(.failed)')
  }
  const pending = []
  await page.route('**/api/ai', (route) => {
    if (route.request().postDataJSON()?.action !== 'generate') return route.fallback()
    pending.push(route)
  })
  async function send() {
    const sending = page.waitForRequest(
      (r) => r.url() === origin + '/api/ai' && r.postDataJSON()?.action === 'generate',
    )
    await prompt.press('Enter')
    await sending
    for (let i = 0; !pending.length && i < 100; i++) await page.waitForTimeout(10)
    const route = pending.shift()
    assert.ok(route)
    assert.equal(await files.count(), 0)
    assert.equal(await prompt.textContent(), '')
    return route
  }
  async function finish(route, packet) {
    await route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify(packet) + '\n' })
    await page.waitForSelector('.bl-submit')
  }
  await prompt.fill('read this')
  await paste()
  const first = await send()
  await waitText(page, '.bl-attached-names', 'image.png')
  assert.deepEqual(first.request().postDataJSON().images, ['data:image/png;base64,' + png])
  assert.match(first.request().postDataJSON().selected, /attachment text/)
  await finish(first, { error: 'Test interruption' })
  assert.equal(await files.count(), 2)
  assert.equal(await prompt.textContent(), 'read this')
  const retry = await send()
  assert.deepEqual(retry.request().postDataJSON().images, first.request().postDataJSON().images)
  const ok = { finished: { answer: 'OK', chat: '1'.repeat(24) } }
  await finish(retry, ok)
  await prompt.fill('text only')
  const second = await send()
  assert.deepEqual(second.request().postDataJSON().images, [])
  assert.equal(second.request().postDataJSON().selected, '')
  await finish(second, ok)
  await prompt.fill('cancel this')
  await paste()
  const stopped = await send()
  await page.locator('.bl-stop').click()
  await page.waitForSelector('.bl-submit')
  await stopped.abort().catch(() => {})
  assert.equal(await files.count(), 2)
  const late = await send()
  await prompt.fill('new draft')
  await finish(late, { error: 'late failure' })
  assert.equal(await files.count(), 0)
  assert.equal(await prompt.textContent(), 'new draft')
  await page.unroute('**/api/ai')
  assert.deepEqual(errors, [])
  console.log('PASS chat files: cleared in flight, retry, no resend, stop, newer draft')

  await page.reload()
  await page.locator('.bl-floating-ai').click()
  const current = page.locator('#scroll .blocks').first()
  const original = await current.textContent()
  await prompt.fill('把整个页面改成一个bug清单列表吧')
  await prompt.press('Enter')
  const card = page.locator('.bl-plan').last()
  await card.waitFor({ timeout: 15000 })
  assert.match(await card.innerText(), /重写整页正文/)
  assert.match(await card.innerText(), /版本历史/)
  assert.equal(await current.textContent(), original)
  await card.getByText('确认执行', { exact: true }).click()
  await waitText(page, '#scroll .blocks', '示例缺陷 A')
  assert.equal(await current.locator('.toggle-marker').count(), 0)
  assert.doesNotMatch(await current.innerText(), /常用页面/)
  await card.getByText('撤销修改', { exact: true }).click()
  await page.locator('#dialog .modal-foot .primary').click()
  await waitText(page, '#scroll .blocks', '常用页面')
  assert.equal(await current.textContent(), original)
  assert.deepEqual(errors, [])
  console.log('PASS chat rewrite: preview, confirm, editable blocks, history only, undo')
  await prompt.fill('在第一行插入文字')
  await prompt.press('Enter')
  const insertion = page.locator('.bl-plan').nth(1)
  await insertion.waitFor({ timeout: 15000 })
  assert.match(await insertion.innerText(), /在上方插入/)
  await insertion.getByText('确认执行', { exact: true }).click()
  await waitText(page, '#scroll .blocks', '新增第一行')
  assert.equal(await current.textContent(), '新增第一行' + original)
  assert.deepEqual(errors, [])
  console.log('PASS first line inserted without overwriting the old heading')

  await prompt.fill('一个简单的列表数据库就行 别搞那么多')
  await prompt.press('Enter')
  const combo = page.locator('.bl-plan').nth(2)
  await combo.waitFor({ timeout: 15000 })
  assert.match(await combo.innerText(), /新建数据库/)
  await waitText(page, '.bl-draft-list', '示例列表记录')
  assert.equal(await current.textContent(), '新增第一行' + original)
  await combo.getByText('确认执行', { exact: true }).click()
  await waitText(page, '#scroll .record-list', '示例列表记录')
  assert.equal(await current.locator('.toggle-marker').count(), 0)
  assert.doesNotMatch(await current.innerText(), /常用页面/)
  await page.reload()
  await waitText(page, '#scroll .record-list', '示例列表记录')
  assert.deepEqual(errors, [])
  console.log('PASS rewrite, inline list database and record in one proposal, approval and reload')

  // A folded block with nested text, an owned subpage, a page referenced
  // elsewhere and a linked database. Only the unreferenced subpage is trashed.
  const state = await a.post('sync')
  const hub = state.doc.pages.desk
  const bug = hub.blocks.find((b) => b.type === 'database' && !b.linked)
  assert.ok(bug)
  const child = (id) => ({
    id,
    parent: 'desk',
    title: id,
    props: {},
    created: Date.now(),
    updated: Date.now(),
    blocks: [{ id: id + 'body', type: 'text', html: 'inside' }],
  })
  const legacy = [
    { id: 'oldroot', type: 'toggle', closed: true, depth: 1, html: '改写前的内容' },
    { id: 'nested', type: 'toggle', closed: true, depth: 2, html: 'nested' },
    { id: 'deep', type: 'text', depth: 3, html: 'hidden grandchild' },
    { id: 'owned', type: 'page', page: 'sole', depth: 2, html: '' },
    { id: 'other', type: 'page', page: 'kept', depth: 2, html: '' },
    { ...doc.pages.desk.blocks.find((b) => b.linked), id: 'linked', depth: 2 },
  ]
  const tail = { id: 'sibling', type: 'text', html: 'next sibling' }
  hub.blocks = [bug, ...legacy, tail, { id: 'another', type: 'link', page: 'kept', html: '' }]
  await a.post('commit', {
    since: state.rev,
    versions: state.versions,
    access: state.access,
    label: 'fixture',
    delta: { pages: { desk: hub, sole: child('sole'), kept: child('kept') } },
  })
  await page.reload()
  const group = page.locator('#scroll .block[data-bid="oldroot"]')
  const pick = async (label) => {
    await group.hover()
    await group.locator('.grip').click()
    if (label.test('选择内容块')) await page.locator('#pop .block-menu input').fill('选择内容块')
    await page.locator('#pop .item').filter({ hasText: label }).click()
  }
  const saved = async (action) => {
    const result = page.waitForResponse(
      (r) => r.url() === origin + '/api/team' && r.request().postDataJSON()?.action === 'commit',
    )
    await action()
    const response = await result
    assert.equal(response.status(), 200)
    await page.waitForTimeout(250)
    return (await a.post('sync')).doc
  }
  const remove = async () => {
    assert.match(await page.locator('#dialog .modal-body').innerText(), /1 个子页面/)
    const latest = await saved(() => page.locator('#dialog .modal-foot .danger-fill').click())
    assert.deepEqual(
      latest.pages.desk.blocks.map((b) => b.id),
      [bug.id, tail.id, 'another'],
    )
    assert.ok(latest.pages.sole.trash)
    assert.ok(!latest.pages.kept.trash && !latest.dbs[legacy.at(-1).db].trash)
    assert.equal(latest.pages.kept.parent, null)
    await waitText(page, '#scroll .blocks', 'next sibling')
    assert.doesNotMatch(await current.innerText(), /hidden grandchild/)
  }
  await pick(/^删除区块$/)
  await remove()
  const undone = await saved(() => page.keyboard.press('Control+z'))
  assert.deepEqual(undone.pages.desk.blocks, hub.blocks)
  assert.ok(!undone.pages.sole.trash)
  assert.equal(undone.pages.kept.parent, 'desk')
  await pick(/^选择内容块$/)
  await page.keyboard.press('Delete')
  await remove()
  await page.reload()
  await waitText(page, '#scroll .blocks', 'next sibling')
  assert.equal(await group.count(), 0)
  await waitText(page, '#scroll .record-list', '示例列表记录')
  assert.equal(await current.locator('.record-list').count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS nested menu and keyboard delete, linked sources, last reference, undo, reload')

  const shared = await a.post('sync')
  const host = shared.doc.pages.desk
  const group2 = { id: 'sourcegroup', type: 'toggle', html: 'Source container', closed: true }
  host.blocks = [group2, { ...bug, depth: 1 }, tail]
  const mirror = child('mirror')
  mirror.parent = null
  mirror.blocks = [
    { ...bug, id: 'mirrorview', linked: true, views: bug.views.map((v) => ({ ...v, id: 'mirrorlist' })) },
  ]
  await a.post('commit', {
    since: shared.rev,
    versions: shared.versions,
    access: shared.access,
    label: 'fixture',
    delta: { pages: { desk: host, mirror } },
  })
  await page.reload()
  const holder = page.locator('#scroll .block[data-bid="sourcegroup"]')
  await holder.hover()
  await holder.locator('.grip').click()
  const after = await saved(() =>
    page
      .locator('#pop .item')
      .filter({ hasText: /^删除区块$/ })
      .click(),
  )
  assert.deepEqual(after.pages.desk.blocks, [tail])
  assert.ok(!after.dbs[bug.db].trash)
  const rid = after.dbs[bug.db].order[0]
  assert.ok(!after.pages[rid].trash)
  await page.goto(origin + '/#/mirror')
  await page.reload()
  await waitText(page, '#scroll .record-list', '示例列表记录')
  await page.locator('#scroll [aria-label="前往数据源"]').click()
  await page.locator('.expanded-doc .record-list .card-name').click()
  const recordTitle = page.locator('#peek .page-title')
  await recordTitle.waitFor()
  const updated = await saved(() => recordTitle.fill('链接页修改了原记录'))
  assert.equal(updated.pages[rid].title, '链接页修改了原记录')
  await page.reload()
  await waitText(page, '.expanded-doc .record-list', '链接页修改了原记录')
  assert.equal(await page.locator('.expanded-doc .database').getAttribute('data-db'), bug.db)
  assert.deepEqual(errors, [])
  console.log('PASS remove source group, open linked database, edit original record and reload')
} finally {
  try {
    await browser?.close()
  } finally {
    if (service.exitCode === null) service.kill('SIGINT')
    await exited
  }
}
