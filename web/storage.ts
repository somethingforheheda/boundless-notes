import {uid,clone,same,validateDoc,safeURL,has} from './model.js'

const prefix=()=>globalThis.boundlessPath||''
const headers={'X-Boundless':'1'}
const databaseName='inkstone-workspace-v1'
const request=(req: any): Promise<any>=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
})
const finished=(tx: any): Promise<void>=>new Promise<void>((resolve,reject)=>{
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error||Error('无法保存'))
  tx.onerror=()=>reject(tx.error||Error('无法保存'))
})
function localDatabase(){
  if(!globalThis.indexedDB)throw Error('请允许浏览器存储网站数据')
  const req=indexedDB.open(databaseName,2)
  req.onupgradeneeded=()=>{
    const db=req.result
    for(const name of ['workspace','versions','assets','drafts','pages','dbs'])if(!db.objectStoreNames.contains(name))db.createObjectStore(name)
  }
  return request(req)
}
async function api(path,options: any = {}){
  const res=await fetch(prefix()+'/api/'+path,{cache:'no-store',...options,headers:{...headers,...(globalThis.boundlessActor?{'X-Actor':globalThis.boundlessActor}:{}),...options.headers}})
  if(res.status===401){document.dispatchEvent(new CustomEvent('ink:login-required'));throw Error('登录已过期，请重新登录')}
  if(res.status===409)return {conflict:true,...await res.json()}
  if(res.status===413)throw Error('文件或工作区超过大小限制')
  if(!res.ok)throw Error('读取或保存失败 ('+res.status+')')
  return res.json()
}
async function putLocal(db,store,key,value){
  const tx=db.transaction(store,'readwrite')
  const end=finished(tx)
  if(value==null)tx.objectStore(store).delete(key);else tx.objectStore(store).put(value,key)
  return end
}
function postBlob(file,progress,signal,part=null){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest()
    xhr.open(part?'PUT':'POST',prefix()+(part?'/api/uploads/'+part.key:'/api/assets'))
    if(part)xhr.setRequestHeader('Content-Range','bytes '+part.start+'-'+(part.start+file.size-1)+'/'+part.total)
    xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream')
    xhr.setRequestHeader('X-Boundless','1')
    if(globalThis.boundlessActor)xhr.setRequestHeader('X-Actor',globalThis.boundlessActor)
    xhr.responseType='json'
    xhr.upload.onprogress=event=>progress?.(event.loaded/(event.total||file.size||1))
    xhr.onerror=()=>reject(Error(part?'网络中断，重新选择同一文件可以续传':'网络中断，请重新上传'))
    xhr.onabort=()=>reject(new DOMException('上传已取消','AbortError'))
    xhr.onload=()=>{
      if([200,201].includes(xhr.status)&&xhr.response)return resolve(xhr.response)
      if(xhr.status===507)return reject(Error('服务器磁盘剩余空间不足，无法完成上传。'))
      reject(Error(xhr.response?.message||'上传失败 ('+xhr.status+')'))
    }
    const cancel=()=>xhr.abort()
    xhr.onloadend=()=>signal?.removeEventListener('abort',cancel)
    if(signal?.aborted)return reject(new DOMException('上传已取消','AbortError'))
    signal?.addEventListener('abort',cancel,{once:true})
    xhr.send(file)
  })
}
async function upload(file,progress,signal,step){
  if(!step||file.size<=step||!crypto.subtle)return ((await postBlob(file,progress,signal)) as any).id
  const size=file.size,hashes=new Uint8Array(Math.ceil(size/step)*32)
  const check=()=>{if(signal?.aborted)throw new DOMException('上传已取消','AbortError')}
  for(let start=0,i=0;start<size;start+=step,i++){
    check()
    const digest=await crypto.subtle.digest('SHA-256',await file.slice(start,start+step).arrayBuffer())
    hashes.set(new Uint8Array(digest),i*32)
    progress?.(Math.min(1,(start+step)/size)*.08)
  }
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',hashes)),b=>b.toString(16).padStart(2,'0')).join('')
  let state=await api('uploads/'+key,{signal})
  if(state.id){progress?.(1);return state.id}
  // Re-send only a partial or uncommitted last chunk after an interruption.
  let start=Math.floor(Math.min(state.offset,size-1)/step)*step
  while(start<size){
    check()
    const slice=file.slice(start,start+step,file.type)
    state=await postBlob(slice,k=>progress?.(.08+.92*(start+k*slice.size)/size),signal,{key,start,total:size})
    if(state.id){progress?.(1);return state.id}
    if(state.offset<=start||!Number.isSafeInteger(state.offset))throw Error('上传进度无效，请重试')
    start=state.offset
  }
  throw Error('文件未保存，请重新选择以续传。')
}

