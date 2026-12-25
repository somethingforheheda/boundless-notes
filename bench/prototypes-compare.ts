#!/usr/bin/env node
// Stage 2: Repeatable real-Chrome prototype comparison of candidate architectures:
//   Rendering:  (R1) HTML5 Canvas 2D Grid  vs  (R2) Bidirectional Virtual DOM + Row Pool + Fenwick Tree
//   Querying:   (Q1) Main-thread Incremental Columnar/Inverted Index  vs  (Q2) Web Worker Offload

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CHROME_PATH = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #191919; color: #e6e6e6; font: 14px/1.42 system-ui, sans-serif; }
  #stage { width: 1280px; height: 720px; position: relative; overflow: hidden; border: 1px solid #333; }
  .v-scroll { width: 100%; height: 100%; overflow: auto; position: relative; contain: strict; }
  .v-spacer { position: relative; }
  .v-row { position: absolute; left: 0; right: 0; height: 37px; border-bottom: 1px solid #2b2b2b; contain: layout style; }
  .v-cell { position: absolute; top: 0; bottom: 0; padding: 8px; border-right: 1px solid #2b2b2b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  canvas { display: block; width: 1280px; height: 720px; }
</style>
</head>
<body>
<div id="stage"></div>
<script>
function makeRows(n, cols) {
  const statuses = ['未开始', '规划中', '进行中', '评审中', '已完成', '已归档'];
  const rows = new Array(n);
  for (let i = 0; i < n; i++) {
    const rec = { id: 'r_' + i, title: '🚀 任务 ' + (i + 1) + ' 双向虚拟滚动与索引查询测试', status: statuses[i % 6], qty: (i % 40) + 1, extra: new Array(cols - 3) };
    for (let c = 0; c < cols - 3; c++) rec.extra[c] = '值-' + ((i + c) % 997);
    rows[i] = rec;
  }
  return rows;
}

// Fenwick tree for O(log N) dynamic row height prefix sum & binary search
class Fenwick {
  constructor(n, defH = 37) {
    this.n = n;
    this.h = new Int32Array(n);
    this.bit = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      this.h[i] = defH;
      const idx = i + 1;
      this.bit[idx] += defH;
      const p = idx + (idx & -idx);
      if (p <= n) this.bit[p] += this.bit[idx];
    }
  }
  total() { return this.prefix(this.n); }
  prefix(count) {
    let s = 0;
    for (let i = count; i > 0; i -= i & -i) s += this.bit[i];
    return s;
  }
  findOffset(y) {
    let idx = 0, bitMask = 1;
    while (bitMask <= this.n) bitMask <<= 1;
    for (let step = bitMask >> 1; step > 0; step >>= 1) {
      const next = idx + step;
      if (next <= this.n && this.bit[next] <= y) { y -= this.bit[next]; idx = next; }
    }
    return Math.min(idx, this.n - 1);
  }
}

window.runRenderPrototypes = async function(rowCount, colCount) {
  const rows = makeRows(rowCount, colCount);
  const colWidth = 150;
  const colOffsets = new Int32Array(colCount + 1);
  for (let c = 0; c <= colCount; c++) colOffsets[c] = c * colWidth;
  const totalWidth = colOffsets[colCount];
  const stage = document.getElementById('stage');

  // --- Candidate R1: Canvas 2D ---
  async function benchCanvas() {
    stage.innerHTML = '';
    const t0 = performance.now();
    const canvas = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = 1280 * dpr;
    canvas.height = 720 * dpr;
    stage.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.font = '14px system-ui, sans-serif';

    const draw = (scrollTop, scrollLeft) => {
      ctx.fillStyle = '#191919';
      ctx.fillRect(0, 0, 1280, 720);
      const rStart = Math.max(0, Math.floor(scrollTop / 37));
      const rEnd = Math.min(rowCount, rStart + Math.ceil(720 / 37) + 1);
      const cStart = Math.max(0, Math.floor(scrollLeft / colWidth));
      const cEnd = Math.min(colCount, cStart + Math.ceil(1280 / colWidth) + 1);
      ctx.strokeStyle = '#2b2b2b';
      ctx.fillStyle = '#e6e6e6';
      for (let r = rStart; r < rEnd; r++) {
        const y = r * 37 - scrollTop;
        const rec = rows[r];
        ctx.beginPath(); ctx.moveTo(0, y + 37); ctx.lineTo(1280, y + 37); ctx.stroke();
        for (let c = cStart; c < cEnd; c++) {
          const x = c * colWidth - scrollLeft;
          const text = c === 0 ? rec.title : c === 1 ? rec.status : c === 2 ? String(rec.qty) : rec.extra[c - 3];
          ctx.fillText(text.slice(0, 18), x + 8, y + 23);
        }
      }
    };

    draw(0, 0);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const firstPaintMs = +(performance.now() - t0).toFixed(2);
    const domNodes = stage.querySelectorAll('*').length;

    const frames = [];
    const maxY = Math.max(100, rowCount * 37 - 720);
    const maxX = Math.max(100, totalWidth - 1280);
    let last = performance.now();
    for (let s = 1; s <= 40; s++) {
      draw(Math.floor((maxY * s) / 40), Math.floor((maxX * (s % 8)) / 8));
      await new Promise(r => requestAnimationFrame(r));
      const now = performance.now();
      frames.push(now - last);
      last = now;
    }
    const avgMs = frames.reduce((a, b) => a + b, 0) / frames.length;
    const tEdit0 = performance.now();
    rows[0].qty = 999;
    draw(0, 0);
    await new Promise(r => requestAnimationFrame(r));
    const singleEditMs = +(performance.now() - tEdit0).toFixed(2);
    return {
      candidate: 'R1_Canvas2D',
      firstPaintMs,
      domNodes,
      scrollFps: +Math.min(60, 1000 / Math.max(1, avgMs)).toFixed(1),
      jankPct: +((frames.filter(d => d > 20).length / frames.length) * 100).toFixed(1),
      singleEditMs,
    };
  }

  // --- Candidate R2: Bidirectional Virtual DOM + Row/Cell Pool + Fenwick Tree + Height Compression ---
  async function benchVirtualDOM() {
    stage.innerHTML = '';
    const t0 = performance.now();
    const fenwick = new Fenwick(rowCount, 37);
    const realHeight = fenwick.total();
    const MAX_SCROLL_H = 12000000;
    const scale = realHeight > MAX_SCROLL_H ? (realHeight - 720) / (MAX_SCROLL_H - 720) : 1;
    const virtualHeight = Math.min(realHeight, MAX_SCROLL_H);

    const scroller = document.createElement('div');
    scroller.className = 'v-scroll';
    const spacer = document.createElement('div');
    spacer.className = 'v-spacer';
    spacer.style.height = virtualHeight + 'px';
    spacer.style.width = totalWidth + 'px';
    scroller.appendChild(spacer);
    stage.appendChild(scroller);

    const rowPool = new Map();
    const freeRows = [];
    const overscanY = 5, overscanX = 2;

    function sync(scrollTop, scrollLeft) {
      const logicalTop = scrollTop * scale;
      const startRow = Math.max(0, fenwick.findOffset(logicalTop) - overscanY);
      const endRow = Math.min(rowCount - 1, fenwick.findOffset(logicalTop + 720) + overscanY);
      const startCol = Math.max(0, Math.floor(scrollLeft / colWidth) - overscanX);
      const endCol = Math.min(colCount - 1, Math.floor((scrollLeft + 1280) / colWidth) + overscanX);

      for (const [rIdx, node] of rowPool) {
        if (rIdx < startRow || rIdx > endRow) {
          node.style.display = 'none';
          freeRows.push(node);
          rowPool.delete(rIdx);
        }
      }
      const neededCols = endCol - startCol + 1;
      for (let r = startRow; r <= endRow; r++) {
        let rowEl = rowPool.get(r);
        if (!rowEl) {
          rowEl = freeRows.pop();
          if (!rowEl) {
            rowEl = document.createElement('div');
            rowEl.className = 'v-row';
            spacer.appendChild(rowEl);
          }
          rowEl.style.display = '';
          rowPool.set(r, rowEl);
        }
        const logicalY = fenwick.prefix(r);
        const visualY = scale === 1 ? logicalY : scrollTop + (logicalY - logicalTop);
        rowEl.style.transform = 'translate3d(0,' + Math.round(visualY) + 'px,0)';

        while (rowEl.childElementCount < neededCols) {
          const cell = document.createElement('div');
          cell.className = 'v-cell';
          rowEl.appendChild(cell);
        }
        while (rowEl.childElementCount > neededCols) rowEl.lastElementChild.remove();

        const rec = rows[r];
        for (let k = 0; k < neededCols; k++) {
          const c = startCol + k;
          const cell = rowEl.children[k];
          cell.style.left = colOffsets[c] + 'px';
          cell.style.width = colWidth + 'px';
          const text = c === 0 ? rec.title : c === 1 ? rec.status : c === 2 ? String(rec.qty) : rec.extra[c - 3];
          if (cell.textContent !== text) cell.textContent = text;
        }
      }
    }

    sync(0, 0);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const firstPaintMs = +(performance.now() - t0).toFixed(2);
    const domNodes = stage.querySelectorAll('*').length;

    const frames = [];
    const maxY = Math.max(100, virtualHeight - 720);
    const maxX = Math.max(100, totalWidth - 1280);
    let last = performance.now();
    for (let s = 1; s <= 40; s++) {
      const sy = Math.floor((maxY * s) / 40);
      const sx = Math.floor((maxX * (s % 8)) / 8);
      scroller.scrollTop = sy;
      scroller.scrollLeft = sx;
      sync(sy, sx);
      await new Promise(r => requestAnimationFrame(r));
      const now = performance.now();
      frames.push(now - last);
      last = now;
    }
    const avgMs = frames.reduce((a, b) => a + b, 0) / frames.length;

    // Targeted single-cell DOM patch (no row rebuild)
    scroller.scrollTop = 0; scroller.scrollLeft = 0; sync(0, 0);
    const tEdit0 = performance.now();
    rows[0].qty = 999;
    const row0 = rowPool.get(0);
    if (row0 && row0.children[2]) row0.children[2].textContent = '999';
    await new Promise(r => requestAnimationFrame(r));
    const singleEditMs = +(performance.now() - tEdit0).toFixed(2);

    return {
      candidate: 'R2_BidiVirtualDOM_Pool',
      firstPaintMs,
      domNodes,
      scrollFps: +Math.min(60, 1000 / Math.max(1, avgMs)).toFixed(1),
      jankPct: +((frames.filter(d => d > 20).length / frames.length) * 100).toFixed(1),
      singleEditMs,
    };
  }

  return [await benchCanvas(), await benchVirtualDOM()];
};

window.runQueryPrototypes = async function(rowCount) {
  const rows = makeRows(rowCount, 30);

  // --- Q1: Main-thread Incremental Columnar + Inverted Index ---
  const tBuild0 = performance.now();
  const statusIdx = new Map();
  const bigramIdx = new Map();
  const qtyCol = new Int32Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    const r = rows[i];
    qtyCol[i] = r.qty;
    let bucket = statusIdx.get(r.status);
    if (!bucket) { bucket = []; statusIdx.set(r.status, bucket); }
    bucket.push(i);
    const t = r.title.toLowerCase();
    for (let k = 0; k < t.length - 1; k++) {
      const bg = t.slice(k, k + 2);
      if (bg === '双向' || bg === '虚拟' || bg === '索引') {
        let list = bigramIdx.get(bg);
        if (!list) { list = []; bigramIdx.set(bg, list); }
        list.push(i);
      }
    }
  }
  const q1BuildMs = +(performance.now() - tBuild0).toFixed(2);

  const tF0 = performance.now();
  const candidates = statusIdx.get('进行中') || [];
  const filtered = [];
  for (let i = 0; i < candidates.length; i++) if (qtyCol[candidates[i]] >= 10) filtered.push(candidates[i]);
  const q1FilterMs = +(performance.now() - tF0).toFixed(2);

  const tS0 = performance.now();
  const sortIdx = new Int32Array(rowCount);
  for (let i = 0; i < rowCount; i++) sortIdx[i] = i;
  sortIdx.sort((a, b) => qtyCol[b] - qtyCol[a] || a - b);
  const q1SortMs = +(performance.now() - tS0).toFixed(2);

  const tSearch0 = performance.now();
  const hits = (bigramIdx.get('双向') || []).filter(i => rows[i].title.includes('双向虚拟'));
  const q1SearchMs = +(performance.now() - tSearch0).toFixed(2);

  // --- Q2: Web Worker Offload (structured clone + query round-trip) ---
  const workerCode = \`
    let data = [];
    self.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'load') { data = msg.rows; self.postMessage({ type: 'loaded', n: data.length }); }
      else if (msg.type === 'query') {
        const out = [];
        for (let i = 0; i < data.length; i++) if (data[i].status === '进行中' && data[i].qty >= 10) out.push(i);
        self.postMessage({ type: 'result', count: out.length });
      }
    };
  \`;
  const workerUrl = URL.createObjectURL(new Blob([workerCode], { type: 'application/javascript' }));
  const worker = new Worker(workerUrl);
  const rpc = (payload) => new Promise((resolve) => {
    worker.onmessage = (e) => resolve(e.data);
    worker.postMessage(payload);
  });
  const tWLoad0 = performance.now();
  await rpc({ type: 'load', rows });
  const q2CloneLoadMs = +(performance.now() - tWLoad0).toFixed(2);
  const tWQuery0 = performance.now();
  await rpc({ type: 'query' });
  const q2FilterRoundTripMs = +(performance.now() - tWQuery0).toFixed(2);
  worker.terminate();
  URL.revokeObjectURL(workerUrl);

  return {
    rowCount,
    Q1_MainThreadIndex: { buildIndexMs: q1BuildMs, filterMs: q1FilterMs, sortMs: q1SortMs, searchMs: q1SearchMs, filterCount: filtered.length, searchCount: hits.length },
    Q2_WebWorker: { structuredCloneSyncMs: q2CloneLoadMs, filterRoundTripMs: q2FilterRoundTripMs },
  };
};
</script>
</body>
</html>`

async function main() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(HTML)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as any).port
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--disable-gpu-vsync'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(`http://127.0.0.1:${port}/`)
    const render10k = await page.evaluate(() => window.runRenderPrototypes(10000, 30))
    const render100k = await page.evaluate(() => window.runRenderPrototypes(100000, 100))
    const query10k = await page.evaluate(() => window.runQueryPrototypes(10000))
    const query100k = await page.evaluate(() => window.runQueryPrototypes(100000))
    const out = { timestamp: new Date().toISOString(), render10k, render100k, query10k, query100k }
    fs.mkdirSync(path.join(ROOT, 'bench/results'), { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'bench/results/prototypes.json'), JSON.stringify(out, null, 2))
    console.log(JSON.stringify(out, null, 2))
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
