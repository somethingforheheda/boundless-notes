import test from 'node:test'
import assert from 'node:assert/strict'
import {recentTracker,moveRecent} from '../public/recents.js'

function setup(t){
  t.mock.timers.enable({apis:['setTimeout']})
  const pref={recent:['desk','weekly','jot','library']}
  let active
  const changes=[]
  const visit=recentTracker(pref,id=>id===active,(...args)=>changes.push(args))
  return {pref,changes,click(id){active=id;visit(id,true)},visit,leave(){active=null},tick:n=>t.mock.timers.tick(n)}
}

test('Recents stays in place for 3 seconds and promotes only the active row',t=>{
  const q=setup(t)
  q.click('jot')
  q.tick(2999)
  assert.deepEqual(q.pref.recent,['desk','weekly','jot','library'])
  assert.equal(q.changes.length,0)
  q.tick(1)
  assert.deepEqual(q.pref.recent,['jot','desk','weekly','library'])
  assert.deepEqual(q.changes,[['jot',true]])
})
test('rapid clicks and repeated clicks start a fresh dwell period',t=>{
  const q=setup(t)
  q.click('jot')
  q.tick(2400)
  q.click('weekly')
  q.tick(1200)
  q.click('weekly')
  q.tick(2999)
  assert.deepEqual(q.changes,[])
  q.tick(1)
  assert.deepEqual(q.pref.recent,['weekly','desk','jot','library'])
  assert.deepEqual(q.changes,[['weekly',true]])
})
test('top item, back navigation, removed page and unrelated navigation cancel a pending promotion',t=>{
  const q=setup(t)
  q.click('weekly')
  q.click('desk')
  q.tick(4000)
  q.click('jot')
  q.visit(null)
  q.tick(4000)
  q.click('weekly')
  q.leave()
  q.tick(4000)
  assert.deepEqual(q.changes,[])
  q.click('jot')
  q.visit('new')
  q.tick(5000)
  assert.deepEqual(q.changes,[['new',false]])
  assert.deepEqual(q.pref.recent,['new','desk','weekly','jot','library'])
})
test('non-Recents history remains unique and keeps up to 35 items',t=>{
  const q=setup(t)
  for(let i=0;i<48;i++)q.visit(String(i))
  q.click('14')
  q.tick(3000)
  assert.equal(q.pref.recent.length,35)
  assert.equal(new Set(q.pref.recent).size,35)
  assert.deepEqual(q.pref.recent.slice(0,3),['14','47','46'])
})
test('the selected row and only displaced siblings animate, preserving scroll and focus',t=>{
  const saved={document:globalThis.document,matchMedia:globalThis.matchMedia}
  t.after(()=>{for(const [k,v] of Object.entries(saved))if(v===undefined)delete globalThis[k];else globalThis[k]=v})
  let reduce=false
  const editor={},scroller={scrollTop:85},moves=[]
  ;(globalThis as any).document={activeElement:editor,hidden:false}
  ;(globalThis as any).matchMedia=()=>({matches:reduce})
  const rows=['desk','weekly','jot','library'].map(page=>({
    dataset:{page},getClientRects:()=>[{}],
    getBoundingClientRect(){return {top:rows.indexOf(this)*31-scroller.scrollTop}},
    contains:()=>false,
    animate(frames,options){moves.push([page,frames[0].transform,frames[1].transform,options.duration])}
  }))
  const list={children:rows,closest:()=>scroller,prepend(row){
    scroller.scrollTop=0
    rows.splice(rows.indexOf(row),1)
    rows.unshift(row)
  }}
  moveRecent(list,'jot')
  assert.deepEqual(rows.map(r=>r.dataset.page),['jot','desk','weekly','library'])
  assert.deepEqual(moves,[['desk','translateY(-31px)','translateY(0)',360],
    ['weekly','translateY(-31px)','translateY(0)',360],['jot','translateY(62px)','translateY(0)',360]])
  assert.equal(document.activeElement,editor)
  assert.equal(scroller.scrollTop,85)
  moveRecent(list,'jot')
  moveRecent(null,'library')
  reduce=true
  moveRecent(list,'library')
  assert.equal(rows[0].dataset.page,'library')
  assert.equal(moves.length,3)
})