export class NotebookStore {
  urls: Map<string, any> = new Map()
  config: any
  private: boolean = false
  local: any
  tab: string = ''
  static async open(){
    const config=await fetch('/mode.json',{cache:'no-store'}).then(r=>r.json())
    if(!['boundless-notes','inkstone-notes'].includes(config.app)||!['private','browser'].includes(config.mode))throw Error('工作区入口不可用')
    const s=new NotebookStore()
    s.config=config
    s.private=config.mode==='private'
    try{s.local=await localDatabase()}catch(e){if(!s.private)throw e}
    s.tab=uid()
    return s
  }
  readStore(name,key){return request(this.local.transaction(name).objectStore(name).get(key))}
  async loadShardedHead(){
    const tx=this.local.transaction(['workspace','pages','dbs'],'readonly')
    const [meta,pageList,dbList]=await Promise.all([
      request(tx.objectStore('workspace').get('head-meta')),
      request(tx.objectStore('pages').getAll()),
      request(tx.objectStore('dbs').getAll()),
    ])
    if(!meta||!meta.sharded)return null
    const byId=new Map<string, any>()
    for(let i=0;i<pageList.length;i++){
      const item=pageList[i]
      if(item&&item.id)byId.set(item.id,item)
    }
    const pages: Record<string, any>={}
    for(const id of meta.pageOrder||[]){
      const p=byId.get(id)
      if(p){pages[id]=p;byId.delete(id)}
    }
    for(const [id,p] of byId)pages[id]=p
    const dbs: Record<string, any>={}
    for(let i=0;i<dbList.length;i++){
      const d=dbList[i]
      if(d&&d.id)dbs[d.id]=d
    }
    const doc={schema:meta.schema||1,name:meta.name||'无界笔记',home:meta.home??null,favorites:Array.isArray(meta.favorites)?meta.favorites:[],pages,dbs}
    return {rev:meta.rev,edited:meta.edited,label:meta.label||'',doc}
  }
  async load(rev?: any){
    if(this.private)return api(rev?'history/'+rev:'state')
    if(!rev){
      const sharded=await this.loadShardedHead()
      if(sharded)return sharded
      return (await this.readStore('workspace','head'))||{rev:0,doc:null}
    }
    const entry=await this.readStore('versions',rev)
    if(entry?.doc)return entry
    const head=await this.loadShardedHead()
    if(!head)return entry||{rev:0,doc:null}
    if(rev===head.rev)return head
    if(rev>head.rev||!entry)return {rev:0,doc:null}
    // Reconstruct historical revision by walking reverse deltas from current sharded head
    const doc=head.doc
    const tx=this.local.transaction('versions','readonly')
    const store=tx.objectStore('versions')
    for(let r=head.rev;r>rev;r--){
      const step=await request(store.get(r))
      const delta=step?.undoDelta
      if(!delta)return {rev:0,doc:null}
      for(const [id,prev] of Object.entries<any>(delta.prevPages||{})){
        if(prev===null)delete doc.pages[id]
        else doc.pages[id]=prev
      }
      for(const [id,prev] of Object.entries<any>(delta.prevDbs||{})){
        if(prev===null)delete doc.dbs[id]
        else doc.dbs[id]=prev
      }
      if(delta.prevMeta){
        doc.name=delta.prevMeta.name
        doc.home=delta.prevMeta.home
        doc.favorites=delta.prevMeta.favorites||[]
        if(delta.prevMeta.pageOrder){
          const ordered: Record<string, any>={}
          for(const id of delta.prevMeta.pageOrder)if(has(doc.pages,id))ordered[id]=doc.pages[id]
          for(const id of Object.keys(doc.pages))if(!has(ordered,id))ordered[id]=doc.pages[id]
          doc.pages=ordered
        }
      }
    }
    return {rev,edited:entry.edited||head.edited,label:entry.label||'',doc}
  }
  async revision(signal?: any){
    if(this.private)return (await api('revision',{signal})).rev
    return (await this.readStore('workspace','rev'))||0
  }
  async history(){
    if(this.private)return api('history')
    return (await this.readStore('workspace','history'))||[]
  }
  async commit(base: any, doc: any, label: any = '', previous?: any, dirtyHint?: any){
    if(this.private){
      const data=previous&&base&&this.config.delta?{base,delta:workspaceDelta(previous,doc),label}:{base,doc,label}
      return api('state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    }
    const tx=this.local.transaction(['workspace','versions','pages','dbs'],'readwrite'),end=finished(tx)
    const state=tx.objectStore('workspace'),versions=tx.objectStore('versions')
    const pagesStore=tx.objectStore('pages'),dbsStore=tx.objectStore('dbs')
    const op=new Promise((resolve,reject)=>{
      const r=state.get('rev')
      r.onsuccess=()=>{
        const rev=r.result||0
        if(rev!==base)return resolve({conflict:true,rev})
        const hReq=state.get('history')
        const mReq=state.get('head-meta')
        let historyVal: any=null,headMeta: any=null,doneCount=0
        const onBoth=()=>{
          if(++doneCount<2)return
          const meta={rev:rev+1,edited:Date.now(),label}
          const pageIds=Object.keys(doc.pages)
          const dbIds=Object.keys(doc.dbs)
          const nextHeadMeta={
            ...meta,
            sharded:true,
            schema:doc.schema||1,
            name:doc.name,
            home:doc.home??null,
            favorites:doc.favorites||[],
            pageOrder:pageIds,
            dbIds,
          }
          const history=[meta,...(historyVal||[])]
          const limit=48
          for(const old of history.splice(limit))versions.delete(old.rev)

          const incremental=Boolean(headMeta?.sharded&&(dirtyHint||previous))
          if(incremental){
            const prevPages: Record<string, any>={}
            const prevDbs: Record<string, any>={}
            let orderChanged=false
            if(dirtyHint){
              for(const [id,val] of Object.entries<any>(dirtyHint.changedPages||{})){
                if(val===null){pagesStore.delete(id);orderChanged=true}
                else{
                  pagesStore.put(val,id)
                  if(!dirtyHint.prevPages||dirtyHint.prevPages[id]===null)orderChanged=true
                }
              }
              for(const [id,val] of Object.entries<any>(dirtyHint.changedDbs||{})){
                if(val===null)dbsStore.delete(id)
                else dbsStore.put(val,id)
              }
              Object.assign(prevPages,dirtyHint.prevPages||{})
              Object.assign(prevDbs,dirtyHint.prevDbs||{})
            }else if(previous){
              orderChanged=true
              for(const id of Object.keys(previous.pages||{})){
                if(!has(doc.pages,id)){
                  pagesStore.delete(id)
                  prevPages[id]=previous.pages[id]
                }
              }
              for(const id of pageIds){
                const prev=previous.pages?.[id]
                const next=doc.pages[id]
                if(prev!==next&&!same(prev,next)){
                  pagesStore.put(next,id)
                  prevPages[id]=prev===undefined?null:prev
                }
              }
              for(const id of Object.keys(previous.dbs||{})){
                if(!has(doc.dbs,id)){
                  dbsStore.delete(id)
                  prevDbs[id]=previous.dbs[id]
                }
              }
              for(const id of dbIds){
                const prev=previous.dbs?.[id]
                const next=doc.dbs[id]
                if(prev!==next&&!same(prev,next)){
                  dbsStore.put(next,id)
                  prevDbs[id]=prev===undefined?null:prev
                }
              }
            }
            const prevMeta: any={name:headMeta.name,home:headMeta.home,favorites:headMeta.favorites||[]}
            if(orderChanged)prevMeta.pageOrder=headMeta.pageOrder
            versions.put({...meta,undoDelta:{prevMeta,prevPages,prevDbs}},meta.rev)
          }else{
            // Initial sharded commit or full workspace replacement
            pagesStore.clear()
            dbsStore.clear()
            for(let i=0;i<pageIds.length;i++)pagesStore.put(doc.pages[pageIds[i]],pageIds[i])
            for(let i=0;i<dbIds.length;i++)dbsStore.put(doc.dbs[dbIds[i]],dbIds[i])
            state.delete('head')
            if(pageIds.length<=400)versions.put({...meta,doc},meta.rev)
            else versions.put({...meta,sharded:true},meta.rev)
          }

          state.put(history,'history')
          state.put(meta.rev,'rev')
          state.put(nextHeadMeta,'head-meta')
          resolve({rev:meta.rev})
        }
        hReq.onsuccess=()=>{historyVal=hReq.result;onBoth()}
        mReq.onsuccess=()=>{headMeta=mReq.result;onBoth()}
        hReq.onerror=()=>reject(hReq.error)
        mReq.onerror=()=>reject(mReq.error)
      }
      r.onerror=()=>reject(r.error)
    })
    return (await Promise.all([op,end]))[0]
  }
  async draft(value,tab=this.tab){
    if(!this.local)return
    return putLocal(this.local,'drafts',tab,value?{...value,tab,time:Date.now(),private:this.private}:null)
  }
  async drafts(){
    if(!this.local)return []
    const all=await request(this.local.transaction('drafts').objectStore('drafts').getAll())
    return all.filter(x=>x.private===this.private&&x.tab!==this.tab).sort((a,b)=>b.time-a.time)
  }
  async upload(file: any, progress?: any, signal?: any){
    if(this.config.team&&!this.config.upload)throw Error('此页面未开放附件上传')
    if(this.config.maxFile&&file.size>this.config.maxFile)throw Error('部署者设置的文件上限为 '+Math.round(this.config.maxFile/1048576)+' MB')
    if(!file.size)throw Error('文件为空')
    if((!file.type||file.type==='application/octet-stream')&&file.name){
      const extension=file.name.split('.').at(-1).toLowerCase()
      const type=new Map([
        ['png','image/png'],['jpg','image/jpeg'],['jpeg','image/jpeg'],['avif','image/avif'],['webp','image/webp'],['gif','image/gif'],
        ['mp4','video/mp4'],['m4v','video/mp4'],['mov','video/quicktime'],['webm','video/webm'],['ogv','video/ogg'],
        ['mp3','audio/mpeg'],['m4a','audio/mp4'],['aac','audio/aac'],['wav','audio/wav'],['ogg','audio/ogg'],['flac','audio/flac']
      ]).get(extension)
      if(type)file=new File([file],file.name,{type,lastModified:file.lastModified})
    }
    let asset
    if(this.private)asset=await upload(file,progress,signal,this.config.partBytes)
    else{
      asset=uid()
      await putLocal(this.local,'assets',asset,file)
      progress?.(1)
    }
    return {asset,name:file.name||'文件',mime:file.type||'application/octet-stream',size:file.size}
  }
  async blob(key){
    if(!/^[a-z0-9]{10,80}$/i.test(key))throw Error('附件编号无效')
    let blob
    if(this.private){
      const r=await fetch(prefix()+'/api/assets/'+key,{headers})
      if(r.ok)blob=await r.blob()
    }else blob=await this.readStore('assets',key)
    if(!blob)throw Error('找不到附件')
    return blob
  }
  async url(media){
    if(!media)return ''
    if(media.url)return safeURL(media.url)
    const key=media.asset
    if(!/^[a-z0-9]{10,80}$/i.test(key))return ''
    if(this.private)return prefix()+'/api/assets/'+key
    if(!this.urls.has(key)){
      this.urls.set(key,this.blob(key).then(blob=>URL.createObjectURL(blob)).catch(e=>{this.urls.delete(key);throw e}))
    }
    return this.urls.get(key)
  }
  release(){
    for(const promise of this.urls.values())promise.then(x=>URL.revokeObjectURL(x)).catch(()=>{})
    this.urls.clear()
  }
  async backup(doc,progress){
    const refs=collectMedia(doc),parts=[],media=[]
    for(const [key,items] of refs){
      progress?.(parts.length,refs.size)
      const blob=await this.blob(key)
      parts.push(blob)
      media.push({key,size:blob.size,name:items[0].name,mime:items[0].mime})
    }
    const meta=new Blob([JSON.stringify({format:'inkstone-v1',doc,media})])
    const header='INKSTONE1\n'+String(meta.size).padStart(10,'0')+'\n'
    return new Blob([header,meta,...parts],{type:'application/octet-stream'})
  }
  async importBackup(file,progress){
    const header=await file.slice(0,21).text()
    if(!/^INKSTONE1\n\d{10}\n$/.test(header))throw Error('请使用无界笔记导出的 .ink 备份')
    const len=Number(header.slice(10,20))
    if((this.config.maxDocument&&len>this.config.maxDocument+2097152)||len>file.size-21)throw Error('备份文件无效或过大')
    const {format,doc,media}=JSON.parse(await file.slice(21,21+len).text())
    if(format!=='inkstone-v1'||!Array.isArray(media))throw Error('备份格式无效')
    validateDoc(doc)
    const refs=collectMedia(doc)
    let offset=len+21
    if(new Set(media.map(x=>x.key)).size!==refs.size||media.some(x=>!refs.has(x.key)||!Number.isSafeInteger(x.size)||x.size<1||this.config.maxFile&&x.size>this.config.maxFile)
      ||offset+media.reduce((s,x)=>s+x.size,0)!==file.size)throw Error('附件列表不完整')
    for(let i=0;i<media.length;i++){
      const item=media[i]
      progress?.(i,media.length)
      const data=new File([file.slice(offset,offset+item.size)],item.name||'附件',{type:item.mime})
      const result=await this.upload(data)
      for(const ref of refs.get(item.key))ref.asset=result.asset
      offset+=item.size
    }
    return doc
  }
}
export function workspaceDelta(previous,doc){
  const delta: any={}
  for(const k of ['home','name','favorites'])if(!same(previous[k],doc[k]))delta[k]=doc[k]
  for(const k of ['pages','dbs']){
    const changes={}
    for(const id of Object.keys(previous[k]))if(!has(doc[k],id))changes[id]=null
    for(const [id,next] of Object.entries(doc[k]))if(!same(previous[k][id],next))changes[id]=next
    if(Object.keys(changes).length)delta[k]=changes
    if(k==='pages'&&!same(Object.keys(previous[k]),Object.keys(doc[k])))delta.page_order=Object.keys(doc[k])
  }
  return delta
}
export function collectMedia(doc){
  const refs=new Map()
  function walk(obj){
    if(!obj||typeof obj!=='object')return
    if(obj.asset&&typeof obj.asset==='string'){
      const a=refs.get(obj.asset)||[]
      a.push(obj);refs.set(obj.asset,a)
    }
    Object.values(obj).forEach(walk)
  }
  walk(doc)
  return refs
}

// Merge non-overlapping edits from other tabs, preserving order for ID-addressed lists.
export function mergeChanges(base,mine,theirs){
  const conflicts=[]
  function merge(a,b,c,path){
    if(same(b,c)||same(a,c))return clone(b)
    if(same(a,b))return clone(c)
    if(['updated','seq'].includes(path.at(-1))&&typeof b==='number'&&typeof c==='number')return Math.max(b,c)
    if(['order','templates','favorites','hidden','columnOrder'].includes(path.at(-1))
        &&[a,b,c].every(x=>Array.isArray(x)&&x.every(id=>typeof id==='string'))){
      const baseSet=new Set(a),localSet=new Set(b),remoteSet=new Set(c)
      const kept=id=>!baseSet.has(id)||localSet.has(id)&&remoteSet.has(id)
      const shared=x=>x.filter(id=>baseSet.has(id)&&kept(id))
      const localMoved=!same(shared(a),shared(b)),remoteMoved=!same(shared(a),shared(c))
      if(localMoved&&remoteMoved&&!same(shared(b),shared(c)))conflicts.push(path.join('.'))
      const order=(localMoved?b:c).filter(kept)
      const extra=localMoved?c:b
      for(let i=0;i<extra.length;i++){
        const id=extra[i]
        if(!kept(id)||order.includes(id))continue
        const previous=order.indexOf(extra[i-1])
        order.splice(previous+1,0,id)
      }
      return order
    }
    if([a,b,c].every(x=>x&&typeof x==='object'&&!Array.isArray(x))){
      const out=Object.create(null)
      for(const k of new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)])){
        const v=merge(has(a,k)?a[k]:undefined,has(b,k)?b[k]:undefined,has(c,k)?c[k]:undefined,[...path,k])
        if(v!==undefined)out[k]=v
      }
      return out
    }
    if([a,b,c].every(x=>Array.isArray(x)&&x.every(y=>y&&typeof y.id==='string'))){
      const index=x=>Object.fromEntries(x.map(y=>[y.id,y]))
      const byId=merge(index(a),index(b),index(c),[...path,'items'])
      const ids=x=>x.map(y=>y.id).filter(id=>has(byId,id))
      const orig=ids(a),local=ids(b),remote=ids(c)
      const sharedLocal=local.filter(id=>orig.includes(id))
      const sharedRemote=remote.filter(id=>orig.includes(id))
      const localMoved=!same(orig,sharedLocal),remoteMoved=!same(orig,sharedRemote)
      if(localMoved&&remoteMoved&&!same(sharedLocal,sharedRemote))conflicts.push(path.join('.'))
      const arr=[...(localMoved?local:remote)]
      for(const order of localMoved?[remote]:[local])for(let i=0;i<order.length;i++){
        if(arr.includes(order[i]))continue
        const prev=arr.indexOf(order[i-1])
        arr.splice(prev+1,0,order[i])
      }
      return arr.map(id=>byId[id])
    }
    conflicts.push(path.join('.'))
    return clone(b)
  }
  const doc=merge(base,mine,theirs,[])
  // Simultaneous appends can allocate the same display number. Keep remote numbers stable.
  for(const db of Object.values<any>(doc.dbs||{})){
    const remote=new Set(theirs.dbs?.[db.id]?.order||[]),used=new Set()
    for(const id of [...db.order.filter(x=>remote.has(x)),...db.order.filter(x=>!remote.has(x))]){
      const p=doc.pages[id]
      if(!p)continue
      if(used.has(p.num))p.num=++db.seq
      used.add(p.num)
    }
  }
  return {doc,conflicts}
}
