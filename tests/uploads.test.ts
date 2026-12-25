import test from 'node:test'
import assert from 'node:assert/strict'
import {workspace,newPage,block,clone,validateDoc} from '../public/model.js'
import {findUploads,placeUploads,applyUploads,uploadEntry} from '../public/uploads.js'
const video=(name='测试.mp4')=>uploadEntry(new File(['demo'],name,{type:'video/mp4'}),'video')
const saved={media:{asset:'fixture0123456789',name:'测试.mp4',size:4,mime:'video/mp4'},kind:'video'}
function setup(){
  const doc=workspace(),p=newPage('Upload')
  doc.pages[p.id]=p
  return {doc,p}
}
test('a video takes its place immediately, reusing the blank line to keep writing',()=>{
  const {doc,p}=setup(),job=video(),empty=p.blocks[0]
  const next=placeUploads(p,0,[job])
  assert.equal(next,empty)
  assert.deepEqual(p.blocks.map(x=>x.type),['video','text'])
  assert.equal(findUploads(doc)[0].b.upload.name,'测试.mp4')
  assert.deepEqual(Object.keys(p.blocks[0].upload).sort(),['id','name','size'])
  next.html='文字不应被替换'
  const more=block('text','下一行')
  p.blocks.push(more)
  const results=new Map([[job.marker.id,saved]])
  const history=clone(doc)
  assert.equal(applyUploads(doc,results).length,1)
  assert.equal(p.blocks[0].media.asset,saved.media.asset)
  assert.equal(next,p.blocks[1])
  assert.equal(next.html,'文字不应被替换')
  assert.equal(p.blocks[2],more)
  assert.equal(applyUploads(doc,results).length,0)
  applyUploads(history,results)
  assert.deepEqual(history,doc)
  validateDoc(doc)
})
test('multiple attachments keep their order and do not overwrite the next paragraph',()=>{
  const {doc,p}=setup(),a=video('A.mp4'),b=video('B.mp4')
  p.blocks=[block('text','上文'),block('text','下文')]
  const next=placeUploads(p,0,[a,b])
  assert.equal(p.blocks[3],next)
  next.html='新输入'
  applyUploads(doc,new Map([[b.marker.id,saved]]))
  assert.equal(p.blocks[1].upload.name,'A.mp4')
  assert.ok(p.blocks[2].media)
  assert.deepEqual(p.blocks.map(x=>x.html),['上文','','','新输入','下文'])
})
test('slash insertion and resumed uploads reuse their original position',()=>{
  const {p}=setup(),empty=block(),slot=block('video')
  p.blocks=[slot,empty]
  assert.equal(placeUploads(p,0,[video()],{target:slot.id}),empty)
  empty.html='后续正文'
  assert.equal(placeUploads(p,0,[video()],{target:slot.id}),null)
  assert.equal(p.blocks.length,2)
  assert.equal(p.blocks[1].html,'后续正文')
})
test('moved uploads follow the block while deletion and a newer upload prevent stale results',()=>{
  const {doc,p}=setup(),a=video(),b=video()
  placeUploads(p,0,[a,b])
  const dest=newPage('other');doc.pages[dest.id]=dest
  dest.blocks.push(p.blocks.shift())
  p.blocks.shift()
  const done=applyUploads(doc,new Map([[a.marker.id,saved],[b.marker.id,saved]]))
  assert.equal(done.length,1)
  assert.equal(done[0].p,dest)
  assert.equal(p.blocks.length,1)
  const old=video(),latest=video()
  placeUploads(dest,1,[old],{target:dest.blocks[1].id})
  placeUploads(dest,1,[latest],{target:dest.blocks[1].id})
  assert.equal(applyUploads(doc,new Map([[old.marker.id,saved]])).length,0)
  assert.equal(dest.blocks[1].upload.id,latest.marker.id)
  assert.equal(dest.blocks[1].media,saved.media)
})
test('drop before a populated line respects indentation and column membership',()=>{
  const {p}=setup()
  const original=block('text','原文',{columns:'pair',side:1,depth:1})
  p.blocks=[original]
  const line=placeUploads(p,0,[video()],{before:true})
  assert.equal(p.blocks[2],original)
  assert.equal(p.blocks[1],line)
  for(const b of p.blocks)assert.deepEqual([b.columns,b.side,b.depth],['pair',1,1])
})
