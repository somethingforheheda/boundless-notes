import test from 'node:test'
import assert from 'node:assert/strict'
import { SelectionModel, computeFillSeries } from '../public/db-interact.js'

test('SelectionModel handles single, Shift range, Ctrl/Cmd multi-area selections and safe post-filter clamping', () => {
  const sel = new SelectionModel()
  sel.selectSingle(2, 1)
  sel.extendTo(5, 3)
  assert.deepEqual(sel.primaryRange(), { top: 2, bottom: 5, left: 1, right: 3 })
  assert.equal(sel.contains(3, 2), true)
  assert.equal(sel.contains(1, 2), false)

  // Ctrl/Cmd adds second disjoint range
  sel.addRange(10, 0)
  sel.extendTo(12, 1)
  assert.equal(sel.ranges.length, 2)
  assert.equal(sel.contains(3, 2), true)
  assert.equal(sel.contains(11, 1), true)
  assert.equal(sel.allSelectedCells().length, 4 * 3 + 3 * 2)

  // Filter shrinks rows to 4 -> second range disappears cleanly, first range clamps to row 3
  sel.clampToBounds(4, 5)
  assert.equal(sel.ranges.length, 1)
  assert.deepEqual(sel.primaryRange(), { top: 2, bottom: 3, left: 1, right: 3 })

  // Filter leaves 0 rows -> clears safely
  sel.clampToBounds(0, 5)
  assert.equal(sel.ranges.length, 0)
  assert.equal(sel.active, null)
})

test('computeFillSeries infers numeric, leap-year/cross-month date, date-range, numbered text and cyclic series', () => {
  // Arithmetic numbers
  assert.deepEqual(computeFillSeries([10, 20], 3, 'number'), [30, 40, 50])
  assert.deepEqual(computeFillSeries([10, 20], 2, 'number', { reverse: true }), [0, -10])
  assert.deepEqual(computeFillSeries([5], 3, 'number'), [5, 5, 5])
  assert.deepEqual(computeFillSeries([5], 3, 'number', { forceStep: true }), [6, 7, 8])

  // Leap year & cross-month date progression
  assert.deepEqual(computeFillSeries(['2028-02-28'], 3, 'date'), ['2028-02-29', '2028-03-01', '2028-03-02'])
  // Weekly interval inferred from 2 dates
  assert.deepEqual(computeFillSeries(['2026-01-01', '2026-01-08'], 2, 'date'), ['2026-01-15', '2026-01-22'])
  // Date range object shifts both start & end
  assert.deepEqual(computeFillSeries([{ start: '2026-01-30', end: '2026-02-02' }], 2, 'date'), [
    { start: '2026-01-31', end: '2026-02-03' },
    { start: '2026-02-01', end: '2026-02-04' },
  ])

  // Numbered text with zero-padding
  assert.deepEqual(computeFillSeries(['阶段 01', '阶段 02'], 3, 'text'), ['阶段 03', '阶段 04', '阶段 05'])

  // Cyclic copy for tags/status
  assert.deepEqual(computeFillSeries(['进行中', '已完成'], 3, 'status'), ['进行中', '已完成', '进行中'])
})

test('SelectionModel.selectAll selects the entire grid and handles empty bounds', () => {
  const sel = new SelectionModel()
  sel.selectSingle(2, 1)
  sel.selectAll(4, 3)
  assert.deepEqual(sel.anchor, { row: 0, col: 0 })
  assert.deepEqual(sel.active, { row: 2, col: 1 })
  assert.deepEqual(sel.ranges, [{ top: 0, bottom: 3, left: 0, right: 2 }])
  assert.equal(sel.allSelectedCells().length, 12)
  assert.equal(sel.contains(3, 2), true)

  sel.selectAll(0, 3)
  assert.equal(sel.ranges.length, 0)
  assert.equal(sel.active, null)
})
