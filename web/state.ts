import type {AppState,NotebookDoc,Page} from './types.js'
import {workspaceName,clone,uid,same,validateDoc,trashed,pages,invalidateDB} from './model.js'
import {NotebookStore,mergeChanges} from './storage.js'
import {exampleWorkspace} from './seed.js'
import {applyUploads} from './uploads.js'
import {L,pref,preferences,toast,modal,closeModal,isModal,hasPop,dismiss,btn,div,span,label,item,fail,modalHead,download,prettyTime,$,h} from './ui.js'

export const S: AppState = {
  doc:null,store:null,editSerial:0,rev:0,base:null,pageId:null,peekId:null,peekMode:'side',peekFrom:null,expanded:null,
  render:()=>{},navigate:()=>{},openRow:()=>{},newPage:()=>{},search:()=>{},emoji:()=>{},media:()=>{},export:()=>{},
  status:'opening',query:{},rows:new Map(),cell:null,drag:null,month:{},limits:{},showFilters:new Map(),
  collapsed:new Set(),pageLocked:false
}
export const page=()=>S.doc.pages[S.pageId]
export const editing=()=>S.doc.pages[S.peekId]||page()
export const title=p=>p?.title||L('未命名','Untitled')
export const locked=p=>!!p?.locked
export const locationFor=(p: any, params: Record<string, any> = {})=>'#/'+p.id+(Object.keys(params).length?'?'+new URLSearchParams(params):'')
export const pageURL=(p: any, params: Record<string, any> = {})=>(location.protocol==='file:'?'':location.origin+location.pathname)+locationFor(p,params)
let undoStack=[],redoStack=[],groupKey='',groupTime=0
const finishedUploads=new Map()
let serial=0,storedSerial=0,saving=null,saveTimer,backupTimer,checking=false,paused=false,reason='',retryDelay=1600
const changed=()=>serial!==storedSerial
const setStatus=(status,error='')=>{
  S.status=status;S.error=error
  document.dispatchEvent(new CustomEvent('ink:status'))
}
function connectionStatus(connected){
  if(!S.store?.private||Boolean(S.disconnected)===!connected)return
  S.disconnected=!connected
  document.dispatchEvent(new CustomEvent('ink:status'))
  if(connected)document.dispatchEvent(new CustomEvent('ink:reconnected'))
}
let probe
export function checkConnection(){
  if(S.team)return S.team.connected()
  if(!S.store?.private)return Promise.resolve(true)
  if(!probe){
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),8000)
    probe=S.store.revision(controller.signal).then(rev=>{
      if(!Number.isInteger(rev))throw Error('Invalid revision')
      connectionStatus(true)
      return true
    }).catch(()=>{connectionStatus(false);return false}).finally(()=>{
      clearTimeout(timer);probe=null
    })
  }
  return probe
}
export function statusText(){
  if(S.disconnected&&S.status==='saved')return L('私有连接已断开','Private connection lost')
  return ({
    opening:L('打开中…','Opening…'),saving:L('正在保存…','Saving…'),
    saved:S.store?.private?L('已保存到服务器','Saved to server'):L('已保存到此浏览器','Saved in this browser'),
    offline:L('尚未同步，正在重试','Waiting to sync, retrying'),conflict:L('需要合并更改','Resolve changes')
  })[S.status]||''
}
function captureDelta(p,dbId){
  const pages={},dbs={}
  if(p&&S.doc.pages[p.id])pages[p.id]=clone(S.doc.pages[p.id])
  if(dbId&&S.doc.dbs[dbId])dbs[dbId]=clone(S.doc.dbs[dbId])
  return {delta:true,pages,dbs,page:S.pageId,peek:S.peekId}
}
function applyDeltaEntry(entry){
  const reverse={delta:true,pages:{},dbs:{},page:S.pageId,peek:S.peekId}
  const touchedDbs=new Set<string>()
  for(const [id,val] of Object.entries<any>(entry.pages||{})){
    const cur=S.doc.pages[id]
    if(cur?.db)touchedDbs.add(cur.db)
    if(val?.db)touchedDbs.add(val.db)
    reverse.pages[id]=cur?clone(cur):null
    if(val===null)delete S.doc.pages[id]
    else S.doc.pages[id]=clone(val)
  }
  for(const [id,val] of Object.entries(entry.dbs||{})){
    touchedDbs.add(id)
    reverse.dbs[id]=S.doc.dbs[id]?clone(S.doc.dbs[id]):null
    if(val===null)delete S.doc.dbs[id]
    else S.doc.dbs[id]=clone(val)
  }
  for(const dbId of touchedDbs){
    const db=S.doc.dbs[dbId]
    if(db)invalidateDB(db,S.doc)
  }
  return reverse
}
function checkpoint(group,deltaHint=null){
  const now=Date.now()
  if(!group||group!==groupKey||now-groupTime>1000){
    const pageCount=Object.keys(S.doc.pages).length
    if(deltaHint&&pageCount>400){
      undoStack.push(captureDelta(deltaHint.p,deltaHint.db))
      if(undoStack.length>60)undoStack.splice(0,undoStack.length-60)
    }else{
      const snapshot=JSON.stringify(S.doc)
      undoStack.push({snapshot,page:S.pageId,peek:S.peekId})
      const max=Math.max(3,Math.min(80,Math.floor(36000000/snapshot.length)))
      if(undoStack.length>max)undoStack.splice(0,undoStack.length-max)
    }
  }
  groupKey=group;groupTime=now;redoStack=[]
}
function schedule(label){
  serial++;S.editSerial=serial;reason=label||title(editing())
  if(paused)return
  setStatus('saving')
  clearTimeout(saveTimer)
  saveTimer=setTimeout(flush,440)
  clearTimeout(backupTimer)
  backupTimer=setTimeout(keepDraft,100)
}
function keepDraft(){
  if(!changed())return
  S.store.draft({base:S.rev,doc:S.doc,label:reason}).catch(()=>{})
}
export function change(label: any, fn: () => any, refresh: any = true, p: any = editing(), group: any = '', scope: any = 'workspace'){
  if(p?.db&&refresh?.kind!=='cell'){
    const apply=fn,priorTitle=p.title
    fn=()=>{
      apply()
      if(p.title!==priorTitle)invalidateDB(S.doc.dbs[p.db],S.doc)
    }
  }
  if(S.team)return S.team.change(label,fn,refresh,p,group,scope)
  if(!S.doc||paused)return
  const deltaHint=refresh&&typeof refresh==='object'&&refresh.delta&&refresh.rows?.length===1?{p:refresh.rows[0],db:null}:
    refresh&&typeof refresh==='object'&&refresh.type==='db'&&refresh.kind==='col-width'?{p:p,db:refresh.db}:null
  checkpoint(group,deltaHint)
  try{fn()}catch(err){
    const prior=undoStack.pop()
    if(prior){
      if(prior.delta)applyDeltaEntry(prior)
      else S.doc=JSON.parse(prior.snapshot)
    }
    S.render();fail(err);console.error(err);return
  }
  if(p&&S.doc.pages[p.id]===p)p.updated=Date.now()
  schedule(label)
  if(refresh)S.render(refresh)
}
export function typing(p: any, key: any, fn: () => any, scope: any = 'page'){
  change(title(p),fn,false,p,key,scope)
}
// Upload completion belongs to the original insertion. Keep the current typing
// group and resolve any snapshots restored by undo/redo while the file was in flight.
export function finishUpload(id,result){
  finishedUploads.set(id,result)
  if(paused)return []
  const updated=applyUploads(S.doc,new Map([[id,result]]))
  if(updated.length){
    for(const {p} of updated)p.updated=Date.now()
    if(S.team)S.team.uploaded(id,result)
    else schedule(L('上传附件','Upload attachment'))
  }
  return updated
}
export const canUndo=()=>S.team?S.team.canUndo(false):undoStack.length>0
export const canRedo=()=>S.team?S.team.canUndo(true):redoStack.length>0
export function undo(redo=false){
  if(S.team)return S.team.undo(redo)
  if(paused)return
  dismiss()
  const from=redo?redoStack:undoStack,to=redo?undoStack:redoStack
  if(!from.length)return
  const saved=from.pop()
  if(saved.delta){
    to.push(applyDeltaEntry(saved))
  }else{
    to.push({snapshot:JSON.stringify(S.doc),page:S.pageId,peek:S.peekId})
    S.doc=JSON.parse(saved.snapshot)
  }
  applyUploads(S.doc,finishedUploads)
  if(!trashed(S.doc,S.doc.pages[saved.page]))S.pageId=saved.page
  S.peekId=!trashed(S.doc,S.doc.pages[saved.peek])?saved.peek:null
  S.rows.clear();S.cell=null;groupKey=''
  if(page())history.replaceState(null,'',locationFor(page()))
  schedule(redo?L('重做','Redo'):L('撤销','Undo'))
  S.render()
}
async function conflict(){
  const head=await S.store.load()
  if(!head.doc)throw Error('无法读取最新版本')
  const mine=clone(S.doc)
  const merged=mergeChanges(S.base,mine,head.doc)
  if(!merged.conflicts.length){
    S.base=head.doc;S.rev=head.rev;S.doc=merged.doc
    clearHistory()
    S.render()
    schedule(L('合并改动','Merged changes'))
    return
  }
  paused=true
  setStatus('conflict')
  await S.store.draft({base:S.rev,doc:mine,label:reason}).catch(()=>{})
  const choose=async action=>{
    if(action==='export'){await exportAll(mine);return}
    if(action==='mine'){
      S.doc=merged.doc;S.base=head.doc;S.rev=head.rev
      paused=false;schedule(L('处理版本冲突','Resolved conflict'))
    }else{
      S.base=head.doc;S.rev=head.rev;S.doc=clone(head.doc)
      storedSerial=serial;paused=false;setStatus('saved')
      await S.store.draft(null)
    }
    if(applyUploads(S.doc,finishedUploads).length)schedule(L('上传附件','Upload attachment'))
    clearHistory()
    closeModal();S.render()
  }
  modal([div('modal-head',h('h2','',L('同一处内容在别处被修改','This content also changed elsewhere'))),
    div('modal-body',L('请选择保留哪个版本。可以先下载当前草稿，另一个版本仍可在历史记录中找到。','Choose a version to keep. Download a draft first if needed.'),
      div('spacer'),item('download',L('导出我的草稿','Export my draft'),()=>choose('export').catch(fail)),
      item('history',L('使用最新保存的版本','Use latest saved version'),()=>choose('theirs')),
      item('edit',L('冲突处保留我的修改','Keep my edits for conflicting fields'),()=>choose('mine')))],
      {width:470,strict:true,cls:'strict'})
}
export async function flush(){
  if(S.team)return S.team.flush()
  clearTimeout(saveTimer)
  if(!changed()||paused)return
  if(saving){await saving;if(changed()&&!paused&&S.status!=='offline')return flush();return}
  const target=serial,snapshot=clone(S.doc),base=S.rev,label=reason
  saving=(async()=>{
    try{
      const result=await S.store.commit(base,snapshot,label,S.base)
      if(result.conflict){await conflict();return}
      connectionStatus(true);S.rev=result.rev;S.base=snapshot;storedSerial=target;retryDelay=1600
      if(!changed()){
        setStatus('saved')
        S.store.draft(null).catch(()=>{})
      }
    }catch(err){
      setStatus('offline',err.message)
      keepDraft()
      clearTimeout(saveTimer)
      saveTimer=setTimeout(flush,retryDelay)
      retryDelay=Math.min(retryDelay*2,22000)
    }
  })()
  try{await saving}finally{
    saving=null
    if(changed()&&S.status==='saving'){clearTimeout(saveTimer);saveTimer=setTimeout(flush,180)}
  }
}
function clearHistory(){
  undoStack=[];redoStack=[];groupKey='';S.cell=null;S.rows.clear()
  if(!paused)finishedUploads.clear()
}
async function checkOtherTab(){
  if(S.disconnected&&!document.hidden&&!await checkConnection())return
  if(!S.store||!S.doc||document.hidden||changed()||saving||paused||checking||S.uploads||isModal()||hasPop())return
  if(document.activeElement?.matches('input,textarea,[contenteditable=true],[contenteditable=plaintext-only]')||[...document.querySelectorAll<HTMLMediaElement>('video,audio')].some(e=>!e.paused))return
  checking=true
  try{
    const rev=await S.store.revision()
    connectionStatus(true)
    if(rev!==S.rev){
      const head=await S.store.load()
      if(!changed()&&!saving&&!paused&&head.doc){
        S.doc=validateDoc(head.doc);S.rev=head.rev;S.base=clone(S.doc)
        clearHistory();S.render();toast(L('已载入其他窗口的修改','Loaded changes from another window'))
      }
    }
  }catch{connectionStatus(false)}finally{checking=false}
}
export async function initialize(){
  if(S.team)return S.team.initialize()
  S.store=await NotebookStore.open()
  if(S.store.config.authenticated){
    if('BroadcastChannel' in window){
      const channel=new BroadcastChannel('inkstone-logout')
      channel.onmessage=()=>{if(!changed()&&!S.uploads)location.replace('/')}
    }
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
    document.addEventListener('ink:login-required',()=>{
      if(!changed()&&!S.uploads)location.reload()
      else toast(L('登录已过期，请在新标签页重新登录','Sign in again in another tab'),L('登录','Sign in'),()=>window.open('/','_blank','noopener'),10000)
    })
  }
  let head=await S.store.load()
  if(!head.doc){
    const sample=exampleWorkspace()
    const saved=await S.store.commit(0,sample,L('初始工作区','Initial workspace'))
    head=saved.conflict?await S.store.load():{doc:sample,rev:saved.rev}
  }
  S.doc=validateDoc(head.doc);S.base=clone(S.doc);S.rev=head.rev
  setStatus('saved')
  window.addEventListener('beforeunload',e=>{
    if($('#pop .cell-input')||$('#pop .date-pop'))dismiss()
    if(changed()||S.uploads>0){keepDraft();flush();e.preventDefault();e.returnValue=''}
  })
  window.addEventListener('pagehide',()=>{keepDraft();flush()})
  window.addEventListener('online',()=>{checkConnection();flush()})
  document.addEventListener('visibilitychange',()=>document.hidden?flush():checkOtherTab())
  window.addEventListener('focus',checkOtherTab)
  setInterval(checkOtherTab,12000)
  const drafts=(await S.store.drafts().catch(()=>[])).filter(x=>!same(x.doc,S.doc))
  if(drafts.length)setTimeout(()=>toast(L('发现尚未同步的草稿','Unsynced drafts found'),L('查看','Review'),showHistory,9000),700)
}
export async function exportAll(doc=S.doc){
  const result=await S.store.backup(clone(doc),(n,total)=>toast(L('正在打包附件 ','Packing files ')+(n+1)+' / '+total))
  download(result,workspaceName(doc)+'-'+new Date().toISOString().slice(0,10)+'.ink')
  toast(L('备份已导出，包含页面和附件','Exported pages and media'))
}
export function replaceWorkspace(doc: any, label?: any){
  validateDoc(doc)
  if(S.team)return S.team.importCopy(doc)
  dismiss();closeModal()
  change(label,()=>{S.doc=clone(doc);S.peekId=null;S.expanded=null;S.rows.clear();S.cell=null
    S.pageId=(!trashed(doc,doc.pages[S.pageId])?S.pageId:null)||doc.home||pages(doc,false)[0]?.id||null
  },true,null)
  if(page())history.replaceState(null,'',locationFor(page()))
  flush()
}
export async function showHistory(){
  if(S.team)return S.team.history(editing())
  try{
    await flush()
    const list=await S.store.history()
    const drafts=(await S.store.drafts()).filter(d=>!same(d.doc,S.doc))
    async function preview(m,draft){
      const doc=draft?m.doc:(await S.store.load(m.rev)).doc
      const items=pages(doc,false)
      const run=()=>{replaceWorkspace(doc,L('恢复版本','Restored version'));if(draft)S.store.draft(null,m.tab)}
      modal([modalHead(L('恢复整个工作区','Restore entire workspace')),
        div('modal-body',prettyTime(m.edited||m.time,true)+' · '+items.length+L(' 个页面',' pages'),
          div('preview-history',items.slice(0,12).map(p=>div('preview-item',p.icon||'　',title(p)))),
          L('此操作会替换当前工作区。还原前的内容仍可在历史版本中找到。','This replaces the workspace. The prior version remains in history.')),
        div('modal-foot',btn('back',L('返回','Back'),showHistory),btn('download',L('导出','Export'),()=>exportAll(doc).catch(fail),'btn border'),btn(null,L('恢复','Restore'),run,'btn primary'))],{width:510})
    }
    modal([modalHead(L('工作区历史版本','Version history')),div('modal-body stack',
      drafts.length?label(L('未同步的草稿','Unsynced drafts')):null,
      drafts.map(d=>item('edit',d.label||L('草稿','Draft'),()=>preview(d,true).catch(fail),prettyTime(d.time,true))),
      label(L('自动保存的版本','Saved versions')),
      list.map(m=>item(m.rev===S.rev?'check':'history',m.label||'#'+m.rev,()=>preview(m,false).catch(fail),prettyTime(m.edited,true)+' · v'+m.rev)))],{width:520})
  }catch(err){fail(err)}
}
