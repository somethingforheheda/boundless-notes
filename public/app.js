import {S,initialize,change,title,page,editing,undo,flush,pageURL,locationFor,showHistory,exportAll} from './state.js'
import {pages,trashed,ancestors,clamp} from './model.js'
import {$,$$,h,div,span,btn,ib,icon,grow,pref,preferences,initUI,toast,fail,copyText,modal,closeModal,isModal,hasPop,dismiss,stop,dragResize,tip,L} from './ui.js'
import {setupNav,renderSidebar,renderBar,topActions,sidebarClosed,search,recordVisit} from './navigation.js'
import {setupDB,renderDatabase,refreshDatabase} from './database.js'
import {setupEditor,documentView,jumpTo} from './editor.js'
import {caret} from './rich.js'
import {setupTransfer} from './transfer.js'
import {reconcileUploads} from './media.js'

import {peekIn,peekOut,reveal,editorPositions,editorMove,setupBack} from './motion.js'
const small=()=>matchMedia('(max-width:760px)').matches
function route(){
  const [id,params]=location.hash.replace(/^#\/?/,'').split('?')
  const args=new URLSearchParams(params)
  const p=Object.hasOwn(S.doc.pages,id)?S.doc.pages[id]:null
  const view=args.get('view'),block=args.get('block')
  if(p&&!trashed(S.doc,p)){
    if(view&&block&&p.blocks.find(b=>b.id===block)?.views?.some(v=>v.id===view)){pref.views[block]=view;preferences()}
    navigate(p,{block,history:false,expanded:args.get('db')})
  }else navigate(currentHome(),{replace:true})
}
function currentHome(){
  const active=S.doc.pages[S.doc.home]
  return trashed(S.doc,active)?pages(S.doc,false)[0]:active
}
let peekRevision=0,peekOrigin=null
function navigate(p,opts={}){
  clearTimeout(S.hoverTimer)
  S.releaseBlocks?.()
  if(S.pageId!==p?.id)S.store.release()
  dismiss()
  if(isModal())closeModal()
  if(p&&trashed(S.doc,p))p=currentHome()
  S.peekId=null;S.peekFrom=null;S.expanded=null;S.cell=null;S.rows.clear()
  S.pageId=p?.id||null
  recordVisit(p&&!p.template&&opts.history!==false?p.id:null,opts.fromRecents)
  if(p){
    if(!p.template&&opts.history!==false){
      const hash=locationFor(p,opts.block?{block:opts.block}:{})
      if(opts.replace)history.replaceState(null,'',hash)
      else if(location.hash!==hash)history.pushState({boundlessBack:true},'',hash)
    }
    if(opts.expanded)S.expanded=p.blocks.find(b=>b.id===opts.expanded&&b.type==='database')
  }
  $('#workspace').classList.remove('float')
  if(small())sidebarClosed(true)
  S.render('reset')
  if(p&&opts.focus)queueMicrotask(()=>caret($('.page-title',$('#scroll')),'all'))
  if(p&&opts.block)requestAnimationFrame(()=>jumpTo(p,opts.block))
}
function expandDB(p,b){
  if(S.expanded){navigate(p,{block:b.id});return}
  if(S.peekId)S.peekId=null
  S.pageId=p.id;S.expanded=b;S.cell=null
  history.pushState({boundlessBack:true},'',locationFor(p,{db:b.id}))
  S.render('reset')
}
function closePeek(){
  if(!S.peekId)return
  dismiss()
  S.peekId=null;S.peekFrom=null;S.cell=null
  peekOut($('#peek'))
  if(peekRevision!==S.editSerial)render()
  else $$('.db-cell.focused,.db-cell.in-range').forEach(el=>el.classList.remove('focused','in-range'))
  if(peekOrigin?.isConnected)peekOrigin.focus({preventScroll:true})
  peekOrigin=null
}
function openRow(p,opts={}){
  if(!p||trashed(S.doc,p))return
  dismiss()
  if(opts.mode==='full'||p.id===S.pageId||!p.db)return navigate(p,opts)
  if(!S.peekId){peekRevision=S.editSerial;peekOrigin=document.activeElement}
  S.peekId=p.id
  S.peekMode=opts.mode||S.peekMode||'side'
  S.peekFrom=opts.ctx?.b.id||null
  S.cell=null
  renderPeek()
  if(opts.focus)queueMicrotask(()=>caret($('#peek .page-title'),'all'))
}
function stepPeek(n){
  const p=S.doc.pages[S.peekId],ctx=S.context(S.peekFrom)
  if(!p)return
  const candidates=ctx?.rows||S.doc.dbs[p.db]?.order.map(id=>S.doc.pages[id]).filter(x=>x&&!x.trash)||[]
  const i=candidates.indexOf(p)
  if(i>=0&&candidates[i+n])openRow(candidates[i+n],{ctx,mode:S.peekMode})
}
function renderPeek(){
  const root=$('#peek'),p=S.doc.pages[S.peekId]
  if(!p||trashed(S.doc,p)){S.peekId=null;peekOut(root);return}
  const previous=$('.peek-scroll',root)
  const prevTop=previous?.querySelector('[data-doc]')?.dataset.doc===p.id?previous.scrollTop:0
  const center=S.peekMode==='center'
  const bar=div('peek-bar',
    ib(center?'x':'expand',tip(L('关闭','Close'),'Esc'),closePeek),
    ib('maximize',L('整页打开','Open as full page'),()=>navigate(p)),
    ib(center?'panelRight':'panel',L('切换预览方式','Change peek mode'),()=>{S.peekMode=center?'side':'center';renderPeek()}),
    ib('up',L('上一条','Previous page'),()=>stepPeek(-1),'desktop',16),ib('down',L('下一条','Next page'),()=>stepPeek(1),'desktop',16),
    grow(),topActions(p))
  const resize=div('peek-resize')
  resize.onpointerdown=e=>{
    const start=$('.peek-panel').offsetWidth
    dragResize(e,dx=>{pref.resizedPeek=true;pref.width=clamp(start-dx,380,Math.min(innerWidth*.95,1300));document.documentElement.style.setProperty('--peek',pref.width+'px')},preferences)
  }
  const panel=div('peek-panel',center?null:resize,bar,div('scroller peek-scroll',documentView(p,true)))
  const overlay=h('div',{class:'peek-overlay'+(center?' center':''),onpointerdown:e=>{if(e.target===overlay){e.preventDefault();closePeek()}}},panel)
  root.replaceChildren(overlay)
  if(prevTop)$('#peek .peek-scroll').scrollTop=prevTop
  peekIn(overlay,center,p.id,closePeek)
}
let titleObserver
function followTitle(scroll){
  titleObserver?.disconnect()
  const title=scroll.querySelector('.page-title')
  const bar=$('#bar')
  bar.classList.toggle('past-title',!title||scroll.scrollTop>0)
  if(!title)return
  titleObserver=new IntersectionObserver(([entry])=>{
    if(entry.target.isConnected)bar.classList.toggle('past-title',entry.boundingClientRect.bottom<=scroll.getBoundingClientRect().top)
  },{root:scroll})
  titleObserver.observe(title)
}
function render(mode=true){
  if(!S.doc)return
  reconcileUploads()
  if(typeof mode==='string'&&mode.startsWith('db:')){
    refreshDatabase(mode.slice(3));return
  }
  if(trashed(S.doc,page()))S.pageId=currentHome()?.id||null
  const p=page()
  renderSidebar();renderBar()
  if(mode==='nav'){
    if(S.peekId)renderPeek()
    return
  }
  S.releaseBlocks?.()
  const scroll=$('#scroll')
  const top=mode==='reset'?0:scroll.scrollTop,prev=mode==='reset'?0:$('#peek .peek-scroll')?.scrollTop||0
  const before=mode==='reset'?null:editorPositions(scroll)
  const beforePeek=S.peekId&&mode!=='reset'?editorPositions($('#peek')):null
  const offsets=new Map($$('[data-scroll-key]').map(x=>[x.dataset.scrollKey,x.scrollLeft]))
  S.clearContexts()
  if(!p){
    scroll.replaceChildren(div('empty-state',icon('page',39),L('还没有页面','No pages yet'),btn('plus',L('新建页面','New page'),()=>S.newPage(),'btn primary')))
  }else{
    if(S.expanded)S.expanded=p.blocks.find(b=>b.id===S.expanded.id)
    if(S.expanded){
      const root=h('article',{class:'doc full expanded-doc','data-doc':p.id},div('page-content',renderDatabase(p,S.expanded,true)))
      scroll.replaceChildren(root)
    }else scroll.replaceChildren(documentView(p))
  }
  renderPeek()
  if(mode!=='reset')for(const el of $$('[data-scroll-key]'))el.scrollLeft=offsets.get(el.dataset.scrollKey)||0
  scroll.scrollTop=top
  followTitle(scroll)
  if(S.peekId&&$('#peek .peek-scroll'))$('#peek .peek-scroll').scrollTop=prev
  if(mode==='reset'){
    scroll.style.translate=''
    reveal(scroll.firstElementChild,small()?12:0,small()?0:7,225)
  }
  else{
    editorMove(before,scroll)
    if(beforePeek)editorMove(beforePeek,$('#peek'))
  }
}
function keys(e){
  if(!S.doc||e.defaultPrevented||e.isComposing||e.keyCode===229)return
  if(isModal()||hasPop())return
  const mod=e.metaKey||e.ctrlKey,key=e.key.toLowerCase()
  if(key==='escape'){
    if(S.peekId){stop(e);closePeek()}
    else if(S.expanded){stop(e);navigate(page(),{block:S.expanded.id})}
    else if(small())sidebarClosed(true)
    return
  }
  if(!mod)return
  if(key==='p'&&!e.shiftKey||key==='k'&&!e.shiftKey){stop(e);search();return}
  if(key==='n'&&!e.shiftKey){stop(e);S.newPage();return}
  if(key==='\\'){stop(e);sidebarClosed(!$('#workspace').classList.contains('closed'));return}
  if(key==='s'&&!e.shiftKey){stop(e);flush();return}
  if(key==='l'&&e.shiftKey&&editing()){stop(e);copyText(pageURL(editing()));return}
  if(key==='/'&&e.shiftKey){stop(e);S.shortcuts();return}
  if(e.target.closest('input,textarea,select'))return
  if(key==='z'||key==='y'){stop(e);undo(e.shiftKey||key==='y')}
  if(S.peekId&&e.ctrlKey&&e.shiftKey&&['k','j'].includes(key)){stop(e);stepPeek(key==='j'?1:-1)}
}
async function start(){
  initUI()
  Object.assign(S,{render,navigate,openRow,expandDB,closePeek})
  await initialize()
  setupNav();setupDB();setupEditor();setupTransfer()
  setupBack(()=>history.state?.boundlessBack&&!S.peekId&&!hasPop()&&!isModal(),()=>history.back())
  $('#workspace').hidden=false
  route()
  $('#boot').hidden=true
  window.addEventListener('popstate',route)
  document.addEventListener('keydown',keys)
  // Some page-injected extensions reject their own requests. Do not
  // mislabel those as notebook errors. Preserve network and save errors.
  function report(err){
    const trace=String(err?.stack||'')
    if(/(?:chrome|moz|safari-web)-extension:\/\//.test(trace)&&!trace.includes(location.origin+'/'))return
    fail(err)
  }
  window.addEventListener('unhandledrejection',e=>report(e.reason))
  window.addEventListener('error',e=>{if(e.error)report(e.error)})
}
start().catch(err=>{
  console.error(err)
  $('#workspace').hidden=true
  $('#boot').replaceChildren(icon('alert',30),span('',L('工作区未能打开','Unable to open workspace')),span('note',err.message),btn('refresh',L('重新加载','Reload'),()=>location.reload(),'btn border'))
})
