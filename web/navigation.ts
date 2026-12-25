import {S,change,undo,canUndo,canRedo,title,editing,page,pageURL,showHistory,exportAll,flush,statusText,checkConnection} from './state.js'
import {pageHistory} from './history.js'
import {recentTracker,moveRecent} from './recents.js'
import {workspaceName,pages,ancestors,children,trashed,trashPage,restorePage,restoreDatabase,purgePage,purgeDatabase,movePage,copyPage,newPage,block,createDB,display,dayKey,pageSearchText} from './model.js'
import {$,$$,h,div,span,btn,ib,grow,line,icon,pageIcon,tag,tip,toggle,field,input,select,item,label,note,L,pref,preferences,pop,submenu,closeFlyout,dismiss,toast,fail,modal,modalHead,closeModal,confirmAction,promptText,copyText,dragResize,prettyTime,stop,pos,append,focusSoon} from './ui.js'
import {plain} from './rich.js'

import {setupSideMotion,slideSidebar,pulse,flashCopied,positions,reorder,motionPreference,reveal,animateUI} from './motion.js'
const small=()=>matchMedia('(max-width:760px)').matches
const recent=()=>pref.recent.map(id=>S.doc.pages[id]).filter(p=>p&&!p.template&&!trashed(S.doc,p))
export const recordVisit=recentTracker(pref,
  id=>S.pageId===id&&!trashed(S.doc,page())&&!page().template,
  (id,delayed)=>{
    preferences()
    if(delayed)moveRecent($('#sidebar .recent-pages'),id)
  })
