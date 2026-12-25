import test from 'node:test'
import assert from 'node:assert/strict'
import {spanIndex,rectangle,mergeCells,unmergeCells,transformAxis,colorCells,includeSpans} from '../public/cells.js'
const fixture=(): any=>({cells:[['头','b','c'],['1','2','3'],['4','5','6']],widths:[100,200,180]})
test('merge uses top left content, expands partial selections and restores editable cells',()=>{
  const t=fixture()
  mergeCells(t,rectangle(1,1,0,0))
  assert.deepEqual(t.cells,[['头','','c'],['','','3'],['4','5','6']])
  assert.equal(spanIndex(t).size,4)
  assert.deepEqual(includeSpans(t,rectangle(1,1,2,2)),rectangle(0,0,2,2))
  unmergeCells(t,rectangle(0,1))
  assert.equal(spanIndex(t).size,0)
  assert.equal(t.cells[0][0],'头')
})
test('axis edits preserve styles, anchor text and column widths',()=>{
  const t=fixture()
  mergeCells(t,rectangle(0,0,1,1))
  colorCells(t,rectangle(0,0,1,1),'blue',true)
  transformAxis(t,'col','insert',1)
  assert.equal(spanIndex(t).size,6)
  assert.equal(t.cellColors['1:2'].bg,'blue')
  assert.deepEqual(t.widths,[100,100,200,180])
  transformAxis(t,'row','delete',0)
  assert.equal(t.cells[0][0],'头')
  assert.equal(spanIndex(t).size,3)
  transformAxis(t,'col','move',0,3)
  assert.equal(t.cells[0][1],'头')
  assert.equal(t.cellColors['0:1'].bg,'blue')
  assert.deepEqual(t.widths,[180,100,100,200])
  assert.equal(spanIndex(t).size,3)
  transformAxis(t,'col','delete',1)
  assert.equal(t.cells[0][1],'头')
  transformAxis(t,'row','insert',1,0)
  assert.deepEqual(t.cells[0],t.cells[1])
})
test('malformed or overlapping table ranges never render',()=>{
  const t=fixture()
  t.merges=[rectangle(0,1,1,2),rectangle(0,0,1,1)]
  assert.throws(()=>spanIndex(t))
  t.merges=[rectangle(0,0,1234567,99999)]
  assert.throws(()=>spanIndex(t))
})
