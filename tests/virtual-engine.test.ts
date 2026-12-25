import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FenwickTree,
  AdaptiveVirtualizer,
  MAX_VIRTUAL_HEIGHT,
  computeScrollMapping,
  toLogicalScrollTop,
  toVisualTop,
  toScrollTopForLogical,
  computeColumnMetrics,
  computeVisibleColumns,
  estimateWrappedRowHeight,
  computeGridMetrics,
} from '../public/db-virtual.js'

test('FenwickTree prefix sums, O(log N) height updates and binary lifting across 100k rows', () => {
  const n = 100_000
  const tree = new FenwickTree()
  tree.resetUniform(n, 37)
  assert.equal(tree.length, n)
  assert.equal(tree.total, 3_700_000)
  assert.equal(tree.offsetOf(0), 0)
  assert.equal(tree.offsetOf(10), 370)
  assert.equal(tree.offsetOf(n - 1), (n - 1) * 37)
  assert.equal(tree.findIndexAt(0), 0)
  assert.equal(tree.findIndexAt(36), 0)
  assert.equal(tree.findIndexAt(37), 1)
  assert.equal(tree.findIndexAt(3_699_999), n - 1)

  // Dynamic height mutation on row 500
  const delta = tree.set(500, 120)
  assert.equal(delta, 83)
  assert.equal(tree.get(500), 120)
  assert.equal(tree.total, 3_700_083)
  assert.equal(tree.offsetOf(500), 500 * 37)
  assert.equal(tree.offsetOf(501), 500 * 37 + 120)
  assert.equal(tree.findIndexAt(500 * 37 + 119), 500)
  assert.equal(tree.findIndexAt(500 * 37 + 120), 501)
})

test('scroll height compression maps extreme >8M px heights accurately to the last row', () => {
  const realHeight = 15_000_000
  const vp = 800
  const mapping = computeScrollMapping(realHeight, vp)
  assert.equal(mapping.compressed, true)
  assert.equal(mapping.virtualHeight, MAX_VIRTUAL_HEIGHT)

  // Scrolling to bottom maps to bottom of real content
  const maxScroll = mapping.virtualHeight - vp
  const logicalBottom = toLogicalScrollTop(maxScroll, mapping)
  assert.ok(Math.abs(logicalBottom - (realHeight - vp)) < 2)

  // Round-trip scrollTopForLogical -> visualTop keeps target inside viewport
  const targetRowY = realHeight - 37
  const scrollTop = toScrollTopForLogical(targetRowY - vp + 37, vp, mapping)
  const visY = toVisualTop(targetRowY, scrollTop, mapping)
  assert.ok(visY >= scrollTop && visY <= scrollTop + vp)
})

test('AdaptiveVirtualizer expands overscan in scroll direction, anchors above-fold resizes and pins active rows', () => {
  const v = new AdaptiveVirtualizer(4, 12)
  v.resetUniform(2000, 40)

  const w0 = v.computeWindow(0, 400, 100, [1999])
  assert.equal(w0.anchorIndex, 0)
  assert.ok(w0.mountedIndices.includes(1999), 'pinned row outside viewport must remain mounted')

  // Simulate fast downward scroll (2000px in 100ms -> 20px/ms)
  const wFast = v.computeWindow(2000, 400, 200)
  assert.equal(wFast.anchorIndex, 50)
  assert.ok(wFast.endIndex >= 60 + 8, 'fast downward scroll should boost trailing overscan')

  // Updating height of a row above anchor returns positive scrollAdjust
  const above = v.updateHeight(10, 90, wFast.anchorIndex)
  assert.equal(above.delta, 50)
  assert.equal(above.scrollAdjust, 50)

  // Updating height of a row at or below anchor returns 0 scrollAdjust
  const below = v.updateHeight(55, 90, wFast.anchorIndex)
  assert.equal(below.delta, 50)
  assert.equal(below.scrollAdjust, 0)
})

test('ColumnMetrics and horizontal virtualization keep frozen columns & pinned editing column mounted', () => {
  const widths = Array.from({ length: 100 }, (_, i) => (i === 0 ? 260 : 140))
  const metrics = computeColumnMetrics(widths, 2, 42, 64)
  assert.equal(metrics.frozenCount, 2)
  assert.equal(metrics.lefts[0], 42)
  assert.equal(metrics.lefts[1], 302)
  assert.equal(metrics.frozenWidth, 442)

  const vis = computeVisibleColumns(metrics, 5000, 1200, 2, [95])
  assert.deepEqual(vis.frozenIndices, [0, 1])
  assert.ok(vis.mountedIndices.includes(0) && vis.mountedIndices.includes(1))
  assert.ok(vis.mountedIndices.includes(95), 'pinned editing column stays mounted')
  assert.ok(vis.mountedIndices.length < 25, 'only small viewport slice mounted out of 100 cols')
  assert.ok(estimateWrappedRowHeight(120, 180, 37) > 37)
})

test('computeGridMetrics packs responsive gallery columns across desktop, tablet & mobile widths', () => {
  const desktop = computeGridMetrics(1040, 236, 100_000, 12)
  assert.equal(desktop.colsPerRow, 4)
  assert.equal(desktop.rowCount, 25_000)
  assert.ok(desktop.cardWidth >= 236)

  const mobile = computeGridMetrics(350, 236, 15, 12)
  assert.equal(mobile.colsPerRow, 1)
  assert.equal(mobile.rowCount, 15)

  const empty = computeGridMetrics(1000, 236, 0, 12)
  assert.equal(empty.rowCount, 0)
})
