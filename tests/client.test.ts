import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {NotebookStore,collectMedia} from '../public/storage.js'
import {exampleWorkspace} from '../public/seed.js'
import {block,validateDoc} from '../public/model.js'

const digest=data=>createHash('sha256').update(data).digest('hex')

test('portable browser archive preserves binary attachments, including multiple references to one file',async()=>{
  const files=new Map()
  const original=new NotebookStore()
  const data=new File([new Uint8Array([137,80,78,71,0,240,183,126])],'截图.png',{type:'image/png'})
  const doc=exampleWorkspace()
  const m={asset:'a1234567890',mime:data.type,name:data.name,size:data.size}
  doc.pages.library.cover=m
  doc.pages.library.blocks.push(block('image','',{media:{...m}}))
  original.blob=async key=>{assert.equal(key,m.asset);return data}
  const file=await original.backup(doc)
  const restored=new NotebookStore()
  restored.config={maxFile:0,maxDocument:67108864}
  restored.upload=async blob=>{
    const key=digest(new Uint8Array(await blob.arrayBuffer()))
    files.set(key,blob)
    return {asset:key}
  }
  const next=validateDoc(await restored.importBackup(file))
  assert.equal(files.size,1)
  assert.deepEqual(new Uint8Array(await [...files.values()][0].arrayBuffer()),new Uint8Array(await data.arrayBuffer()))
  assert.equal(collectMedia(next).size,1)
  assert.equal(next.pages.library.blocks.at(-1).media.asset,next.pages.library.cover.asset)
  await assert.rejects(()=>restored.importBackup(file.slice(0,file.size-1)))
  await assert.rejects(()=>restored.importBackup(new Blob(['not-a-backup'])))
})
test('browser uploader resumes from acknowledged chunk, verifies public/private split',async()=>{
  const originalXHR=globalThis.XMLHttpRequest,originalFetch=globalThis.fetch
  const part=32768
  const data=Buffer.alloc(part*5+315,15)
  for(let i=0;i<data.length;i++)data[i]=i%247
  const file=new File([data],'测试视频.mp4',{type:'video/mp4'})
  const uploaded=[]
  let interrupt=true,offset=0,ranges=[],key
  try{
    class Request {
      upload: any; headers: any; path: any; status: any; response: any; onerror: any; onload: any; onloadend: any;
      constructor(){this.upload={};this.headers={}}
      open(verb,path){assert.equal(verb,'PUT');this.path=path}
      setRequestHeader(k,v){this.headers[k]=v}
      async send(blob){
        assert.equal(this.headers['X-Boundless'],'1')
        assert.equal(this.headers['Content-Type'],'video/mp4')
        const range=this.headers['Content-Range']
        ranges.push(range)
        if(interrupt&&offset===part*2){
          interrupt=false;this.onerror();this.onloadend()
          return
        }
        assert.equal(range,'bytes '+offset+'-'+(offset+blob.size-1)+'/'+file.size)
        const chunk=Buffer.from(await blob.arrayBuffer())
        uploaded.push(chunk)
        this.upload.onprogress?.({loaded:chunk.length,total:chunk.length})
        offset+=chunk.length
        this.status=offset===file.size?201:200
        this.response=offset===file.size?{id:digest(Buffer.concat(uploaded)),offset}:{offset}
        this.onload();this.onloadend()
      }
    }
    ;(globalThis as any).XMLHttpRequest=Request
    ;(globalThis as any).fetch=async (path: any)=>{
      assert.match(path,/^\/api\/uploads\/[a-f0-9]{64}$/)
      key=path.split('/').at(-1)
      return new Response(JSON.stringify({offset}))
    }
    const store=new NotebookStore()
    store.private=true;store.config={maxFile:0,partBytes:part}
    await assert.rejects(()=>store.upload(file),/网络中断/)
    let progress=0
    const media=await store.upload(file,f=>progress=f)
    assert.equal(media.asset,digest(data))
    assert.equal(media.mime,'video/mp4')
    assert.equal(progress,1)
    assert.equal(ranges.length,7)
    assert.equal(ranges[2],ranges[3])
    assert.equal(key,digest(Buffer.concat(uploaded.map(b=>Buffer.from(digest(b),'hex')))))
    assert.equal(await store.url(media),'/api/assets/'+media.asset)
  }finally{
    if(originalXHR===undefined)delete globalThis.XMLHttpRequest
    else globalThis.XMLHttpRequest=originalXHR
    globalThis.fetch=originalFetch
  }
})
