import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {panelPosition} from '../public/panels.js'
import {pickerPosition} from '../public/picker.js'
import {markEdge} from '../public/motion.js'

const frame=(width,height,left=0,top=0)=>({width,height,left,top})
const rect=(x,y,w=32,h=32)=>({left:x,top:y,right:x+w,bottom:y+h,width:w,height:h})
test('settings with two more actions than the old cap fit beside the button',()=>{
  const v=frame(1450,803),r=rect(1200,360)
  const p=panelPosition(r,v,293,687,{align:'right',reserve:true})
  assert.ok(p.maxHeight>=687)
  assert.equal(p.left+293,r.left-5)
  assert.ok(p.top>=8&&p.top+687<=v.height-8)
  const picker=pickerPosition(r,v,245,495)
  assert.ok(picker.maxHeight>=495)
  assert.ok(picker.left+picker.width<r.left||picker.left>r.right)
})
test('short menus open on the requested edge and flip only at viewport edges',()=>{
  const v=frame(960,800)
  assert.deepEqual(panelPosition(rect(180,256),v,160,236),{left:180,top:293,maxWidth:944,maxHeight:784})
  const top=panelPosition(rect(735,759),v,256,405,{align:'right'})
  assert.equal(top.top,759-5-405)
  assert.equal(top.left,735+32-256)
  const cell=panelPosition(rect(730,320),v,228,150,{over:true})
  assert.equal(cell.top,320)
  const fly=panelPosition(rect(835,340,112),v,200,200,{side:true})
  assert.equal(fly.left,835-5-200)
})
test('panel sizing respects keyboard, zoom, mobile viewport offsets and both edges',()=>{
  for(const width of [230,360,665,910,1612])for(const height of [118,247,705,1050]){
    const v=frame(width,height,15,32)
    for(const x of [15,29,width/2,width-17])for(const y of [32,height/2,height+2]){
      const r=rect(x,y)
      for(const [w,h] of [[253,124],[330,705],[270,1082]])for(const opts of [{reserve:true},{side:true},{above:true},{over:true}]){
        const p=panelPosition(r,v,w,h,opts)
        assert.ok(p.left>=v.left+8&&p.top>=v.top+8)
        assert.ok(p.left+Math.min(w,p.maxWidth)<=v.left+v.width-8)
        assert.ok(p.top+Math.min(h,p.maxHeight)<=v.top+v.height-8)
      }
    }
  }
})
test('drag hover keeps target geometry independent of the marker and avoids class churn',()=>{
  const classes=new Set()
  let count=0
  const el={classList:{
    contains:c=>classes.has(c),
    add:c=>{count++;classes.add(c)},
    remove:c=>{count++;classes.delete(c)},
    replace:(a,b)=>{count++;classes.delete(a);classes.add(b)}
  }}
  for(const edge of ['before','after','left','right']){
    for(let i=0;i<48;i++)markEdge(el,edge)
    assert.deepEqual([...classes],['drop-'+edge])
  }
  markEdge(el)
  markEdge(el)
  assert.equal(count,5)
  assert.equal(classes.size,0)
  const css=['motion','editor','base','database'].map(k=>readFileSync(new URL('../public/'+k+'.css',import.meta.url),'utf8')).join('\n')
  for(const [,selector,style] of css.matchAll(/([^{}]*\.drop-(?:before|after|right|left)[^{}]*)\{([^{}]*)\}/g)){
    if(!selector.includes('::after'))assert.doesNotMatch(style,/(?:translate|transform|margin|padding|height|width)\s*:/,selector)
  }
  assert.match(css,/\.drop-before[^{}]+::after\{[^{}]*pointer-events:none/)
})

test('a view settings panel aligns its name field with the toolbar if there is free space to the right',()=>{
  const view=frame(1320,860)
  const r=rect(820,144)
  const p=panelPosition(r,view,282,606,{align:'right',beside:true,sideOffset:-40,reserve:true})
  assert.equal(p.left,r.right+5)
  assert.equal(p.top+40,r.top)
  assert.ok(p.top+606<=view.height-8)
  const edge=panelPosition(rect(1224,64),view,282,606,{align:'right',beside:true,sideOffset:-40,reserve:true})
  assert.equal(edge.top,101)
  assert.ok(edge.left+282<view.width)
  const zoom=panelPosition(rect(760,90),frame(960,498,14,50),282,480,{align:'right',beside:true,sideOffset:-40,reserve:true})
  assert.ok(zoom.left+282<760&&zoom.top>=58&&zoom.top+480<=540)
})
