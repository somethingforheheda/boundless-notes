import test from 'node:test'
import assert from 'node:assert/strict'
import {springStep,spring,motionPreference,surfaceFrames,databaseBefore,databaseAfter} from '../public/motion.js'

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
  ;(globalThis as any).matchMedia=()=>({matches:false})
  ;(globalThis as any).document={hidden:false,documentElement:{toggleAttribute(){}}}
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
    motionPreference(false);(document as any).hidden=true
    slider.to(0);assert.equal(last,0)
  }finally{
    for(const name of ['requestAnimationFrame','cancelAnimationFrame','matchMedia','document'])delete globalThis[name]
  }
})


const matrixAt=(f)=>f.transform.match(/-?(?:\d*\.?\d+)(?:e[+-]?\d+)?/gi).map(Number)
test('surface motion starts at the visible frame and ends exactly at the new layout',()=>{
  const from={left:270,top:0,width:1394,height:989}
  const to={left:1198,top:0,width:466,height:989}
  const [first,last]=surfaceFrames(from,to)
  const [x,y,sx,sy]=matrixAt(first)
  assert.equal(to.left+x,from.left)
  assert.equal(to.top+y,from.top)
  assert.ok(Math.abs(to.width*sx-from.width)<1e-6)
  assert.equal(to.height*sy,from.height)
  assert.deepEqual(matrixAt(last),[0,0,1,1])
  const reversed={left:691.25,top:32.5,width:913.5,height:905}
  const [a,b,c,d]=matrixAt(surfaceFrames(reversed,from)[0])
  assert.equal(a+from.left,reversed.left)
  assert.equal(b+from.top,reversed.top)
  assert.ok(Math.abs(c*from.width-reversed.width)<1e-6)
  assert.ok(Math.abs(d*from.height-reversed.height)<1e-6)
})
test('floating and docking counter-scale nested text and controls throughout a resize',()=>{
  const a={left:270,top:0,width:1394,height:989},b={left:1210,top:227,width:430,height:740}
  const c={left:559,top:423,width:350,height:42},d={left:1230,top:684,width:350,height:42}
  for(const [from,to,start,end] of [[a,b,c,d],[b,a,d,c]]){
    for(const f of surfaceFrames(start,end,from,to)){
      const [x,y,sx,sy]=matrixAt(f)
      const mix=(m,n)=>m+(n-m)*f.offset
      const outerX=mix(from.width,to.width)/to.width,outerY=mix(from.height,to.height)/to.height
      assert.ok(Math.abs(sx*outerX-1)<1e-6&&Math.abs(sy*outerY-1)<1e-6)
      assert.ok(Math.abs(mix(from.left,to.left)+(end.left-to.left+x)*outerX-mix(start.left,end.left))<1e-6)
      assert.ok(Math.abs(mix(from.top,to.top)+(end.top-to.top+y)*outerY-mix(start.top,end.top))<1e-6)
    }
  }
})
test('compositor interpolation keeps the size of a control steady between keyframes',()=>{
  const from={left:150,top:48,width:1830,height:939}
  const to={left:1556,top:260,width:424,height:727}
  const a={left:1320,top:893,width:32,height:32},b={left:1920,top:920,width:32,height:32}
  for(const [outer,dest,initial,final] of [[from,to,a,b],[to,from,b,a]]){
    const frames=surfaceFrames(initial,final,outer,dest)
    assert.ok(frames.length<40,'work stays independent of number of rows')
    for(let i=1;i<frames.length;i++){
      const lo=frames[i-1],hi=frames[i],m=matrixAt(lo),n=matrixAt(hi)
      assert.ok(hi.offset>lo.offset)
      for(let j=1;j<10;j++){
        const f=j/10,t=lo.offset+(hi.offset-lo.offset)*f
        for(const [axis,k] of [['width',2],['height',3]]){
          const parent=((1-t)*outer[axis]+t*dest[axis])/dest[axis]
          const visible=parent*(m[k]*(1-f)+n[k]*f)
          assert.ok(Math.abs(1-visible)<.0025,'sub-pixel error on a 32px toolbar control')
        }
      }
    }
  }
})

test('database round trip returns to the embedded block and preserves horizontal pan even without motion',()=>{
  const previous={CSS:globalThis.CSS,document:globalThis.document}
  ;(globalThis as any).CSS={escape:x=>x}
  ;(globalThis as any).document={hidden:true}
  try{
    let expanded=false,table={scrollLeft:375},tabs={scrollLeft:52}
    const scroll={scrollTop:200,clientHeight:804,firstElementChild:{dataset:{doc:'page'}},
      getBoundingClientRect:()=>({top:46}),
      querySelector:selector=>selector.includes('expanded')?(expanded?root:null):root}
    const root={dataset:{block:'board'},offsetWidth:829,classList:{contains:()=>expanded},
      querySelector:s=>s.endsWith('.db-canvas')?table:s.endsWith('.db-tabs')?tabs:null,
      getBoundingClientRect:()=>({top:46+(expanded?42:450)-scroll.scrollTop})}
    const open=databaseBefore(scroll,'page','board')
    expanded=true;scroll.scrollTop=0;table={scrollLeft:0};tabs={scrollLeft:0}
    assert.equal(databaseAfter(scroll,open),true)
    assert.equal(table.scrollLeft,375)
    assert.equal(tabs.scrollLeft,52)
    assert.equal(scroll.scrollTop,0)
    scroll.scrollTop=70;table.scrollLeft=643
    assert.equal(databaseBefore(scroll,'page',null,'another-block'),undefined)
    const close=databaseBefore(scroll,'page',null,'board')
    expanded=false;scroll.scrollTop=0;table={scrollLeft:0}
    assert.equal(databaseAfter(scroll,close),true)
    assert.equal(scroll.scrollTop,200)
    assert.equal(table.scrollLeft,643)
    assert.equal(databaseBefore(scroll,'another-page','board'),undefined)
  } finally {
    for(const [k,v] of Object.entries(previous)) {
      if(v===undefined)delete globalThis[k]
      else globalThis[k]=v
    }
  }
})