const fav=p=>S.doc.favorites.includes(p?.id)
function favorite(p){
  const adding=!fav(p)
  change(title(p),()=>{
    if(!adding)S.doc.favorites=S.doc.favorites.filter(x=>x!==p.id)
    else S.doc.favorites.push(p.id)
  },'nav',null)
  const btnEl=$(S.peekId===p.id?'#peek .favorite-action':'#bar .favorite-action')
  const svg=btnEl?.querySelector('.ic')
  if(adding){
    pulse(svg,true)
    if(btnEl)animateUI(btnEl,[{boxShadow:'0 0 0 0 rgba(232,185,49,.45)'},{boxShadow:'0 0 0 7px rgba(232,185,49,0)'}],340,'ease-out')
  }else if(svg){
    animateUI(svg,[{transform:'scale(.84)'},{transform:'scale(1)'}],180)
  }
}
function newNote(parent=null,database=false,kind='',initialTitle=''){
  if(S.team&&!S.team.canNew(parent))return
  let p
  change(L('新建页面','New page'),()=>{
    p=newPage(initialTitle,parent?.id||null)
    S.doc.pages[p.id]=p
    if(parent){
      parent.blocks.push(block('page','',{page:p.id}))
      if(!pref.open.includes(parent.id)){pref.open.push(parent.id);preferences()}
    }
    if(database){
      p.database=true;p.full=true
      p.blocks=[createDB(S.doc,p,'')]
    }else{
      if(pref.defaultFull)p.full=true
      if(pref.defaultSmall)p.small=true
    }
    if(kind==='meeting'){
      p.title=dayKey()+' '+L('会议记录','Meeting notes');p.icon='📝'
      p.blocks=[block('h2',L('议题','Agenda')),block('bullet'),block('h2',L('讨论记录','Notes')),block(),block('h2',L('行动项','Action items')),block('todo')]
    }else if(kind==='journal'){
      p.title=dayKey();p.icon='📔'
      p.blocks=[block('h2',L('今天的重点','Focus')),block('todo'),block('h2',L('随想','Thoughts')),block(),block('h2',L('今天的收获','Reflections')),block()]
    }
  },false,parent)
  S.navigate(p,{focus:true})
}
export function trash(p){
  if(!p||p.locked)return
  const parent=S.doc.pages[p.parent]
  change(L('移到回收站','Move to trash'),()=>{trashPage(S.doc,p)},false,p)
  if(S.peekId&&trashed(S.doc,S.doc.pages[S.peekId]))S.peekId=null
  if(trashed(S.doc,page()))S.navigate(!trashed(S.doc,parent)?parent:pages(S.doc,false)[0],{replace:true})
  else S.render()
  toast(L('已移到回收站','Moved to trash'),L('撤销','Undo'),()=>undo())
}
function duplicate(p){
  const rawParent=p.parent&&!p.db?S.doc.pages[p.parent]:null
  const canPlaceInParent=!!rawParent&&!rawParent.locked&&!rawParent.database&&(!S.team||S.team.canEdit(rawParent))
  const targetParent=canPlaceInParent?rawParent:null
  if(S.team&&!S.team.canNew(targetParent))return
  let copy
  change(L('创建副本','Duplicate'),()=>{
    copy=copyPage(S.doc,p,{title:title(p)+L(' 副本',' copy'),locked:false,...(targetParent?{}:{parent:null})})
    if(targetParent){
      const blocks=targetParent.blocks
      const idx=blocks.findIndex(b=>b.page===p.id)
      blocks.splice(idx<0?blocks.length:idx+1,0,block('page','',{page:copy.id}))
    }
  },false,null)
  if(copy)S.navigate(copy)
}
function chooseParent(p){
  const canNestInto=dest=>!dest.locked&&!dest.database&&(!S.team||S.team.canEdit(dest))&&!ancestors(S.doc,dest.id).some(a=>a.id===p.id)
  S.pickPage(L('移动到','Move to'),dest=>{
    if(dest&&!canNestInto(dest))return
    change(L('移动页面','Move page'),()=>{movePage(S.doc,p,dest?.id||null)},true,p)
  },canNestInto,true)
}
function rename(p){
  promptText(L('重命名','Rename'),p.title,v=>change(title(p),()=>{p.title=v.trim();if(p.database&&S.doc.dbs[p.blocks[0]?.db])S.doc.dbs[p.blocks[0].db].title=p.title},true,p))
}
function editedTime(stamp){
  if(!stamp)return ''
  const minutes=Math.max(0,Math.floor((Date.now()-stamp)/60000))
  const relative=new Intl.RelativeTimeFormat(L('zh-CN','en-US'),{numeric:'auto'})
  if(minutes<1)return L('刚刚','just now')
  if(minutes<60)return relative.format(-minutes,'minute')
  if(minutes<1440)return relative.format(-Math.floor(minutes/60),'hour')
  if(minutes<10080)return relative.format(-Math.floor(minutes/1440),'day')
  return prettyTime(stamp)
}
function pageMenuMeta(p){
  let count=0
  for(const b of p.blocks)for(const text of [plain(b.html||''),b.caption||'',...(b.cells||[]).flat().map(plain)])
    count+=Array.from(text.replace(/\s/g,'')).length
  const last=div('page-menu-date',prettyTime(p.updated,true))
  const footer=div('page-menu-meta',span('meta',L('上次编辑日期','Last edited')),
    last,span('meta',L('正文 ','Content: ')+count+L(' 字',' characters')))
  if(S.team?.lastEdit)void S.team.lastEdit(p).then(edit=>{
    if(edit?.name&&last.closest('#pop'))last.textContent=edit.name+' · '+prettyTime(edit.stamp||p.updated,true)
  })
  return footer
}
function pageMenu(p,target,short=false){
  const footer=pageMenuMeta(p)
  if(S.team?.restrictedMenu(p,target,footer))return
  const r=pos(target)
  const open=()=>pageMenu(p,r,short)
  const fontRow=div('font-row',...[['default',L('默认','Default')],['serif',L('衬线','Serif')],['mono',L('等宽','Mono')]].map(([id,text])=>{
    const b=btn(null,[span('font-preview','Ag'),span('',text)],()=>{change(title(p),()=>p.font=id,true,p);open()},'font-btn '+id+((p.font||'default')===id?' selected':''))
    return b
  }))
  fontRow.dataset.search=L('字体','Font')
  const locked=!!p.locked
  const actions=nodes=>nodes.flat(Infinity).filter(n=>n instanceof HTMLElement&&!n.matches('.line'))
  const renameItems=locked?[]:[item('pen',L('重命名','Rename'),()=>rename(p)),item('smile',L('更换图标','Change icon'),()=>S.emoji(p,r))]
  const appearance=actions([!short&&!p.database&&!locked?[fontRow,toggle(L('小号文本','Small text'),p.small,v=>change(title(p),()=>p.small=v,true,p),'paragraph'),
      toggle(L('全宽','Full width'),p.full,v=>change(title(p),()=>p.full=v,true,p),'maximize')]:null,!short?renameItems:null])
  const ai=short?[]:actions([S.team?.ai.pageItems(p)])
  const collaboration=actions([S.team?.pageItems(p,true)])
  const common=actions([
    item('link',L('复制链接','Copy link'),()=>copyText(pageURL(p)),'⌘ ⇧ L'),
    !short?item('code',L('复制页面内容','Copy page content'),()=>S.copyMarkdown(p),'Markdown'):null,
    short?renameItems:null,
    item('duplicate',L('创建副本','Duplicate'),()=>duplicate(p)),
    !p.db&&!locked?item('corner',L('移动到','Move to'),()=>chooseParent(p)):null,
    item('history',L('版本历史','Version history'),()=>S.team?S.team.history(p):pageHistory(p))
  ])
  const management=actions([
    !short?item('upload',L('导入','Import'),()=>S.importFiles(p)):null,
    item('download',L('导出页面','Export page'),()=>S.export(p)),
    toggle(L('锁定页面','Lock page'),locked,v=>{dismiss();change(title(p),()=>p.locked=v,true,p)},'lock'),
    !locked?item('trash',L('移到回收站','Move to trash'),()=>trash(p),null,'danger'):null
  ])
  const other=actions([
    !short?item('monitor',L('打印或另存为 PDF','Print or save as PDF'),()=>window.print()):null,
    item('star',fav(p)?L('取消收藏','Remove from favorites'):L('添加到收藏','Add to favorites'),()=>favorite(p)),
    !p.db&&S.doc.home!==p.id?item('home',L('设为主页','Set as home'),()=>change(title(p),()=>S.doc.home=p.id,'nav',null)):null,
    !short&&S.store.private?item('id',L('复制页面 ID','Copy page ID'),()=>copyText(p.id)):null,
    !short&&matchMedia('(max-width:680px)').matches?S.mobilePageActions(p,r):null,
    !short?[item('undo',L('撤销','Undo'),()=>undo(false),'⌘ Z',canUndo()?'':'unavailable'),item('redo',L('重做','Redo'),()=>undo(true),'⌘ ⇧ Z',canRedo()?'':'unavailable')]:null
  ])
  const body=div('page-menu-actions')
  const searchable=[...common,...appearance,...ai,...collaboration,...management,...other]
  const searchBox=input('',L('搜索操作…','Search actions…'),draw,{autocomplete:'off'})
  const viewHeight=window.visualViewport?.height||innerHeight
  const compact=viewHeight<600,veryCompact=viewHeight<550
  let menu
  function draw(){
    closeFlyout(false,true)
    body.replaceChildren()
    searchable.forEach(node=>node.classList.remove('current'))
    const query=searchBox.value.trim().toLowerCase()
    if(query){
      const matches=searchable.filter(node=>
        [node.textContent,node.dataset.search,node.getAttribute('aria-label')].join(' ').toLowerCase().includes(query))
      append(body,matches.length?matches:note(L('没有找到操作','No matching actions')))
      $('.item:not(.unavailable)',body)?.classList.add('current')
    }else{
      append(body,common,
        appearance.length||ai.length?[line(),appearance.length?submenu('type',L('外观和布局','Appearance & layout'),()=>appearance):null,
          ai.length?submenu('bulb',L('与 AI 一起使用','Use with AI'),()=>ai):null]:null,
        collaboration.length&&!veryCompact?[line(),compact?submenu('group',L('协作与通知','Collaboration & alerts'),()=>collaboration):collaboration]:null,
        !veryCompact?[line(),management]:null,
        line(),submenu('more',L('更多','More'),()=>veryCompact?[collaboration.length?[collaboration,line()]:null,management,line(),other]:other))
    }
    menu?.reposition()
  }
  draw()
  menu=pop(r,[!short?div('page-menu-search',icon('search',15),searchBox):null,body,line(),footer],
    {align:'right',width:290,cls:'page-menu',sheet:true,focus:!short&&!small()?searchBox:null})
}
async function signOut(){
  if(S.team)return S.team.logout()
  try{
    await flush()
    if(S.uploads||S.status!=='saved')return toast(L('请等待笔记和附件保存完成。','Wait for notes and uploads to finish saving.'))
    const response=await fetch('/logout',{method:'POST',headers:{'X-Boundless':'1','Content-Type':'application/json'},body:'{}'})
    if(!response.ok)throw Error(L('未能退出登录','Sign out failed'))
    if('BroadcastChannel' in window)new BroadcastChannel('inkstone-logout').postMessage('logout')
    location.replace('/')
  }catch(error){fail(error)}
}
function workspaceMenu(target){
  if(S.team&&!S.team.public&&S.team.workspaceMenu)return S.team.workspaceMenu(target)
  const r=pos(target)
  pop(r,[
    S.team?.accountItems(),label(workspaceName(S.doc)),div('workspace-info',icon(S.store.private?'server':'monitor',20),
      div('stack',span('',S.store.private?L('私有工作区','Private workspace'):L('浏览器工作区','Browser workspace')),
        span('note',S.store.config.authenticated?L('通过 HTTPS 保存到服务器','Saved via HTTPS'):S.store.private?L('通过 SSH 保存到服务器','Saved on the server via SSH'):L('仅保存在此浏览器。清除网站数据前请先导出。','Stored here only. Back up before clearing site data.')))),
    S.store.config.authenticated?item('lock',L('退出登录','Sign out'),signOut):null,
    S.team&&!S.team.admin?null:item('pen',L('工作区名称','Workspace name'),()=>promptText(L('工作区名称','Workspace name'),workspaceName(S.doc),v=>{if(v.trim())change(v,()=>S.doc.name=v.trim(),'nav',null)})),
    line(),label(L('外观','Appearance')),div('choices',...[
      ['sun','light',L('浅色','Light')],['moon','dark',L('深色','Dark')],['monitor','system',L('系统','System')]
    ].map(([ic,mode,txt])=>btn(ic,txt,()=>{pref.theme=mode;preferences();workspaceMenu(r)},'btn '+(pref.theme===mode?'active':'')))),
    toggle(L('减少动态效果','Reduce motion'),!!pref.reduceMotion,on=>{pref.reduceMotion=on;preferences();motionPreference(on)}),
    item('language',L('界面语言','Language'),()=>{pref.lang=pref.lang==='zh'?'en':'zh';preferences();S.render()},L('English','简体中文')),
    line(),item('book',L('模板中心','Templates'),()=>S.templates?.()),
    item('upload',L('导入文件或备份','Import files or backup'),()=>S.importFiles(page())),
    item('archive',L('导出 Markdown 和附件','Export Markdown & media'),()=>S.exportReadable()),
    item('download',L('导出完整备份','Back up workspace'),()=>exportAll().catch(fail)),
    item('code',L('AI 工具与 Markdown','AI tools & Markdown'),()=>S.aiTools(editing())),
    item('history',L('工作区历史版本','Version history'),showHistory),item('trash',L('回收站','Trash'),trashView)
  ],{width:281,above:true,sheet:true})
}
function sidebarMore(target){
  const canCreate=!S.team||!!S.team.info?.canCreate
  pop(target,[
    item('library',L('页面库','Library'),()=>search('',{library:true})),
    item('book',L('模板中心','Templates'),()=>S.templates?.()),
    canCreate?item('table',L('新建数据库','New database'),()=>newNote(null,true)):null,
    canCreate?item('upload',L('导入','Import'),()=>S.importFiles(page())):null,
    item('download',L('导出完整备份','Back up workspace'),()=>exportAll().catch(fail)),
    item('code',L('AI 工具与 Markdown','AI tools & Markdown'),()=>S.aiTools(editing())),
    item('history',L('历史版本','Version history'),showHistory),
    canCreate?item('trash',L('回收站','Trash'),trashView):null
  ],{above:true})
}
function shortcutHelp(){
  const commands=[
    ['⌘ / Ctrl  K',L('全局搜索','Search workspace')],['⌘ / Ctrl  N',L('新建页面（浏览器可能保留此快捷键）','New page (browser may reserve this shortcut)')],
    ['⌘ / Ctrl  \\',L('显示或收起侧栏','Toggle sidebar')],['⌘ / Ctrl  ,',L('打开设置','Open settings')],['⌘ / Ctrl  Z',L('撤销','Undo')],['⌘ / Ctrl  ⇧ Z',L('重做','Redo')],
    ['⌘ / Ctrl  ⇧ L',L('复制页面链接','Copy link')],['/',L('插入内容块','Insert a block')],['@',L('提及页面','Mention a page')],
    ['#  ##  ###',L('加空格变成三级标题','Space to create headings')],['-   1.   []   >',L('加空格创建列表、待办或折叠块','Space for lists, to-dos or toggles')],
    ['Tab / ⇧ Tab',L('缩进或取消缩进','Indent or outdent')],['⌘ / Ctrl  D',L('复制当前块','Duplicate block')],
    ['⌘ B / I / U / K',L('加粗、斜体、下划线、链接','Bold, italic, underline, link')],
    ['⌘ / Ctrl  ↵',L('切换待办或打开数据库行','Toggle to-do or open row')],['Esc',L('退出编辑、关闭弹窗','Stop editing or close')]
  ]
  modal([modalHead(L('快捷键','Keyboard shortcuts')),div('modal-body',commands.map(([k,v])=>div('shortcut-row',span('',v),h('kbd','',k))))],{width:500})
}
function trashView(initialQuery = '', initialKind = 'all'){
  const list=div('trash-list')
  const filters=div('trash-filters')
  const foot=div('modal-foot trash-foot')
  let kind=initialKind
  const searchBox=input(initialQuery,L('搜索回收站中的页面或数据库…','Search pages or databases in trash…'),render)
  const canRestore=p=>!S.team||!p||S.team.canEdit(p)
  const canPurgePage=p=>!S.team||!p||!!S.team.info?.owners?.[p.id]
  const canPurgeDb=db=>!S.team||S.team.info?.dbRoles?.[db.id]===5
  function originOf(p){
    if(p.db&&S.doc.dbs[p.db])return L('数据库：','Database: ')+(S.doc.dbs[p.db].title||L('未命名数据库','Untitled database'))
    if(p.parent&&S.doc.pages[p.parent])return L('原位置：','From: ')+title(S.doc.pages[p.parent])
    return L('工作区顶层','Workspace root')
  }
  function dbOriginOf(db){
    const host=S.doc.pages[db.page]
    return host?L('所在页面：','In page: ')+title(host):L('独立数据库','Database')
  }
  function render(){
    const term=searchBox.value.trim().toLowerCase()
    const allDbs=Object.values(S.doc.dbs).filter(db=>db.trash&&db.removed).sort((a,b)=>b.trash-a.trash)
    const allPages=Object.values(S.doc.pages).filter(p=>p.trash&&!S.doc.dbs[p.db]?.trash).sort((a,b)=>b.trash-a.trash)
    const totalAll=allDbs.length+allPages.length
    const dbs=allDbs.filter(db=>(db.title||L('数据库','Database')).toLowerCase().includes(term)||dbOriginOf(db).toLowerCase().includes(term))
    const found=allPages.filter(p=>title(p).toLowerCase().includes(term)||originOf(p).toLowerCase().includes(term))
    const showDbs=kind==='pages'?[]:dbs
    const showPages=kind==='dbs'?[]:found

    filters.replaceChildren(...[
      ['all',L('全部','All'),allDbs.length+allPages.length],
      ['pages',L('页面','Pages'),allPages.length],
      ['dbs',L('数据库','Databases'),allDbs.length],
    ].map(([id,txt,n])=>btn(null,txt+' ('+n+')',()=>{kind=id;render()},'btn small trash-chip'+(kind===id?' active':''))))

    const rows=[]
    for(const db of showDbs){
      const host=S.doc.pages[db.page]
      const restorable=canRestore(host)
      const purgeable=canPurgeDb(db)
      rows.push(div('trash-row',icon('table',18),
        div('grow',
          div('truncate',db.title||L('未命名数据库','Untitled database')),
          div('trash-meta',span('',dbOriginOf(db)),span('','·'),span('',prettyTime(db.trash,true)))),
        restorable?ib('undo',L('恢复数据库','Restore database'),()=>{
          change(L('恢复数据库','Restore database'),()=>restoreDatabase(S.doc,db),true,S.doc.pages[db.page])
          render()
        }):null,
        purgeable?ib('trash',L('永久删除数据库','Delete database permanently'),()=>confirmAction(
          L('永久删除数据库？','Permanently delete database?'),
          (db.title||L('未命名数据库','Untitled database'))+L(' 及其全部记录将被彻底移除，无法恢复。',' and all its records will be removed permanently.'),
          ()=>{change(L('永久删除数据库','Delete database permanently'),()=>purgeDatabase(S.doc,db),true,null);trashView(searchBox.value,kind)},
          L('永久删除','Delete permanently'),true,()=>trashView(searchBox.value,kind)),'danger'):null))
    }
    for(const p of showPages){
      const restorable=canRestore(p)
      const purgeable=canPurgePage(p)
      rows.push(div('trash-row',pageIcon(p),
        div('grow',
          div('truncate',title(p)),
          div('trash-meta',span('',originOf(p)),span('','·'),span('',prettyTime(p.trash,true)))),
        restorable?ib('undo',L('恢复','Restore'),()=>{change(L('恢复页面','Restore page'),()=>restorePage(S.doc,p),true,null);render();toast(L('已恢复「'+title(p)+'」','Restored "'+title(p)+'"'),L('打开','Open'),()=>{closeModal();S.navigate(p)})}):null,
        purgeable?ib('trash',L('永久删除','Delete permanently'),()=>confirmAction(
          L('永久删除页面？','Permanently delete?'),
          title(p)+L(' 及其子页面将从工作区彻底移除。',' and its subpages will be removed permanently.'),
          ()=>{change(L('永久删除','Delete permanently'),()=>purgePage(S.doc,p),true,null);trashView(searchBox.value,kind)},
          L('永久删除','Delete permanently'),true,()=>trashView(searchBox.value,kind)),'danger'):null))
    }

    if(!rows.length){
      list.replaceChildren(div('empty-state',icon('trash',32),
        totalAll?L('没有匹配的回收站项目','No matching items in trash'):L('回收站为空','No pages in trash')))
    }else list.replaceChildren(...rows)

    const restorableDbs=showDbs.filter(db=>canRestore(S.doc.pages[db.page]))
    const restorablePages=showPages.filter(p=>canRestore(p))
    const purgeableDbs=allDbs.filter(db=>canPurgeDb(db))
    const purgeablePages=allPages.filter(p=>canPurgePage(p))
    const purgeCount=purgeableDbs.length+purgeablePages.length
    const shownCount=rows.length
    const summaryText=totalAll===shownCount
      ?L('共 '+totalAll+' 项','Total '+totalAll)
      :L('显示 '+shownCount+' / '+totalAll+' 项','Showing '+shownCount+' / '+totalAll)
    const restoreBtn=btn('undo',L('全部恢复','Restore all'),()=>{
      change(L('批量恢复','Restore all'),()=>{
        for(const db of restorableDbs)restoreDatabase(S.doc,db)
        for(const p of restorablePages)restorePage(S.doc,p)
      },true,null)
      toast(L('已恢复 ','Restored ')+(restorableDbs.length+restorablePages.length)+L(' 项',' items'))
      render()
    },'btn border')
    restoreBtn.disabled=restorableDbs.length+restorablePages.length===0
    const skippedOthers=totalAll-purgeCount
    const emptyBtn=btn('trash',L('清空回收站','Empty trash'),()=>confirmAction(
      L('清空回收站？','Empty trash?'),
      L('将永久删除回收站中属于你的 ','Permanently delete your ')+purgeCount+L(' 项内容（含子页面和数据库），此操作不可撤销。',' items (including subpages and databases). This cannot be undone.')+
      (skippedOthers>0?L('（另有 '+skippedOthers+' 项他人所有的共享内容将被保留）',' ('+skippedOthers+' shared items owned by others will be kept.)'):''),
      ()=>{
        change(L('清空回收站','Empty trash'),()=>{
          for(const db of purgeableDbs)purgeDatabase(S.doc,db)
          for(const p of purgeablePages)if(S.doc.pages[p.id])purgePage(S.doc,p)
        },true,null)
        toast(L('已清空回收站','Trash emptied'))
        trashView(searchBox.value,kind)
      },L('清空回收站','Empty trash'),true,()=>trashView(searchBox.value,kind)),'btn border danger')
    emptyBtn.disabled=purgeCount===0
    foot.replaceChildren(span('meta trash-summary',summaryText),grow(),restoreBtn,emptyBtn)
  }
  render()
  modal([modalHead(L('回收站','Trash')),div('modal-body stack',div('trash-toolbar',searchBox,filters),list),foot],{width:620})
}
function contents(p){
  return pageSearchText(S.doc,p)
}
function highlightText(source, q){
  if(!q)return source
  const text=String(source||'')
  const lower=text.toLowerCase(), term=q.toLowerCase()
  const idx=lower.indexOf(term)
  if(idx<0)return text
  const parts: any[]=[]
  let pos=0, found=idx
  while(found>=0&&parts.length<12){
    if(found>pos)parts.push(text.slice(pos,found))
    parts.push(h('mark','search-hit',text.slice(found,found+term.length)))
    pos=found+term.length
    found=lower.indexOf(term,pos)
  }
  if(pos<text.length)parts.push(text.slice(pos))
  return parts
}
export function search(initial='',opts: any = {}){
  const headline=opts.title|| (opts.library?L('页面库','Library'):L('搜索','Search'))
  const all: any[]=pages(S.doc).filter(p=>opts.allow?opts.allow(p):true)
  const box=input(initial,opts.title||L('搜索页面、内容或快捷操作…','Search pages, content or actions…'),draw,{class:'search-box',autocomplete:'off'})
  const results=div('search-results')
  const sort=select([['recent',L('最近访问','Recently visited'),{icon:'history',menuOnly:true}],['edited',L('最后编辑','Last edited'),{icon:'clock',menuOnly:true}],['title',L('按名称','Name'),{icon:'type',menuOnly:true}]],opts.library?'edited':'recent',draw,'search-filter',{label:L('结果排序','Sort results')})
  const kind=select([['all',L('全部','All')],['notes',L('页面','Pages')],['db',L('含数据库','Databases')],['row',L('数据库条目','Database pages')],['fav',L('收藏','Favorites')]].map(([id,name],i)=>[id,name,{icon:['grid','page','table','list','star'][i],menuOnly:true}]),opts.kind||'all',draw,'search-filter',{label:L('内容类型','Content type')})
  const order=recent().map(p=>p.id)
  const textById=new Map()
  const canCreate=!S.team||!!S.team.info?.canCreate
  const quickActions=!opts.pick&&!opts.library?[
    canCreate?{ic:'edit',name:L('新建页面','New page'),hint:'⌘ N',keys:'新建 页面 new page create add',run:()=>newNote()}:null,
    canCreate?{ic:'table',name:L('新建数据库','New database'),hint:'',keys:'新建 数据库 表格 new database table',run:()=>newNote(null,true)}:null,
    {ic:'book',name:L('打开模板中心','Open templates'),hint:'',keys:'模板 中心 templates gallery',run:()=>S.templates?.()},
    S.team&&!S.team.public?{ic:'settings',name:L('打开设置','Open settings'),hint:'⌘ ,',keys:'设置 偏好 账号 成员 settings preferences',run:()=>S.team.settings()}:null,
    S.team&&!S.team.public?{ic:'inbox',name:L('打开收件箱','Open inbox'),hint:'',keys:'收件箱 通知 inbox notifications',run:()=>S.team.openInbox?.()}:null,
    S.team&&!S.team.public&&canCreate?{ic:'plus',name:L('新建工作空间','New workspace'),hint:'',keys:'新建 工作空间 workspace create',run:()=>S.team.createWorkspace?.()}:null,
    S.team&&!S.team.public?{ic:'panel',name:L('自定义侧边栏','Customize sidebar'),hint:'',keys:'自定义 侧边栏 sidebar customize',run:()=>S.team.customizeSidebar?.()}:null,
    {ic:pref.theme==='dark'?'sun':'moon',name:pref.theme==='dark'?L('切换到浅色外观','Switch to light mode'):L('切换到深色外观','Switch to dark mode'),hint:'',keys:'主题 外观 深色 浅色 暗黑 dark light theme appearance',run:()=>{pref.theme=pref.theme==='dark'?'light':'dark';preferences()}},
    canCreate?{ic:'upload',name:L('导入文件','Import files'),hint:'',keys:'导入 import markdown csv zip ink',run:()=>S.importFiles(page())}:null,
    page()?{ic:'download',name:L('导出当前页面','Export current page'),hint:'',keys:'导出 export markdown html pdf',run:()=>S.export(page())}:null,
    canCreate?{ic:'trash',name:L('打开回收站','Open trash'),hint:'',keys:'回收站 删除 trash deleted restore',run:()=>trashView()}:null,
    {ic:'help',name:L('键盘快捷键','Keyboard shortcuts'),hint:'⌘ ⇧ /',keys:'快捷键 帮助 shortcuts help keyboard',run:()=>shortcutHelp()},
  ].filter(Boolean):[]
  function draw(){
    results.replaceChildren()
    const rawQ=box.value.trim(), q=rawQ.toLowerCase()
    if(opts.root&&!q)results.append(item('home',workspaceName(S.doc),()=>{closeModal();opts.pick(null)}))
    let matches=[]
    for(const p of all){
      if(kind.value==='row'&&!p.db||kind.value==='notes'&&p.db||kind.value==='db'&&!p.blocks.some(b=>b.type==='database')||kind.value==='fav'&&!fav(p))continue
      const name=title(p).toLowerCase()
      let score=0,detail=''
      if(q&&!name.includes(q)){
        if(!textById.has(p.id))textById.set(p.id,contents(p))
        const s=textById.get(p.id),at=s.toLowerCase().indexOf(q)
        if(at<0)continue
        score=2;detail=(at>20?'…':'')+s.slice(Math.max(0,at-20),at+80)
      }else if(q&&!name.startsWith(q))score=1
      const i=order.indexOf(p.id)
      matches.push({p,score,detail,index:i<0?9999:i})
    }
    matches.sort((a,b)=>a.score-b.score||(sort.value==='title'?title(a.p).localeCompare(title(b.p),'zh'):sort.value==='recent'?a.index-b.index||b.p.updated-a.p.updated:b.p.updated-a.p.updated))
    const matchedActions=q&&quickActions.length?quickActions.filter(a=>(a.name+' '+a.keys).toLowerCase().includes(q)).slice(0,5):[]
    if(matches.length||!matchedActions.length){
      results.append(label(q?L('页面','Pages')+' · '+matches.length:sort.options[sort.selectedIndex].text))
    }
    let count=0
    function more(){
      for(const {p,detail} of matches.slice(count,count+80)){
        const trail=ancestors(S.doc,p.id).slice(0,-1).map(title).join(' / ')
        const row=item(pageIcon(p,20),div('grow',div('truncate result-name',highlightText(title(p),q)),div('truncate result-sub',detail?highlightText(detail,q):(trail||workspaceName(S.doc)))),
          ()=>{closeModal();if(opts.pick)opts.pick(p);else S.navigate(p)},prettyTime(p.updated),'search-item')
        results.append(row)
      }
      count+=80
      if(matches.length>count)results.append(btn(null,L('显示更多','Show more'),(e,b)=>{b.remove();more()},'btn subtle'))
    }
    more()
    if(matchedActions.length){
      results.append(label(L('快捷操作','Quick actions')))
      for(const a of matchedActions){
        results.append(item(a.ic,span('truncate',highlightText(a.name,q)),()=>{closeModal();a.run()},a.hint||null,'search-action'))
      }
    }
    if(!opts.pick&&q&&canCreate&&!matches.some(m=>title(m.p).toLowerCase()===q)){
      results.append(item('plus',L('新建页面「'+rawQ+'」','Create page "'+rawQ+'"'),()=>{closeModal();newNote(null,false,'',rawQ)},L('新页面','New'),'search-create'))
    }
    if(!matches.length&&!matchedActions.length&&!opts.root&&!(q&&canCreate&&!opts.pick))results.append(div('empty-state',icon('search',26),L('没有找到匹配的页面','No matching pages')))
    $('.item',results)?.classList.add('current')
  }
  draw()
  modal([div('search-line',icon('search',22),box,ib('x',L('关闭','Close'),closeModal)),
    div('search-options',kind,sort,grow(),span('meta',headline)),
    S.team&&!S.team.public&&!opts.pick?btn('bulb','用 AI 查询所选来源',()=>S.team.ai.chat(undefined,{prompt:box.value,search:true}),'item'):null,results,
    div('search-footer',span('',L('↑↓ 选择　↵ 打开　Esc 关闭','↑↓ Select　↵ Open　Esc Close')),grow(),icon('page',15),workspaceName(S.doc))
  ],{cls:'search-modal',width:680,arrows:true,focus:box,title:headline})
}
let toggledTree: {id: string, opened: boolean} | null = null
function sidePage(p,section,depth=0,tree=section==='tree',parentKey=''){
  const isOpen=pref.open.includes(p.id)
  const sub=tree?children(S.doc,p.id).filter(child=>!S.team||!S.team.info.areas[child.id]||
    S.team.info.areas[child.id]===S.team.info.areas[p.id]):[]
  const viewList=p.database?p.blocks[0]?.views||[]:[]
  const expandable=tree&&depth<=12&&(sub.length>0||viewList.length>0)
  const go=()=>S.navigate(p,{fromRecents:section==='recent'})
  const arrow=expandable
    ?btn(null,[span('normal-icon',pageIcon(p,18)),span('hover-arrow',icon(isOpen?'down':'right',14))],()=>{
      toggledTree={id:p.id,opened:!isOpen}
      pref.open=isOpen?pref.open.filter(id=>id!==p.id):[...pref.open,p.id]
      preferences();renderSidebar()
    },'side-ico',L('展开或收起','Toggle'))
    :h('span',{class:'side-ico','aria-hidden':'true'},pageIcon(p,18))
  const row=h('div',{class:'side-page'+(S.pageId===p.id&&!S.expanded?' active':'')+(expandable?' tree':''),style:{paddingLeft:'calc(var(--side-indent, 8px) + '+(depth*18)+'px)'},
    draggable:!p.db&&!p.locked,'data-page':p.id,'data-parent-id':parentKey||null,'data-motion-id':section+':'+p.id,oncontextmenu:e=>{stop(e);pageMenu(p,e,true)},onclick:go,
    ondragstart:e=>{S.drag={type:'page',id:p.id};e.dataTransfer.setData('text/plain',pageURL(p));e.dataTransfer.effectAllowed='move'},
    ondragend:()=>{S.drag=null;$$('.side-page.drop-before,.side-page.drop-over').forEach(el=>el.classList.remove('drop-before','drop-over'))},
    ondragover:e=>{
      if(!S.drag||S.drag.type!=='page'||p.db||S.drag.id===p.id||ancestors(S.doc,p.id).some(a=>a.id===S.drag.id))return
      const r=pos(row),above=p.database||p.locked||(S.team&&!S.team.canEdit(p))||e.clientY-r.top<8
      const destParent=above?(p.parent?S.doc.pages[p.parent]:null):p
      if(destParent&&(destParent.locked||destParent.database||(S.team&&!S.team.canEdit(destParent))))return
      stop(e);row.classList.remove('drop-before','drop-over')
      row.classList.add(above?'drop-before':'drop-over')
    },
    ondragleave:e=>{if(!row.contains(e.relatedTarget))row.classList.remove('drop-before','drop-over')},
    ondrop:e=>{
      const above=row.classList.contains('drop-before')
      row.classList.remove('drop-before','drop-over')
      if(S.drag?.type!=='page'||p.db)return
      stop(e)
      const source=S.doc.pages[S.drag.id]
      S.drag=null
      if(!source||source.id===p.id||ancestors(S.doc,p.id).some(a=>a.id===source.id))return
      const destParent=above?(p.parent?S.doc.pages[p.parent]:null):p
      if(destParent&&(destParent.locked||destParent.database||(S.team&&!S.team.canEdit(destParent))))return
      change(L('移动页面','Move page'),()=>{
        if(!movePage(S.doc,source,above?p.parent:p.id,above?p.id:null))return
        if(!above&&!pref.open.includes(p.id))pref.open.push(p.id)
        preferences()
      },true,source)
    }},
    arrow,btn(null,title(p),go,'page-open'),
    div('side-actions',ib('more',L('更多操作','Actions'),(e,b)=>pageMenu(p,b,true),'tiny',16),
      !p.locked&&!p.database?ib('plus',L('添加子页面','Add subpage'),()=>newNote(p),'tiny',16):null))
  if(!expandable||!isOpen)return row
  return [row,sub.map(child=>sidePage(child,section,depth+1,true,p.id)),
    viewList.map(v=>h('button',{class:'nav-btn','data-parent-id':p.id,style:{paddingLeft:'calc(var(--side-indent, 8px) + '+(22+depth*18)+'px)'},onclick:()=>{
      pref.views[p.blocks[0].id]=v.id;preferences();S.navigate(p)
    }},icon('bullet',15),v.name))]
}
let toggledSection: {kind:'section'|'space',key:string,opened:boolean}|null=null
export function markSectionToggle(kind:'section'|'space',key:string,opened:boolean){
  toggledSection={kind,key,opened}
}
function section(id,text,items,actions=[]){
  const shut=pref.sections[id]
  return h('div',{class:'side-section','data-section':id},div('side-section-head',btn(null,[span('truncate',text),icon(shut?'right':'down',12)],()=>{markSectionToggle('section',id,!!shut);pref.sections[id]=!shut;preferences();renderSidebar()},'section-text'),grow(),actions),shut?null:items)
}
export function sidebarClosed(value,instant=false){
  clearTimeout(S.hoverTimer)
  slideSidebar(value,small(),instant)
  if(!small()){pref.collapsed=value;preferences()}
  renderBar()
}
export function renderSidebar(){
  const root=$('#sidebar'),previous=$('.side-list',root)
  if(S.team?.public){root.replaceChildren();return}
  const prevTab=previous?.dataset.tab,prevScroll=previous?.scrollTop||0
  const sectionEvent=toggledSection;toggledSection=null
  const oldRows=sectionEvent?null:positions(root,'.side-page','motionId')
  const oldSections=sectionEvent?positions(root,'[data-section]','section'):null
  const oldSpaces=sectionEvent?.kind==='space'?positions(root,'.bl-space[data-space]','space'):null
  const size=div('sidebar-resize')
  size.onpointerdown=e=>{
    const start=pref.sidebar
    dragResize(e,dx=>{pref.sidebar=Math.round(Math.min(480,Math.max(204,start+dx)));document.documentElement.style.setProperty('--sidebar',pref.sidebar+'px')},preferences)
  }
  const favorites=S.doc.favorites.map(id=>S.doc.pages[id]).filter(p=>!trashed(S.doc,p))
  const recentPages=recent()
  const areas=S.team?.info.areas
  const tree=areas?Object.values(S.doc.pages).filter(p=>!p.db&&!p.template&&!p.trash&&
    (!p.parent||areas[p.id]&&areas[p.parent]&&areas[p.id]!==areas[p.parent]&&!trashed(S.doc,p))):children(S.doc,null)
  const custom=S.team?.sidebar({recent:recentPages,favorites,tree,sidePage,trashView})
  const list=custom?.list||div('side-list',
    btn('edit',L('新建页面','New page'),()=>newNote(),'nav-btn','',19),
    btn('table',L('新建数据库','New database'),()=>newNote(null,true),'nav-btn','',19),
    btn('library',L('页面库','Library'),()=>search('',{library:true}),'nav-btn','',19),
    section('recent',L('最近访问','Recents'),[div('recent-pages',recentPages.slice(0,9).map(p=>sidePage(p,'recent'))),btn('more',L('查看全部','View all'),()=>search(),'nav-btn dim-text')]),
    section('favorite',L('收藏','Favorites'),favorites.length?favorites.map(p=>sidePage(p,'favorite')):div('side-empty',L('点击页面右上角的星标收藏','Star a page to add it here'))),
    section('private',L('我的页面','Private'),tree.map(p=>sidePage(p,'tree')),[ib('plus',L('新建页面','New page'),()=>newNote(),'tiny')]),
    div('spacer'),btn('trash',L('回收站','Trash'),trashView,'nav-btn'))
  root.replaceChildren(...[
    div('side-top',ib('panel',tip(L('收起侧边栏','Close sidebar'),'⌘ \\'),()=>sidebarClosed(true),'',19),S.team?.workspaceButton?S.team.workspaceButton():S.team?.profileButton(),grow(),custom?.inbox,ib('history',L('版本记录','Version history'),showHistory,'',19),(!S.team||S.team.info?.canCreate)?ib('edit',L('新建页面','New page'),()=>newNote(),'',19):null),
    btn(null,[L('搜索','Search'),grow(),h('kbd','','⌘K')],()=>search(),'side-search'),
    custom?.tabs||div('side-mode',btn('home',L('主页','Home'),()=>S.navigate(S.doc.pages[S.doc.home]&&!trashed(S.doc,S.doc.pages[S.doc.home])?S.doc.pages[S.doc.home]:pages(S.doc,false)[0]),'btn','',19),
      ib('library',L('页面库','Library'),()=>search('',{library:true})),ib('star',L('收藏','Favorites'),()=>search('',{kind:'fav'}))),
    list,
    custom?.footer,
    div('side-bottom',
      S.team&&!S.team.public
        ?S.team.profileButton()
        :btn(null,[S.team?.workspaceLogo?.()||h('img',{class:'workspace-logo',src:$('link[rel="icon"][type="image/svg+xml"]')?.href||'/boundless.svg?v=2',alt:'',width:20,height:20}),span('truncate',workspaceName(S.doc)),icon('down',13)],(e,b)=>workspaceMenu(b),'btn'),
      ib('help',L('帮助和快捷键','Help & shortcuts'),shortcutHelp),ib('grid',L('工作区工具','Workspace tools'),(e,b)=>sidebarMore(b))),size].filter(Boolean))
  if(previous&&prevTab===list.dataset.tab)list.scrollTop=prevScroll
  if(previous&&prevTab&&list.dataset.tab&&prevTab!==list.dataset.tab){
    const tabs=[...root.querySelectorAll('.bl-nav-tab')]
    const activeTab=root.querySelector('.bl-nav-tab.active')
    const prevIdx=Number(previous.dataset.tabIdx??-1)
    const nextIdx=tabs.indexOf(activeTab)
    if(nextIdx>=0)list.dataset.tabIdx=String(nextIdx)
    const dir=prevIdx>=0&&nextIdx>=0&&nextIdx!==prevIdx?(nextIdx>prevIdx?1:-1):1
    if(activeTab){
      activeTab.style.transformOrigin=dir>0?'left center':'right center'
      animateUI(activeTab,[{opacity:.72,transform:'scaleX(.84)'},{opacity:1,transform:'scaleX(1)'}],185)
    }
    animateUI(list,[{opacity:.62,translate:(dir*8)+'px 0'},{opacity:1,translate:'0 0'}],185)
  }else if(list.dataset.tab){
    const tabs=[...root.querySelectorAll('.bl-nav-tab')]
    const activeTab=root.querySelector('.bl-nav-tab.active')
    const idx=tabs.indexOf(activeTab)
    if(idx>=0)list.dataset.tabIdx=String(idx)
  }
  if(sectionEvent){
    reorder(oldSections,root,'[data-section]','section',215)
    if(oldSpaces)reorder(oldSpaces,root,'.bl-space[data-space]','space',215)
    const sel=sectionEvent.kind==='space'
      ?'.bl-space[data-space="'+CSS.escape(sectionEvent.key)+'"]'
      :'[data-section="'+CSS.escape(sectionEvent.key)+'"]'
    const box=root.querySelector(sel)
    const chevron=box?.querySelector(sectionEvent.kind==='space'?':scope > .bl-row > .nav-btn > svg:first-child':':scope > .side-section-head .section-text svg')
    if(chevron)animateUI(chevron,[{rotate:sectionEvent.opened?'-90deg':'90deg'},{rotate:'0deg'}],170)
    if(sectionEvent.opened&&box){
      const revealTargets=sectionEvent.kind==='space'
        ?[...box.children].slice(1,9)
        :[...box.querySelectorAll(':scope > .bl-section-rows, :scope > .recent-pages, :scope > .side-empty, :scope > .nav-btn')]
      revealTargets.forEach((node,idx)=>animateUI(node,[
        {opacity:0,translate:'0 -6px'},
        {opacity:0,offset:.24,translate:'0 -4px'},
        {opacity:1,translate:'0 0'}
      ],205+Math.min(idx,4)*14))
    }
  }else{
    reorder(oldRows,root,'.side-page','motionId',245)
  }
  const treeEvent=toggledTree;toggledTree=null
  if(treeEvent){
    const parentRow=root.querySelector('.side-page[data-page="'+CSS.escape(treeEvent.id)+'"]')
    const arrowSvg=parentRow?.querySelector('.hover-arrow svg')
    if(arrowSvg)animateUI(arrowSvg,[{rotate:treeEvent.opened?'-90deg':'90deg'},{rotate:'0deg'}],170)
    if(treeEvent.opened){
      const kids=[...root.querySelectorAll('[data-parent-id="'+CSS.escape(treeEvent.id)+'"]')].slice(0,8)
      kids.forEach((child,idx)=>animateUI(child,[{opacity:.25,translate:'0 -5px'},{opacity:1,translate:'0 0'}],165+idx*16))
    }
  }
}
export function topActions(p){
  if(!p)return []
  if(S.team)return S.team.bar(p,(t)=>pageMenu(p,t),()=>favorite(p))
  return [p.locked?ib('lock',L('解锁页面','Unlock page'),()=>change(title(p),()=>p.locked=false,true,p)):null,
    ib('comment',L('评论','Comments'),()=>S.comments(p),'desktop'),ib('link',L('复制链接','Copy link'),(_e,t)=>{copyText(pageURL(p));flashCopied(t)}),
    ib('star',fav(p)?L('取消收藏','Unfavorite'):L('收藏','Favorite'),()=>favorite(p),'favorite-action'+(fav(p)?' fav':''),19),
    ib('more',L('更多操作','Actions'),(e,b)=>pageMenu(p,b),'',19)]
}
export function renderBar(){
  const p=page()
  const trail=ancestors(S.doc,p?.id)
  const crumbs=div('breadcrumb')
  trail.forEach((x,i)=>{
    if(i>0&&i<trail.length-2)return
    if(i)crumbs.append(span('sep','/'))
    if(i===trail.length-2&&i>1)crumbs.append(ib('more',L('上级页面','Ancestors'),(e,b)=>pop(b,trail.slice(1,-2).map(a=>item(pageIcon(a),title(a),()=>S.navigate(a)))))),crumbs.append(span('sep','/'))
    crumbs.append(btn(pageIcon(x,16),title(x),()=>{if(i===trail.length-1&&!x.locked&&!S.expanded&&(!S.team||S.team.canEdit(x)))rename(x);else S.navigate(x)},'btn crumb'))
  })
  const db=S.doc.dbs[S.expanded?.db]
  if(db)crumbs.append(span('sep','/'),btn('table',db.title||L('数据库','Database'),()=>S.navigate(p),'btn crumb'))
  const toggle=ib('panel',tip(L('打开侧边栏','Open sidebar'),'⌘ \\'),()=>sidebarClosed(false),'',19)
  toggle.onpointerenter=()=>{
    if(!small()&&$('#workspace').classList.contains('closed'))S.hoverTimer=setTimeout(()=>{if(toggle.isConnected&&!$('#workspace').classList.contains('side-moving'))$('#workspace').classList.add('float')},270)
  }
  toggle.onpointerleave=()=>clearTimeout(S.hoverTimer)
  const indicator=div('save-indicator')
  const back=history.state?.boundlessBack?ib('left',L('返回','Back'),()=>history.back(),'mobile-back'):null
  $('#bar').replaceChildren(...[back,$('#workspace').classList.contains('closed')?toggle:null,crumbs,S.team?.barScope?.(p),grow(),indicator,...topActions(p)].filter(Boolean))
  updateStatus()
  S.team?.paint()
  document.title=(S.team?.ai.inChatPage()?'无界 AI':title(p))+' · '+workspaceName(S.doc)
}
function updateStatus(){
  const root=$('.save-indicator')
  if(!root||!S.doc)return
  const p=page()
  const warn=S.disconnected||['offline','conflict'].includes(S.status)
  const name=!warn&&S.status==='saved'&&p?.updated?L('上次编辑 ','Last edited ')+editedTime(p.updated):statusText()
  const hadWarning=!!root.querySelector('.warn')
  const status=btn(null,name,(e,b)=>pop(b,[label(statusText()),S.error?note(S.error):null,
    S.disconnected&&S.store.config.authenticated?note(L('请检查网络或重新登录。','Check the connection or sign in again.')):
    S.disconnected?note(L('请检查 SSH 连接。连接恢复后会自动重试加载附件。','Check the SSH tunnel. Attachments retry on reconnect.')):note(S.store.private?L('仅此私有入口访问服务器数据。','Your workspace is saved through SSH.'):L('仅保存在当前浏览器。请定期导出备份。','Stored in this browser. Back up regularly.')),line(),
    warn?item('refresh',L('立即重试','Retry now'),()=>{checkConnection();flush()}):null,item('download',L('导出备份','Back up'),()=>exportAll().catch(fail)),item('history',L('历史版本','Version history'),showHistory)],{align:'right'}),'btn edit-state'+(warn?' warn':''),[statusText(),prettyTime(p?.updated,true)].filter(Boolean).join('\n'))
  root.replaceChildren(status)
  if(hadWarning!==warn)reveal(status,0,-3,155)
}
export function setupNav(){
  Object.assign(S,{search,newPage:newNote,trash,duplicate,pageMenu,rename,favorite,shortcuts:shortcutHelp,workspaceMenu,
    pickPage:(headline,pick,allow,root=false)=>search('',{title:headline,pick,allow,root})})
  $('#workspace').classList.toggle('closed',pref.collapsed||small())
  setupSideMotion(()=>sidebarClosed(true))
  $('#shade').onclick=()=>sidebarClosed(true)
  $('#sidebar').onpointerleave=()=>$('#workspace').classList.remove('float')
  document.addEventListener('ink:status',updateStatus)
  matchMedia('(max-width:760px)').addEventListener('change',()=>sidebarClosed(small()||pref.collapsed,true))
}
