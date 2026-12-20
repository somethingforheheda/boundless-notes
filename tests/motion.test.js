import test from 'node:test'
import assert from 'node:assert/strict'
import {springStep,spring,motionPreference} from '../public/motion.js'

test('spring timing is frame-rate independent and settles without overshooting',()=>{
  for(const hz of [30,60,90,120,144]){
    let x=0,v=0
    for(let n=0;n<hz;n++){
      const old=x
      ;[x,v]=springStep(x,v,1,1/hz)
      assert.ok(x>=old&&x<=1)
    }
    assert.ok(Math.abs(x-1)<1e-9)
    assert.ok(Math.abs(v)<1e-8)
  }
})
test('a reversed spring preserves instantaneous velocity and reaches the new destination',()=>{
  const [x,v]=springStep(0,0,1,.048)
  const [next,speed]=springStep(x,v,0,.0001)
  assert.ok(next>x&&speed>0&&speed<v)
  const [rest]=springStep(next,speed,0,.7)
  assert.ok(rest<1e-5)
})
test('latest target wins, hidden or reduced motion settles and cleans up only once',()=>{
  let id=1,queue=new Map(),log=[],last
  globalThis.requestAnimationFrame=fn=>{queue.set(id,fn);return id++}
  globalThis.cancelAnimationFrame=n=>queue.delete(n)
  globalThis.matchMedia=()=>({matches:false})
  globalThis.document={hidden:false,documentElement:{toggleAttribute(){}}}
  try{
    const slider=spring(0,x=>last=x)
    const run=time=>{const fns=[...queue.values()];queue.clear();fns.forEach(f=>f(time))}
    const now=performance.now()
    slider.to(1,()=>log.push('first'))
    run(now+50)
    assert.ok(last>0&&last<1)
    slider.to(0,()=>log.push('second'));slider.to(2,()=>log.push('final'))
    assert.equal(queue.size,1)
    run(now+80);run(now+600)
    assert.deepEqual(log,['final']);assert.equal(last,2)
    slider.to(0,()=>log.push('closed'));motionPreference(true)
    assert.equal(last,0);assert.equal(queue.size,0)
    slider.to(1,()=>log.push('open'));assert.equal(last,1)
    assert.deepEqual(log,['final','closed','open'])
    motionPreference(false);document.hidden=true
    slider.to(0);assert.equal(last,0)
  }finally{
    for(const name of ['requestAnimationFrame','cancelAnimationFrame','matchMedia','document'])delete globalThis[name]
  }
})

