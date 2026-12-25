import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { choiceItems, matchChoices, pickerPosition } from '../public/picker.js'

test('choice normalization keeps numbers, labels, flags and explicit blank choices', () => {
  const choices = choiceItems([[0, '不公开', { icon: 'lock' }], ['', '指定日期'], 'one', [4, '可编辑']])
  assert.deepEqual(
    choices.map((x) => x.value),
    ['0', '', 'one', '4'],
  )
  assert.equal(choices[0].meta.icon, 'lock')
  assert.equal(choices[2].text, 'one')
  assert.equal(matchChoices(choices, '', 0).length, 4)
})

test('member search includes groups and aliases but never matches private IDs', () => {
  const data = choiceItems([
    ['', '选择人员', { placeholder: true }],
    ['private_id', '林夏', { keywords: 'lin.xia', group: '成员' }],
    ['private_id_b', 'Ｃａｆé', { description: '访客' }],
    ['members', '全体成员', { group: '工作区' }],
  ])
  assert.deepEqual(
    matchChoices(data, '', 0).map((x) => x.index),
    [1, 2, 3],
  )
  assert.deepEqual(
    matchChoices(data, '', 1).map((x) => x.index),
    [0, 1, 2, 3],
  )
  assert.equal(matchChoices(data, ' LIn 成员', 0)[0].text, '林夏')
  assert.equal(matchChoices(data, '访客 cafe', 1)[0].value, 'private_id_b')
  assert.deepEqual(matchChoices(data, 'private_id', 1), [])
  assert.deepEqual(matchChoices(data, '选择人员', 1), [])
  assert.deepEqual(
    matchChoices(data, '工作区', 1).map((x) => x.value),
    ['members'],
  )
})

test('large relation filtering does not mutate source order or selection', () => {
  const data = choiceItems(Array.from({ length: 10000 }, (_, i) => ['id-' + i, '记录 ' + i]))
  assert.deepEqual(
    matchChoices(data, '记录 9999', 4).map((x) => x.index),
    [9999],
  )
  assert.equal(matchChoices(data, '', 4)[4].value, 'id-4')
})

test('placement flips above bottom edges, fits the viewport and retains alignment', () => {
  const view = { left: 0, top: 0, width: 1150, height: 780 }
  const field = { left: 889, right: 1039, width: 150, top: 651, bottom: 684 }
  const p = pickerPosition(field, view, 296, 248)
  assert.equal(p.above, true)
  assert.equal(p.left, 743)
  assert.equal(p.top, 397)
  assert.equal(pickerPosition(field, view, 296, 34, true).above, true)
  const top = pickerPosition({ ...field, top: 7, bottom: 40, left: 20, right: 170 }, view, 260, 296)
  assert.equal(top.above, false)
  assert.equal(top.left, 20)
  assert.equal(top.top, 46)
})

test('placement respects visual viewport offsets with zoom and keyboard', () => {
  for (const width of [230, 320, 390, 680, 800, 1100])
    for (const height of [90, 240, 700]) {
      const view = { left: 14, top: 45, width, height }
      for (const y of [45, 51, height / 2 + 45, height + 12]) {
        const r = { left: width - 85, width: 150, right: width + 65, top: y, bottom: y + 33 }
        const p = pickerPosition(r, view, 450, 360)
        assert.ok(p.left >= view.left + 9 && p.left + p.width <= width + view.left - 9)
        assert.ok(p.top >= view.top + 9 && p.top + Math.min(p.maxHeight, 360) <= height + view.top - 9)
      }
    }
})

test('the permission selector aligns with the edge of its own dialog on a wide screen', () => {
  const view = { left: 0, top: 0, width: 1664, height: 989 }
  const modal = { left: 555, width: 555 }
  const r = { left: 926, right: 1036, width: 110, top: 276, bottom: 311 }
  const p = pickerPosition(r, view, 294, 240, undefined, modal)
  assert.equal(p.left + p.width, r.right)
  assert.ok(p.left >= modal.left && p.left + p.width <= modal.left + modal.width)
})

test('all editable app select menus go through the shared picker', () => {
  for (const folder of ['web', 'public', 'client']) {
    for (const file of readdirSync(new URL('../' + folder + '/', import.meta.url))) {
      if (!/\.(?:js|ts|html)$/.test(file)) continue
      const code = readFileSync(new URL('../' + folder + '/' + file, import.meta.url), 'utf8')
      assert.doesNotMatch(code, /<select\b|(?:createElement|h)\(\s*['"]select['"]\s*[,)]/i, file)
    }
  }
})
