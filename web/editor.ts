import {S,change,typing,title,page,editing,locationFor,pageURL,locked} from './state.js'
import {workspaceName,newPage,block,blockTrees,canMergeBlocks,normalizeColumnGroups,shiftBlockSubtree,splicePastedBlocks,pages,children,ancestors,trashed,copyPage,movePage,newView,createDB,col,layouts,sourceBlock,dayKey,plusDays,uid,clone,escapeText,clamp,safeURL,moveTo,colors} from './model.js'
import {$,$$,h,div,span,grow,append,btn,ib,icon,input,field,select,toggle,label,item,line,note,checkbox,pageIcon,pop,submenu,closeFlyout,hasPop,dismiss,pos,modal,modalHead,closeModal,confirmAction,promptText,copyText,toast,fail,tip,L,pref,preferences,stop,focusSoon,prettyTime} from './ui.js'
import {cleanHTML,fillRich,plain,textHTML,saveRange,restoreRange,insertRich,wrapRange,splitAt,caret,offsetOf,parseMarkdown,colorList,linkPrompt,setupRich} from './rich.js'
import {simpleTable,simpleData} from './simple.js'
import {parseDelimited} from './model.js'
import {setupSelection,removeBlocks} from './blocks.js'
import {importedCaption} from './model.js'
import {mediaBlock,mediaPicker,pickBlockMedia,previewNode,insertMedia,mediaKind,linkMedia,embedURL} from './media.js'

import {touchMove,moving,markEdge,animateUI,flashCopied} from './motion.js'
import {templateGallery} from './templates.js'
const blockTypes={
  text:['paragraph','文本','Text','普通段落','plain paragraph'],
  h1:['h1','一级标题','Heading 1','大标题','h1 #'],
  h2:['h2','二级标题','Heading 2','中标题','h2 ##'],
  h3:['h3','三级标题','Heading 3','小标题','h3 ###'],
  page:['addPage','子页面','Page','创建一个嵌套页面','subpage'],
  todo:['checkSquare','待办列表','To-do list','记录并勾选任务','check checklist []'],
  bullet:['list','无序列表','Bulleted list','用圆点分隔条目','bullet -'],
  number:['number','有序列表','Numbered list','自动编号','number 1.'],
  toggle:['right','折叠列表','Toggle list','展开或收起子内容','toggle >'],
  quote:['quote','引用','Quote','突出一段话','quote'],
  callout:['bulb','标注','Callout','带图标的提示框','callout'],
  divider:['divider','分割线','Divider','分隔内容','line ---'],
  table:['table','简单表格','Simple table','自由编辑行和列','table 表格'],
  database:['table','表格视图 · 数据库','Table view · Database','用属性、视图和筛选管理记录','database table view inline 内嵌 表格'],
  board:['board','看板视图','Board view','按状态分组并拖动卡片','board kanban'],
  gallery:['gallery','画廊视图','Gallery view','展示图片与卡片','gallery'],
  list:['list','列表视图','List view','紧凑的数据库列表','list view'],
  calendar:['calendar','日历视图','Calendar view','按日期排列记录','calendar'],
  timeline:['timeline','时间线视图','Timeline view','展示跨天计划','timeline'],
  chart:['chart','图表视图','Chart view','柱状图、条形图、折线图或环形图','chart 图表 柱状图 条形图 折线图 环形图 饼图 bar column line donut pie'],
  form:['form','表单视图','Form view','通过表单录入数据库','form'],
  linked:['arrowUpRight','关联数据库视图','Linked view of database','在这里显示另一个数据库','linked database'],
  image:['image','图片','Image','上传或嵌入图片','photo image'],
  video:['video','视频','Video','上传或嵌入视频','movie mp4 video'],
  audio:['audio','音频','Audio','插入音频播放器','music mp3'],
  file:['clip','文件','File','上传一个附件','attachment file'],
  bookmark:['link','网页书签','Web bookmark','保存网页入口','url bookmark'],
  code:['code','代码','Code','插入等宽代码块','code'],
  link:['arrowUpRight','链接到页面','Link to page','引用工作区中的页面','link to page'],
  toc:['list','目录','Table of contents','自动收集当前页标题','toc'],
  columns:['panel','两栏','2 columns','并排排版','columns 2col 两栏 分栏'],
  columns3:['panel','三栏','3 columns','三列并排排版','columns3 3col 三栏 分栏'],
  date:['calendar','今天的日期','Today','插入今天的日期','today 今天'],
}
const richTypes=['text','h1','h2','h3','todo','bullet','number','toggle','quote','callout','code']
const lists=['bullet','number','todo']
const mediaTypes=['image','video','audio','file']
const placeholders={h1:['一级标题','Heading 1'],h2:['二级标题','Heading 2'],h3:['三级标题','Heading 3'],todo:['待办','To-do'],bullet:['列表','List'],number:['列表','List'],toggle:['折叠列表','Toggle'],quote:['引用','Quote'],callout:['写点什么…','Callout'],code:['输入代码…','Type code…']}
const byId=(p,id)=>p.blocks.find(b=>b.id===id)
const element=(p,b)=>$('[data-doc="'+p.id+'"] .block[data-bid="'+(b?.id||b)+'"]')
let slash=null
function subtree(p,b){
  const i=p.blocks.indexOf(b)
  let end=i+1
  while(end<p.blocks.length&&(p.blocks[end].depth||0)>(b.depth||0))end++
  return p.blocks.slice(i,end)
}
export function focusBlock(p: any, b: any, at: any = 'end'){
  queueMicrotask(()=>{
    const target=element(p,b)
    if(!target)return
    const field=$('.rich,.simple-edit,.db-title',target)
    if(!field){target.scrollIntoView({block:'nearest'});return}
    caret(field,at)
    if(!field.textContent)field.scrollIntoView({block:'nearest'})
  })
}
function addText(p,idx,depth=0){
  const next=block('text','',{depth})
  change(title(p),()=>p.blocks.splice(idx,0,next),true,p)
  focusBlock(p,next)
}
function removeBlock(p,b){
  removeBlocks(p,[b],true)
}
const blockEditable=(p,b)=>S.doc.pages[p.id]===p&&p.blocks.includes(b)&&!p.locked&&!p.database&&(!S.team||S.team.canEdit(p))
function cloneBlocks(p,run){
  const groups=new Map()
  return run.map(x=>{
      const other={...clone(x),id:uid()}
      if(x.columns){
        if(!groups.has(x.columns))groups.set(x.columns,uid())
        other.columns=groups.get(x.columns)
      }
      if(x.type==='page'&&S.doc.pages[x.page])other.page=copyPage(S.doc,S.doc.pages[x.page],{parent:p.id}).id
      if(x.type==='database'){
        const db=S.doc.dbs[x.db]
        other.views.forEach(v=>v.id=uid())
        if(!x.linked&&db){
          const dest={...clone(db),id:uid(),order:[],templates:[],seq:0,title:db.title+L(' 副本',' copy')}
          S.doc.dbs[dest.id]=dest;other.db=dest.id
          for(const id of [...db.order,...db.templates]){
            const src=S.doc.pages[id]
            if(src&&!src.trash)copyPage(S.doc,src,{db:dest.id,parent:p.id})
          }
        }
      }
      return other
    })
}
function duplicateBlock(p,b){
  if(!blockEditable(p,b))return
  let copy
  change(title(p),()=>{
    const run=subtree(p,b),copies=cloneBlocks(p,run)
    copy=copies[0];p.blocks.splice(p.blocks.indexOf(b)+run.length,0,...copies)
  },true,p)
  focusBlock(p,copy)
}
function moveBlocks(p,roots){
  const list=roots.filter(b=>blockEditable(p,b))
  if(!list.length)return
  const run=blockTrees(p.blocks,list)
  const canMoveTo=dest=>dest&&S.doc.pages[dest.id]===dest&&!dest.locked&&!dest.database&&dest.id!==p.id&&
    (!S.team||S.team.canEdit(dest))&&!ancestors(S.doc,dest.id).some(x=>
      run.some(y=>y.type==='page'&&y.page===x.id||y.type==='database'&&!y.linked&&y.db===x.db))
  S.pickPage(L('移动到','Move to'),dest=>{
    const liveRoots=roots.filter(b=>blockEditable(p,b))
    if(!liveRoots.length||!canMoveTo(dest))return
    const liveRun=blockTrees(p.blocks,liveRoots),picked=new Set(liveRun)
    S.releaseBlocks?.()
    change(title(dest),()=>{
      p.blocks=p.blocks.filter(x=>!picked.has(x))
      if(!p.blocks.length)p.blocks.push(block())
      for(const x of liveRun){
        delete x.columns;delete x.side
        if(x.type==='page'&&S.doc.pages[x.page])S.doc.pages[x.page].parent=dest.id
        if(x.type==='database'&&!x.linked){
          const db=S.doc.dbs[x.db]
          if(db){
            for(const id of [...db.order,...db.templates])if(S.doc.pages[id]?.parent===db.page)S.doc.pages[id].parent=dest.id
            db.page=dest.id
          }
        }
      }
      dest.blocks.push(...liveRun);p.updated=Date.now()
    },true,dest)
    toast(L('已移动到「','Moved to “')+title(dest)+L('」','”'),L('打开','Open'),()=>S.navigate(dest))
  },canMoveTo)
}
function moveBlock(p,b){moveBlocks(p,[b])}
function turnIntoPage(p,b){
  if(!blockEditable(p,b)||!richTypes.includes(b.type))return
  if(S.team&&!S.team.canNew(p))return
  const run=subtree(p,b)
  const baseDepth=b.depth||0
  const child=newPage(plain(b.html).trim(),p.id)
  if(pref.defaultFull)child.full=true
  if(pref.defaultSmall)child.small=true
  const nested=run.slice(1)
  change(L('转换为子页面','Turn into page'),()=>{
    S.doc.pages[child.id]=child
    if(nested.length){
      child.blocks=nested.map(x=>{
        const copy={...x,depth:Math.max(0,(x.depth||0)-baseDepth-1)}
        delete copy.columns;delete copy.side
        if(copy.type==='page'&&S.doc.pages[copy.page])S.doc.pages[copy.page].parent=child.id
        if(copy.type==='database'&&!copy.linked&&S.doc.dbs[copy.db]){
          const db=S.doc.dbs[copy.db]
          for(const id of [...db.order,...db.templates])if(S.doc.pages[id]?.parent===db.page)S.doc.pages[id].parent=child.id
          db.page=child.id
        }
        return copy
      })
    }
    const linkBlock=block('page','',{page:child.id,depth:baseDepth,...(b.columns?{columns:b.columns,side:b.side}:{})})
    p.blocks.splice(p.blocks.indexOf(b),run.length,linkBlock)
    if(!pref.open.includes(p.id)){pref.open.push(p.id);preferences()}
  },true,p)
  toast(L('已转换为子页面','Turned into page'),L('打开','Open'),()=>S.navigate(child,{focus:true}))
}
function asType(p,b,type){
  if(!richTypes.includes(type)||b.type===type||!blockEditable(p,b))return
  change(title(p),()=>{b.type=type;if(type==='todo')b.checked=false;if(type==='callout')b.emoji=b.emoji||'💡'},true,p)
  focusBlock(p,b)
}
function turnBlocksType(p,items,type){
  if(!richTypes.includes(type))return
  const targets=items.filter(b=>blockEditable(p,b)&&richTypes.includes(b.type)&&b.type!==type)
  if(!targets.length)return
  change(title(p),()=>{
    for(const b of targets){
      b.type=type
      if(type==='todo')b.checked=false
      if(type==='callout')b.emoji=b.emoji||'💡'
    }
  },true,p)
}
function typeActions(p,b){
  return [
    ...richTypes.map(type=>{
      const [ic,zh,en]=blockTypes[type]
      return item(ic,L(zh,en),()=>asType(p,b,type),b.type===type?icon('check',16):null)
    }),
    ...(!S.team||!S.team.public?[line(),item('addPage',L('子页面','Page'),()=>turnIntoPage(p,b),'⌘ ⌥ 9')]:[]),
  ]
}
function convert(p,b,target){
  pop(target,[label(L('转换为','Turn into')),typeActions(p,b)],{width:228})
}
function convertBlocks(p,items,target){
  const rich=items.filter(b=>richTypes.includes(b.type))
  if(!rich.length)return
  const uniform=rich.every(b=>b.type===rich[0].type)?rich[0].type:''
  pop(target,[label(L('批量转换为','Turn into')),...richTypes.map(type=>{
    const [ic,zh,en]=blockTypes[type]
    return item(ic,L(zh,en),()=>turnBlocksType(p,items,type),uniform===type?icon('check',16):null)
  })],{width:218,above:true,sheet:true})
}
function blockMenu(p,b,target,options: any = {}){
  const editable=blockEditable(p,b)
  const text=plain(b.html||'')||(b.cells||[]).flat().map(plain).join(' ')
  const quoted=options.selection
  const team=S.team?.blockItems(p,b,quoted)
  const kind=blockTypes[b.type]
  const presentation=editable&&richTypes.includes(b.type)?[
    submenu('refresh',L('转换为','Turn into'),()=>typeActions(p,b)),
    submenu('palette',L('区块颜色','Block color'),()=>colorList((c,bg)=>{
      if(!blockEditable(p,b))return false
      change(title(p),()=>{b.color=c;b.bg=!!c&&bg},true,p)
    },{fg:b.bg?'':b.color||'',bg:b.bg?b.color||'':''}),{mobileSheet:true}),
  ]:[]
  const editingActions=[
    item('link',L('复制区块链接','Copy block link'),()=>copyText(pageURL(p,{block:b.id}))),
    editable?item('duplicate',L('创建副本','Duplicate'),()=>duplicateBlock(p,b)):null,
    editable?item('corner',L('移动到','Move to'),()=>moveBlock(p,b)):null,
    editable?item('trash',L('删除区块','Delete block'),()=>{if(blockEditable(p,b))removeBlock(p,b)},null,'danger'):null,
  ].filter(Boolean)
  const collaboration=team?.collaboration??[item('comment',L('添加评论','Comment'),()=>comments(p,b,quoted?.text))]
  const ai=team?.ai??[]
  const extra=[
    ...(options.format??[]),
    !p.database?item('checkSquare',L('选择内容块','Select block'),()=>S.selectBlocks(p,b)):null,
    S.store.private?item('id',L('复制内容块 ID','Copy block ID'),()=>copyText(b.id)):null,
    editable&&b.columns?item('text',L('取消分栏','Remove columns'),()=>{
      if(blockEditable(p,b))change(title(p),()=>{for(const x of p.blocks)if(x.columns===b.columns){delete x.columns;delete x.side}},true,p)
    }):null,
  ].filter(Boolean)
  const groups=[presentation,editingActions,collaboration,ai].filter(items=>items.length)
  const actions=[...groups.flat(),...extra]
  const body=div('block-menu-actions')
  const searchBox=input('',L('搜索区块操作…','Search block actions…'),draw,{autocomplete:'off'})
  const meta=div('block-menu-meta')
  const activity=span('block-menu-date')
  const locale=L('zh-CN','en-US')
  const chars=[...text.replace(/\s/g,'')].length
  const words=Intl.Segmenter?[...new Intl.Segmenter(locale,{granularity:'word'}).segment(text)].filter(x=>x.isWordLike).length:
    text.trim().split(/\s+/).filter(Boolean).length
  if(chars)meta.append(span('',L(words+' 个词 · '+chars+' 个字符',words+' words · '+chars+' characters')))
  if(S.team?.blockLastEdit&&S.team.role(p)===5&&!S.team.public){
    const edit=div('block-menu-edit',span('',L('区块上次编辑','Block last edited')),activity)
    edit.hidden=true
    meta.prepend(edit)
    void S.team.blockLastEdit(p,b).then(info=>{
      if(!info||!activity.closest('#pop'))return
      activity.textContent=[info.name,prettyTime(info.stamp,true)].filter(Boolean).join(' · ')
      edit.hidden=false
      menu?.reposition()
    })
  }
  let menu
  function draw(){
    closeFlyout(false,true)
    body.replaceChildren()
    actions.forEach(node=>node.classList.remove('current'))
    const q=searchBox.value.trim().toLocaleLowerCase(locale)
    if(q){
      const matches=actions.filter(node=>node.textContent.toLocaleLowerCase(locale).includes(q))
      append(body,matches.length?matches:note(L('没有找到操作','No matching actions')))
      matches[0]?.classList.add('current')
    }else{
      groups.forEach((items,i)=>append(body,i?line():null,items))
      if(extra.length)append(body,line(),submenu('more',L('更多区块选项','More block options'),()=>extra))
    }
    menu?.reposition()
  }
  draw()
  menu=pop(target,[
    div('block-menu-head',kind?icon(kind[0],15):icon('paragraph',15),span('',kind?L(kind[1],kind[2]):L('区块操作','Block actions'))),
    div('page-menu-search',icon('search',15),searchBox),
    body,
    meta,
  ],{width:278,align:'right',sheet:true,cls:'block-menu',focus:innerWidth>680?searchBox:null,close:options.close})
  menu.setAttribute('aria-label',L('区块操作','Block actions'))
}
function putBlock(p,b,next,opts: any = {}){
  const replace=opts.replace||b.type==='text'&&!plain(b.html)&&!opts.below
  change(title(p),()=>{
    const index=p.blocks.indexOf(b)
    if(replace){next.id=b.id;p.blocks.splice(index,1,next)}
    else p.blocks.splice(index+1,0,next)
    next.depth=b.depth||0
    if(b.columns){next.columns=b.columns;next.side=b.side}
    if(!richTypes.includes(next.type)&&!['divider','toc'].includes(next.type)&&p.blocks.at(-1)===next)p.blocks.push(block())
  },true,p)
  focusBlock(p,next,opts.select?'all':'end')
  return next
}
const chartTypeNames={bar:['条形图','Horizontal bar'],column:['柱状图','Vertical bar'],line:['折线图','Line chart'],donut:['环形图','Donut chart']}
export function chartTypeForQuery(q: any = ''): 'bar'|'column'|'line'|'donut'{
  const s=String(q||'').toLowerCase().trim()
  if(s.includes('折线')||s.includes('曲线')||/\bline\b/.test(s))return 'line'
  if(s.includes('环形')||s.includes('饼')||/\b(donut|pie)\b/.test(s))return 'donut'
  if(s.includes('条形')||s.includes('横')||/\bbar\b/.test(s))return 'bar'
  return 'column'
}
function chartCategoryColumn(){
  return col('select',L('分类','Category'),undefined,{options:[
    {name:L('分类 A','Category A'),color:'blue'},
    {name:L('分类 B','Category B'),color:'green'},
    {name:L('分类 C','Category C'),color:'orange'},
  ]})
}
export function configureView(db: any, layout: any, name?: any, opts: any = {}){
  const v=newView(layout,name||L(...layouts[layout]))
  if(['board','chart'].includes(layout)){
    let group=db.columns.find(c=>c.type==='status')||db.columns.find(c=>['select','multi','check','relation'].includes(c.type))
    if(!group){group=layout==='chart'?chartCategoryColumn():col('status',L('状态','Status'));db.columns.push(group)}
    v.group=group.id
    if(layout==='board')v.hidden=[group.id]
  }
  if(layout==='chart'){
    v.chart=['bar','column','line','donut'].includes(opts?.chart)?opts.chart:'column'
    const measure=db.columns.find(c=>['number','formula','rollup'].includes(c.type))
    if(measure)v.chartValue=measure.id
  }
  if(['calendar','timeline'].includes(layout)){
    let date=db.columns.find(c=>c.type==='date')
    if(!date){date=col('date',L('日期','Date'));db.columns.push(date)}
    v.date=date.id
  }
  return v
}
function newDatabase(p,b,type,opts: any = {}){
  const layout=type==='database'?'table':type
  let next
  change(title(p),()=>{
    const columns=layout==='chart'
      ?[col('title',L('名称','Name')),chartCategoryColumn(),col('number',L('数值','Value'))]
      :[col('title',L('名称','Name')),col('multi',L('标签','Tags'))]
    if(layout==='board')columns.splice(1,0,col('status',L('状态','Status')))
    next=createDB(S.doc,p,'',columns)
    const db=S.doc.dbs[next.db]
    if(layout==='chart'){
      const kind=['bar','column','line','donut'].includes(opts.chart)?opts.chart:'column'
      next.views=[configureView(db,'chart',L(...chartTypeNames[kind]),{chart:kind}),newView('table',L('数据表','Table'))]
    }else{
      next.views=[configureView(db,layout)]
    }
    const i=p.blocks.indexOf(b)
    const replace=opts.replace||b.type==='text'&&!plain(b.html)&&!opts.below
    if(replace){next.id=b.id;p.blocks.splice(i,1,next)}
    else p.blocks.splice(i+1,0,next)
    if(p.blocks.at(-1)===next)p.blocks.push(block())
  },true,p)
  focusBlock(p,next)
}
function linkDatabase(p,b,opts: any = {}){
  const dbs=Object.values(S.doc.dbs).filter(db=>!db.trash&&!trashed(S.doc,S.doc.pages[db.page]))
  modal([modalHead(L('选择数据源','Select a data source')),div('modal-body',dbs.length?dbs.map(db=>item('table',db.title||title(S.doc.pages[db.page]),()=>{
    closeModal()
    const view=clone(sourceBlock(S.doc,db)?.views[0]||newView())
    view.id=uid();putBlock(p,b,block('database','',{db:db.id,linked:true,views:[view]}),opts)
  },title(S.doc.pages[db.page]))):note(L('请先新建一个数据库。','Create a database first.')))],{width:470})
}
function insertKind(p,b,type,opts: any = {}){
  dismiss()
  if(p.locked)return
  if(type==='database'||Object.hasOwn(layouts,type)&&type!=='table')return newDatabase(p,b,type,opts)
  if(type==='linked')return linkDatabase(p,b,opts)
  if(type==='link')return S.pickPage(L('链接到页面','Link to page'),target=>putBlock(p,b,block('link','',{page:target.id}),opts),dest=>dest.id!==p.id)
  if(type==='page'){
    if(S.team&&!S.team.canNew(p))return
    const child=newPage('',p.id)
    if(pref.defaultFull)child.full=true
    if(pref.defaultSmall)child.small=true
    change(title(p),()=>{
      S.doc.pages[child.id]=child
      const i=p.blocks.indexOf(b),replace=opts.replace||!opts.below&&b.type==='text'&&!plain(b.html)
      p.blocks.splice(i+Number(!replace),Number(replace),block('page','',{page:child.id}))
      if(!pref.open.includes(p.id)){pref.open.push(p.id);preferences()}
    },false,p)
    S.navigate(child,{focus:true});return
  }
  if(type==='columns'||type==='columns3'){
    const count=type==='columns3'?3:2
    const group=uid(),created=Array.from({length:count},(_,side)=>block('text','',{columns:group,side}))
    change(title(p),()=>{
      const replace=opts.replace||!b.html&&b.type==='text'&&!opts.below
      p.blocks.splice(p.blocks.indexOf(b)+Number(!replace),Number(replace),...created)
    },true,p)
    focusBlock(p,created[0]);return
  }
  if(type==='bookmark'&&!opts.url){
    return promptText(L('添加网页书签','Add web bookmark'),'',value=>{
      const url=safeURL(value)
      if(url)putBlock(p,b,block('bookmark','',{url,name:new URL(url).hostname}),opts)
    },'https://')
  }
  const next=type==='date'?block('text',dayKey()):block(type,'',type==='table'?simpleData():type==='callout'?{emoji:'💡'}:type==='bookmark'?{url:opts.url,name:new URL(opts.url).hostname}:opts.media?{media:opts.media}:{})
  putBlock(p,b,next,opts)
  if(mediaTypes.includes(type)&&!opts.media){
    queueMicrotask(()=>{
      const el=element(p,next)
      if(!el)return
      pickBlockMedia(el,p,next)
    })
  }
  if(['divider','toc'].includes(type))addText(p,p.blocks.indexOf(next)+1)
}
function slashMenu(p,b,target,filter='',fromTyping=false){
  const q=filter.toLowerCase().trim()
  const r=pos(target)
  const matches=Object.entries(blockTypes).filter(([id,meta])=>(id+' '+meta.join(' ')).toLowerCase().includes(q))
  matches.sort((a,b)=>Number(b[0]===q||b[1][1]===q)-Number(a[0]===q||a[1][1]===q))
  if(!matches.length&&fromTyping&&!S.team?.matchSlash(q)){dismiss();return}
  const nodes=[]
  const lookup=fromTyping?null:input('',L('查找内容块…','Find a block…'))
  const list=div('slash-items')
  const run=type=>{
    const opts: any={replace:fromTyping,below:!fromTyping&&!!plain(b.html)}
    if(type==='chart')opts.chart=chartTypeForQuery(lookup?.value??q)
    insertKind(p,b,type,opts)
  }
  function populate(rows){
    list.replaceChildren()
    S.team?.slash(list,p,b,lookup?.value??q,fromTyping)
    for(const [type,[ic,zh,en,hint]] of rows){
      if(!q&&['text','database','image','toc'].includes(type)){
        const sections={text:L('基础块','Basic blocks'),database:L('数据库','Database'),image:L('媒体','Media'),toc:L('高级块','Advanced')}
        list.append(label(sections[type]))
      }
      const choice=item(div('block-type-icon',icon(ic,20)),div('slash-copy',span('',L(zh,en)),pref.lang==='zh'?span('sub',hint):null),()=>run(type),null,'slash-item')
      choice.onpointermove=()=>{$$('.item.current',list).forEach(n=>n.classList.remove('current'));choice.classList.add('current')}
      list.append(choice)
    }
    $('.item',list)?.classList.add('current')
  }
  populate(matches)
  if(lookup){
    nodes.push(div('pad',lookup))
    lookup.oninput=()=>populate(matches.filter(([id,m])=>(id+' '+m.join(' ')).toLowerCase().includes(lookup.value.toLowerCase())))
  }
  nodes.push(list)
  const box=pop(r,nodes,{sheet:!fromTyping,cls:'slash-menu',width:294,focus:lookup,arrows:!fromTyping,close:()=>{slash=null}})
  if(fromTyping)slash={el:target,box}
}
function mention(p,b,el,match){
  const q=match[1].toLowerCase()
  const targets=pages(S.doc).filter(t=>t.id!==p.id&&title(t).toLowerCase().includes(q)).slice(0,16)
  const extra=S.team?.mentionItems(p,q,who=>{
    if(!el.isConnected||!range.startContainer.isConnected)return
    el.focus()
    if(who.id){
      wrapRange(el,range,'span',{'data-person':who.id,class:'bl-user-mention',contenteditable:'false'},'@'+who.name)
      document.execCommand('insertText',false,' ')
    }else{
      restoreRange(range)
      document.execCommand('delete')
      who.run()
    }
  })||[]
  if(!targets.length&&!extra.length){dismiss();return}
  const range=saveRange()
  if(!range||range.startContainer.nodeType!==3||range.startOffset<match[0].length)return
  range.setStart(range.startContainer,range.startOffset-match[0].length)
  const list=targets.map(dest=>item(pageIcon(dest),title(dest),()=>{
    el.focus()
    wrapRange(el,range,'a',{href:locationFor(dest),'data-ref':dest.id,class:'mention'},title(dest))
    document.execCommand('insertText',false,' ')
  }))
  const box=pop(pos(range),[extra,targets.length?label(L('提及页面','Mention a page')):null,list],{width:310,close:()=>{slash=null},arrows:false})
  $('.item',box)?.classList.add('current');slash={el,box}
}
function commandKeys(e,el){
  if(!slash||slash.el!==el||!hasPop())return false
  const items=$$('.item',slash.box),chosen=$('.current',slash.box)||items[0]
  if(['ArrowDown','ArrowUp'].includes(e.key)){
    stop(e);const i=items.indexOf(chosen)
    chosen?.classList.remove('current')
    const next=items[(i+(e.key==='ArrowDown'?1:items.length-1))%items.length]
    next?.classList.add('current');next?.scrollIntoView({block:'nearest'})
  }else if(['Enter','Tab'].includes(e.key)&&chosen){stop(e);chosen.click()}
  else if(e.key==='Escape'){stop(e);dismiss('escape')}
  else return false
  return true
}
function editInput(e,p,b,el){
  const html=cleanHTML(el.innerHTML)
  typing(p,b.id,()=>{
    if(p.notionLayout&&b.type==='text'&&!b.mediaCaption){
      const prior=p.blocks[p.blocks.indexOf(b)-1]
      if(importedCaption(prior,b)==='paragraph'){
        prior.caption=''
        b.mediaCaption=true
      }
    }
    b.html=html
  })
  if(e.isComposing||b.type==='code')return
  if(S.team?.onText(p,b,el))return
  const text=el.textContent||'',at=offsetOf(el)
  if(at===text.length&&/^[/／][^/／\n]{0,25}$/.test(text)){
    slashMenu(p,b,el,text.slice(1),true)
    return
  }
  const match=text.slice(0,at).match(/[@＠]([^@＠\s]{0,36})$/)
  if(match){mention(p,b,el,match);return}
  if(slash)dismiss()
  if(at===text.length&&b.type==='text'&&['---','```'].includes(text)){
    e?.preventDefault?.()
    insertKind(p,b,text==='---'?'divider':'code',{replace:true})
    return
  }
  if(at===text.length&&e.inputType==='insertText'&&/[*~`]$/.test(text)&&getSelection()?.anchorNode?.nodeType===3){
    const token=text.match(/(\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|`([^`\n]+)`|(?<!\*)\*([^*\s](?:[^*\n]*[^*\s])?)\*)$/)
    if(token){
      const r=saveRange()
      if(r&&r.startOffset>=token[0].length){
        const tag=token[2]?'strong':token[3]?'s':token[4]?'code':'em'
        r.setStart(r.startContainer,r.startOffset-token[0].length)
        wrapRange(el,r,tag,{},token[2]||token[3]||token[4]||token[5])
      }
    }
  }
}
function indentBlocks(p,b,direction){
  const run=subtree(p,b)
  const current=b.depth||0,prev=p.blocks[p.blocks.indexOf(b)-1]
  const target=clamp(current+direction,0,Math.min(8,prev?(prev.depth||0)+1:0))
  change(title(p),()=>{for(const sub of run)sub.depth=clamp((sub.depth||0)+target-current,0,8)},true,p)
  focusBlock(p,b)
}
function neighbor(p,b,direction){
  let i=p.blocks.indexOf(b)+direction
  while(i>=0&&i<p.blocks.length){
    const next=p.blocks[i]
    if(element(p,next)&&richTypes.includes(next.type))return next
    i+=direction
  }
}
function blockKey(e,p,b,el){
  if(S.team?.onKey(e,p,b,el))return
  if(e.isComposing||e.keyCode===229||p.locked||commandKeys(e,el))return
  const key=e.key,mod=e.metaKey||e.ctrlKey,selection=getSelection()
  const index=p.blocks.indexOf(b),offset=offsetOf(el),text=el.textContent||''
  const collapsed=selection.isCollapsed
  if(mod&&!e.altKey){
    const lower=key.toLowerCase()
    if(lower==='a'&&!collapsed&&selection.toString()===text&&text){
      stop(e);S.selectBlocks(p,p.blocks[0],p.blocks.at(-1));return
    }
    if(lower==='d'){stop(e);duplicateBlock(p,b);return}
    if(lower==='k'&&!collapsed){stop(e);linkPrompt(el,saveRange());return}
    if(lower==='e'&&!collapsed){stop(e);wrapRange(el,saveRange(),'code');return}
    if(lower==='s'&&e.shiftKey){stop(e);document.execCommand('strikeThrough');return}
    if(key==='Enter'&&['todo','toggle'].includes(b.type)){
      stop(e);change(title(p),()=>{if(b.type==='todo')b.checked=!b.checked;else b.closed=!b.closed},true,p);focusBlock(p,b,offset);return
    }
    if(e.shiftKey&&['ArrowUp','ArrowDown'].includes(key)){
      stop(e)
      let moved=false
      change(title(p),()=>{moved=shiftBlockSubtree(p.blocks,index,key==='ArrowUp'?-1:1)},true,p)
      if(moved)focusBlock(p,b,offset)
      return
    }
  }
  if(mod&&e.altKey&&/^Digit[0-9]$/.test(e.code)){
    const type=['text','h1','h2','h3','todo','bullet','number','toggle','code','page'][Number(e.code.at(-1))]
    stop(e)
    if(type==='page')turnIntoPage(p,b)
    else asType(p,b,type)
    return
  }
  if(key===' '&&b.type==='text'&&collapsed&&offset===text.length){
    const kind=({'#':'h1','##':'h2','###':'h3','-':'bullet','*':'bullet','+':'bullet','1.':'number','1)':'number','[]':'todo','[ ]':'todo','[x]':'todo','[X]':'todo','>':'toggle','"':'quote','|':'quote','！':'callout','!':'callout'})[text]
    if(typeof kind==='string'){
      stop(e);change(title(p),()=>{b.type=kind;b.html='';if(kind==='todo')b.checked=text==='[x]'||text==='[X]';if(kind==='callout'&&!b.emoji)b.emoji='💡'},true,p);focusBlock(p,b);return
    }
  }
  if(key==='Tab'){
    stop(e)
    if(b.type==='code')document.execCommand('insertText',false,'  ')
    else indentBlocks(p,b,e.shiftKey?-1:1)
    return
  }
  if(key==='Enter'){
    stop(e)
    if(e.shiftKey||b.type==='code'&&!mod){document.execCommand('insertLineBreak');return}
    if(!text&&((b.depth||0)>0||[...lists,'quote','toggle','callout'].includes(b.type))){
      if(b.depth)indentBlocks(p,b,-1)
      else asType(p,b,'text')
      return
    }
    const [before,after]=splitAt(el)
    const nested=b.type==='toggle'&&!b.closed
    const next=block(lists.includes(b.type)?b.type:'text','',{html:after,depth:(b.depth||0)+Number(nested)})
    if(b.columns){next.columns=b.columns;next.side=b.side}
    const at=b.type==='toggle'&&b.closed?index+subtree(p,b).length:index+1
    change(title(p),()=>{
      b.html=before
      if(!before&&after&&/^h[123]$/.test(b.type)){next.type=b.type;b.type='text'}
      p.blocks.splice(at,0,next)
    },true,p)
    focusBlock(p,next,0);return
  }
  if(key==='Backspace'&&collapsed&&offset===0&&!mod&&!e.altKey){
    if(el.innerHTML.includes('<br>')&&text.length&&selection.anchorNode!==el.firstChild&&selection.anchorNode!==el)return
    stop(e)
    if(b.type!=='text'){asType(p,b,'text');return}
    if(b.depth){indentBlocks(p,b,-1);return}
    const prev=p.blocks[index-1]
    if(prev&&canMergeBlocks(prev,b,richTypes)&&element(p,prev)){
      const old=plain(prev.html).length
      change(title(p),()=>{prev.html+=b.html;p.blocks.splice(index,1);normalizeColumnGroups(p.blocks)},true,p)
      focusBlock(p,prev,old)
    }else if(prev&&!text&&(!b.columns||p.blocks.some(x=>x!==b&&x.columns===b.columns&&(x.side||0)===(b.side||0)))){removeBlock(p,b)}
    else if(!prev)caret($('[data-doc="'+p.id+'"] .page-title'))
    return
  }
  if(key==='Delete'&&collapsed&&offset===text.length&&!mod){
    const next=p.blocks[index+1]
    if(next&&canMergeBlocks(b,next,richTypes)&&element(p,next)){
      stop(e)
      change(title(p),()=>{
        if(next.type==='toggle'&&next.closed){
          for(const child of subtree(p,next).slice(1))child.depth=Math.max(0,(child.depth||0)-1)
        }
        b.html+=next.html
        p.blocks.splice(index+1,1)
        normalizeColumnGroups(p.blocks)
      },true,p)
      focusBlock(p,b,offset)
    }
    return
  }
  if(!mod&&!e.shiftKey&&!e.altKey&&collapsed&&['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(key)){
    const down=key==='ArrowDown'||key==='ArrowRight',side=key==='ArrowLeft'||key==='ArrowRight'
    const range=saveRange(),rect=range&&pos(range),outer=pos(el)
    if(side&&(down?offset<text.length:offset>0))return
    if(!side&&rect?.height&&(down?outer.bottom-rect.bottom:rect.top-outer.top)>parseFloat(getComputedStyle(el).lineHeight)*.82)return
    const next=neighbor(p,b,down?1:-1)
    if(next){stop(e);focusBlock(p,next,side?(down?0:'end'):Math.min(offset,plain(next.html).length))}
    else if(!down&&!index){stop(e);caret($('[data-doc="'+p.id+'"] .page-title'),'end')}
    return
  }
  if(key==='Escape'){stop(e);S.selectBlocks(p,b)}
}
function pasteBlock(e,p,b,el){
  if(p.locked)return
  stop(e)
  const clip=e.clipboardData
  if(clip.files?.length){insertMedia(p,p.blocks.indexOf(b),[...clip.files]);return}
  const text=clip.getData('text/plain')||'',html=clip.getData('text/html')
  if(b.type==='code'){document.execCommand('insertText',false,text);return}
  if(!el.textContent&&text.includes('\t')&&(text.includes('\n')||/<table[\s>]/i.test(html))){
    try{
      const cells=parseDelimited(text,'\t').map(r=>r.map(textHTML))
      const n=Math.max(...cells.map(r=>r.length))
      if(n>1&&cells.length){
        for(const r of cells)while(r.length<n)r.push('')
        putBlock(p,b,block('table','',{cells,widths:Array(n).fill(clamp(Math.floor(690/n),120,260)),header:true}),{replace:true})
        return
      }
    }catch{}
  }
  const url=/^https?:\/\/[^\s]+$/i.test(text)&&safeURL(text)
  if(url){
    const sel=saveRange()
    if(!sel)return
    if(!sel.collapsed){wrapRange(el,sel,'a',{href:url,target:'_blank',rel:'noopener noreferrer'});return}
    const startEmpty=!el.textContent
    wrapRange(el,sel,'a',{href:url,target:'_blank',rel:'noopener noreferrer'},text)
    if(startEmpty){
      const kind=embedURL(url)?'video':mediaKind({url})
      pop(el,[label(L('粘贴为','Paste as')),item('link',L('网址','URL'),()=>{}),
        item('book',L('创建书签','Create bookmark'),()=>insertKind(p,b,'bookmark',{replace:true,url})),
        kind!=='file'&&url.startsWith('https:')?item(kind,L('嵌入媒体','Embed media'),()=>insertKind(p,b,kind,{replace:true,media:linkMedia(url,kind)})):null])
    }
    return
  }
  if(!text.includes('\n')&&!text.includes('\r')){
    if(html)insertRich(html)
    else if(!el.textContent&&/^(#{1,3} |[-*] |>\s|```)/.test(text)){
      const entries=parseMarkdown(text)
      if(entries[0])putBlock(p,b,entries[0],{replace:true})
    }else document.execCommand('insertText',false,text)
    return
  }
  const [before,after]=splitAt(el)
  const parsed=parseMarkdown(text)
  if(!parsed.length)return
  const blocks=splicePastedBlocks(b,before,after,parsed,richTypes)
  change(title(p),()=>p.blocks.splice(p.blocks.indexOf(b),1,...blocks),true,p)
  const last=blocks.at(-1)
  focusBlock(p,last,richTypes.includes(last.type)?Math.max(0,plain(last.html).length-plain(after).length):0)
}
function editable(p,b,first=false){
  const placeholder=placeholders[b.type]?L(...placeholders[b.type]):L('输入「/」使用命令','Type ‘/’ for commands')
  const el=fillRich(h('div',{class:'rich'+(first?' first':'')+(b.checked&&b.type==='todo'?' done':''),
    contenteditable:!p.locked,role:'textbox','aria-multiline':'true','aria-label':placeholder,
    'data-placeholder':p.locked?'':placeholder,spellcheck:b.type!=='code',dir:'auto',
    oninput:e=>editInput(e,p,b,el),oncompositionend:()=>{if(el.isConnected)editInput({},p,b,el)},
    onkeydown:e=>blockKey(e,p,b,el),onpaste:e=>pasteBlock(e,p,b,el),onblur:()=>{if(!el.textContent&&el.innerHTML==='<br>')el.replaceChildren()}
  }),b.html)
  return el
}
function markClosed(p,b){
  const opened=!!b.closed
  change(title(p),()=>b.closed=!b.closed,true,p)
  const svg=document.querySelector('.block[data-bid="'+CSS.escape(b.id)+'"] .toggle-marker svg')
  if(svg)animateUI(svg,[{rotate:opened?'-90deg':'90deg'},{rotate:'0deg'}],170)
}
function renderRich(p,b,i,num){
  const el=editable(p,b,!i&&p.blocks.length===1)
  if(b.type==='todo'){
    const box=checkbox(b.checked,yes=>{if(p.locked)return;change(title(p),()=>{b.checked=yes;el.classList.toggle('done',yes)},false,p)},L('完成待办','Complete to-do'))
    box.disabled=!!p.locked
    return div('rich-wrap',span('marker',box),el)
  }
  if(b.type==='bullet')return div('rich-wrap',span('marker bullet-marker',icon(['bullet','bulletRing','bulletSquare'][(b.depth||0)%3],16)),el)
  if(b.type==='number')return div('rich-wrap',span('marker number-marker',num+'.'),el)
  if(b.type==='toggle')return div('rich-wrap',btn(b.closed?'right':'down',null,()=>markClosed(p,b),'marker toggle-marker',L('折叠或展开','Toggle'),15),el)
  if(b.type==='callout')return div('callout-wrap',btn(null,b.emoji==='✦'&&(b.aiSpec||b.agentId)?icon('sparkles',18):b.emoji||icon('bulb',18),(e,t)=>{if(!p.locked)emojiPicker(t,x=>change(title(p),()=>b.emoji=x,true,p))},'callout-icon'),el)
  if(b.type==='code'){
    const lang=btn(null,[span('truncate',b.language||'Plain text'),icon('down',12)],(e,t)=>!p.locked&&pop(t,['Plain text','JavaScript','TypeScript','Python','SQL','Shell','JSON','HTML','CSS','Go','Java','C','C++','Rust','Markdown','Formula'].map(name=>item('code',name,()=>change(title(p),()=>b.language=name,true,p)))), 'btn small subtle code-lang')
    const wrapBtn=btn('wrap',L('换行','Wrap'),()=>{if(!p.locked)change(title(p),()=>b.noWrap=!b.noWrap,true,p)},'btn small subtle'+(b.noWrap?'':' active'))
    wrapBtn.setAttribute('aria-pressed',String(!b.noWrap))
    const copyBtn=btn('duplicate',L('复制','Copy'),(_e,t)=>{copyText(plain(b.html));flashCopied(t)},'btn small subtle code-copy')
    return div('code-block',div('code-head',lang,grow(),wrapBtn,copyBtn),div(b.noWrap?'raw-code':'',el))
  }
  return el
}
function dragBlock(p,b,el,grip){
  if(grip){
    grip.draggable=true
    touchMove(grip,el,'block',()=>{dismiss();S.drag={type:'block',page:p.id,id:b.id}},()=>S.drag=null,'.block[data-bid]',t=>blockMenu(p,b,t))
    grip.ondragstart=e=>{
      e.stopPropagation();dismiss()
      const drag=S.drag={type:'block',page:p.id,id:b.id}
      e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',plain(b.html)||b.type)
      e.dataTransfer.setDragImage(el,12,10)
      requestAnimationFrame(()=>{if(S.drag===drag&&el.isConnected)el.classList.add('drag-source')})
    }
    grip.ondragend=()=>{
      S.drag=null;el.classList.remove('drag-source')
      $$('.drop-before,.drop-after,.drop-left,.drop-right').forEach(n=>n.classList.remove('drop-before','drop-after','drop-left','drop-right'))
    }
  }
  const clear=()=>markEdge(el)
  el.ondragover=e=>{
    const file=e.dataTransfer.types.includes('Files')
    if(!file&&(S.drag?.type!=='block'||S.drag.page!==p.id||S.drag.id===b.id))return
    stop(e)
    const r=pos(el)
    const side=!file&&!b.columns&&b.type!=='database'&&(e.clientX<r.left+26?'left':e.clientX>r.right-30?'right':'')
    markEdge(el,side||(e.clientY<r.top+r.height/2?'before':'after'))
    e.dataTransfer.dropEffect=file?'copy':'move'
  }
  el.ondragleave=e=>{if(!el.contains(e.relatedTarget))clear()}
  el.ondrop=e=>{
    const before=el.classList.contains('drop-before'),side=el.classList.contains('drop-left')?'left':el.classList.contains('drop-right')?'right':''
    clear()
    if(e.dataTransfer?.files.length){
      stop(e);insertMedia(p,p.blocks.indexOf(b),[...e.dataTransfer.files],{before});return
    }
    if(S.drag?.type!=='block'||p.id!==S.drag.page)return
    stop(e)
    const source=byId(p,S.drag.id);S.drag=null
    if(!source||subtree(p,source).includes(b))return
    change(title(p),()=>{
      const items=subtree(p,source)
      p.blocks.splice(p.blocks.indexOf(source),items.length)
      const group=side?uid():b.columns
      if(side){b.columns=group;b.side=side==='left'?1:0}
      const shift=(b.depth||0)-(source.depth||0)
      for(const x of items){
        x.depth=clamp((x.depth||0)+shift,0,8)
        if(group){x.columns=group;x.side=side?1-b.side:b.side}
        else{delete x.columns;delete x.side}
      }
      p.blocks.splice(p.blocks.indexOf(b)+Number(side?side==='right':!before),0,...items)
      normalizeColumnGroups(p.blocks)
    },true,p)
  }
}
function blockContents(p,b,i,num){
  if(richTypes.includes(b.type))return renderRich(p,b,i,num)
  if(b.type==='divider')return div('divider-block',h('hr'))
  if(b.type==='table')return simpleTable(p,b,!!p.locked)
  if(b.type==='database')return S.database(p,b)
  if(mediaTypes.includes(b.type))return mediaBlock(p,b,p.locked)
  if(['page','link'].includes(b.type)){
    const dest=S.doc.pages[b.page]
    if(!dest||trashed(S.doc,dest))return b.type==='page'?null:span('muted',L('页面已移除','Page removed'))
    const link=btn(pageIcon(dest,20),[span('page-link-name',title(dest)),b.type==='link'?icon('arrowUpRight',14):null],()=>S.navigate(dest),'page-link')
    link.oncontextmenu=e=>{stop(e);S.pageMenu(dest,e,true)}
    return link
  }
  if(b.type==='bookmark'){
    const url=safeURL(b.url)
    const link=h('a',{class:'bookmark',href:url||null,target:'_blank',rel:'noopener noreferrer'},
      icon('link',21),div('grow',div('truncate bookmark-title',b.name||url),div('truncate muted',url)),icon('external',16))
    if(!p.locked)link.oncontextmenu=e=>{stop(e);promptText(L('书签名称','Bookmark name'),b.name||'',v=>change(title(p),()=>b.name=v,true,p))}
    return link
  }
  if(b.type==='toc'){
    const heads=p.blocks.filter(x=>/^h[123]$/.test(x.type)&&x.html)
    return div('toc',heads.length?heads.map(x=>h('button',{class:'toc-row',style:{paddingLeft:12*(Number(x.type.at(-1))-1)+'px'},onclick:()=>jumpTo(p,x.id)},plain(x.html))):span('muted',L('页面标题会自动显示在这里','Headings will appear here')))
  }
  return fillRich(div('rich'),b.html)
}
function renderBlock(p,b,i,num){
  const body=blockContents(p,b,i,num)
  if(!body)return null
  const el=h('div',{class:'block b-'+b.type+(colors.includes(b.color)?' color-'+b.color+(b.bg?' bg-mark':' fg-mark'):''),
    'data-bid':b.id,style:{'--indent':(b.depth||0)*25+'px'}})
  el.style.setProperty('--indent',(b.depth||0)*25+'px')
  if(b.mediaCaption||p.notionLayout&&importedCaption(p.blocks[i-1],b)==='paragraph')el.classList.add('media-caption')
  if(!p.locked){
    const grip=ib('grip',tip(L('拖动排序','Drag to move'),L('点击查看操作','Click for menu')),(e,t)=>e.shiftKey?S.extendBlocks(p,b):blockMenu(p,b,t),'tiny grip',18)
    const handle=div('block-handle',ib('plus',L('添加内容块','Add a block'),(e,t)=>slashMenu(p,b,t),'tiny',17),grip)
    el.append(handle)
    dragBlock(p,b,el,grip)
  }
  el.append(body)
  const decoration=S.team?.ai.decoration(p,b)
  if(decoration)el.append(decoration)
  const count=S.team?.commentCount(p,b)||p.comments?.filter(c=>c.block===b.id&&!c.resolved).length
  if(count)el.append(btn('comment',String(count),()=>comments(p,b),'btn small block-comment'))
  return el
}
export function renderBlocks(p){
  const root=div('blocks')
  let closedDepth=-1,group=null,columns=null
  const counters=[]
  p.blocks.forEach((b,i)=>{
    const depth=b.depth||0
    if(closedDepth!==-1&&depth>closedDepth)return
    closedDepth=b.type==='toggle'&&b.closed?depth:-1
    counters.length=depth+1
    counters[depth]=b.type==='number'?(counters[depth]||0)+1:0
    const el=renderBlock(p,b,i,counters[depth]);if(!el)return
    if(b.columns){
      if(group!==b.columns){
        group=b.columns
        let maxSide=1
        for(let j=i;j<p.blocks.length&&p.blocks[j].columns===group;j++)maxSide=Math.max(maxSide,p.blocks[j].side||0)
        const count=Math.min(3,Math.max(2,maxSide+1))
        columns=div('columns'+(count===3?' columns-3':''),...Array.from({length:count},()=>div('column')))
        if(count===2&&Number.isFinite(b.columnRatio)){
          const ratio=Math.min(80,Math.max(20,b.columnRatio))
          columns.style.gridTemplateColumns='minmax(0,'+ratio+'fr) minmax(0,'+(100-ratio)+'fr)'
        }
        root.append(columns)
      }
      columns.children[clamp(b.side||0,0,columns.children.length-1)].append(el)
    }else{group=null;columns=null;root.append(el)}
  })
  return root
}
export function jumpTo(p,id){
  let target=element(p,id)
  if(!target&&byId(p,id)){
    for(const b of p.blocks)if(b.closed&&subtree(p,b).some(x=>x.id===id))b.closed=false
    S.render();target=element(p,id)
  }
  if(!target)return
  target.scrollIntoView({behavior:moving()?'smooth':'instant',block:'center'})
  target.classList.add('flash')
  setTimeout(()=>target.classList.remove('flash'),1600)
}
function comments(p: any, b?: any, quote?: any){
  if(S.team)return S.team.comments(p,b,quote)
  const text=h('textarea',{class:'input',placeholder:L('添加评论…','Add a comment…'),rows:3})
  const list=div('comments-list')
  let resolved=false
  const draw=()=>{
    const entries=(p.comments||[]).filter(c=>(!b||b.id===c.block)&&!!c.resolved===resolved)
    list.replaceChildren(...entries.map(c=>div('comment',
      div('row',span('workspace-logo','B'),span('grow',workspaceName(S.doc)),span('meta',new Date(c.time).toLocaleString()),
        ib(c.resolved?'undo':'check',c.resolved?L('重新打开','Reopen'):L('解决','Resolve'),()=>{change(title(p),()=>c.resolved=!c.resolved,true,p);draw()},'tiny'),
        ib('trash',L('删除','Delete'),()=>{change(title(p),()=>p.comments=p.comments.filter(x=>x!==c),true,p);draw()},'tiny')),
      c.block?btn(null,c.quote||plain(byId(p,c.block)?.html)||L('关联内容块','Linked block'),()=>{closeModal();jumpTo(p,c.block)},'btn small muted'):null,
      div('comment-body',c.text))))
    if(!entries.length)list.append(note(L('这里还没有评论。','No comments here yet.')))
  }
  const submit=()=>{
    if(!text.value.trim())return
    change(title(p),()=>{p.comments??=[];p.comments.push({id:uid(),block:b?.id||null,quote,text:text.value.trim(),time:Date.now()})},true,p)
    text.value='';resolved=false;draw()
  }
  text.onkeydown=e=>{if(!e.isComposing&&(e.metaKey||e.ctrlKey)&&e.key==='Enter'){stop(e);submit()}}
  draw()
  modal([modalHead(L('评论','Comments')),div('modal-body stack',
    toggle(L('显示已解决的评论','Show resolved'),false,v=>{resolved=v;draw()}),list,quote?div('muted',quote):null,text),
    div('modal-foot',btn('comment',L('发送','Send'),submit,'btn primary'))],{width:500,focus:text})
}
const emojiList=[
  ['常用','Frequently used','📚 📝 📌 📖 📒 🧭 ✍️ 📎 🎯 💡 ⭐️ 🔖 ✅ 🔥 🌱 🗓️ ✨ 🗂️ 📁 🗒️ 🗃️ 🏷️ 📋 📅 🏠'],
  ['工作与创作','Work & creativity','💼 🛠️ ⚙️ 🧪 🔬 📐 🧩 🎨 📷 🎬 🎞️ 🎥 🎧 🎹 🎼 🎤 🧵 🌐 💻 🖥️ 📱 📡 🖊️ 📣 🔗 📊 📈 🗺️ 🚀 🛰️ ⏰ 🕰️ 🏆 📦 🗄️ 🗳️'],
  ['生活','Life','☕️ 🫖 🍵 🍊 🍎 🍋 🍓 🥐 🍰 🥑 🍷 🎂 ⚽️ 🎾 🏀 🎮 🚴 🧘 🎓 🧢 🕶️ 🛋️ 🏡 💌 🐈 🐕 🐋 🐼 🐥 🐙 🦊 🦋 🐝 🦄 🐾'],
  ['自然','Nature','🌞 🌙 🌏 🌈 🌤️ 🌧️ ❄️ ⚡️ 🌊 🌿 🍀 🌸 🌷 🌻 🌹 🌵 🍁 🪷 🌳 🌴 🥥 🍄 ⛰️ 🗻 🏔️ 🌋 🏖️ 🌉 🌌 🪐 💫 ☄️'],
  ['表情与符号','Smileys & symbols','😀 😂 🥰 😎 🤩 🥳 🧐 🤔 🤓 😴 🥹 😍 👋 👍 👏 🙏 💪 ❤️ 🧡 💛 💚 💙 💜 🖤 ⭕️ ❗️ ❓ 🚩 🟢 🟡 🔵 🟣 🔴 ⚫️ 🔳 1️⃣ 2️⃣ 3️⃣']
]
function emojiPicker(target,apply,removable=false){
  const custom=input('',L('粘贴表情或输入文字','Paste emoji or type text'),v=>{
    const q=v.trim().toLowerCase()
    for(const [i,node] of [...grid.children].entries())node.hidden=q&&!emojiList[i].join(' ').toLowerCase().includes(q)
  },{maxlength:12,onkeydown:e=>{if(e.key==='Enter'&&custom.value.trim()){stop(e);dismiss();apply(custom.value.trim())}}})
  const grid=div('emoji-grid',emojiList.map(([zh,en,s])=>div('',label(L(zh,en)),div('emoji-row',s.split(' ').map(ch=>btn(null,ch,()=>{dismiss();apply(ch)},'emoji-btn'))))))
  pop(target,[div('row pad',custom,removable?btn(null,L('移除','Remove'),()=>{dismiss();apply('')},'btn subtle'):null),grid],
    {width:346,focus:custom,arrows:false})
}
function emoji(p,target){
  if(p.locked)return
  emojiPicker(target,value=>change(title(p),()=>p.icon=value,true,p),true)
}
const covers=['#34554e','#7b5360','#354560','#b89560','#58545d','#8d5541',
  'linear-gradient(130deg,#f5cf9b,#e58d70 53%,#af4e67)','linear-gradient(150deg,#dce5de,#729b9d 52%,#254252)',
  'linear-gradient(100deg,#6b5a86,#b098aa 50%,#e3cdbf)','linear-gradient(120deg,#203e3f,#3f7069,#a1ae89)',
  'linear-gradient(35deg,#19232a,#3e576d 60%,#b29a8c)','linear-gradient(160deg,#eae3da,#bfb5a9 45%,#75695e)']
function coverMenu(p,target){
  const r=pos(target)
  const save=v=>{dismiss();change(title(p),()=>{p.cover=v;p.position=50},true,p)}
  pop(r,[div('row pad',btn('upload',L('上传图片','Upload image'),()=>mediaPicker(r,'image',([m])=>save(m)),'btn'),
    btn('link',L('链接','Link'),()=>mediaPicker(r,'image',([m])=>save(m),{tab:'url'}),'btn'),grow(),
    p.cover?btn(null,L('移除','Remove'),()=>save(null),'btn subtle'):null),
    line(),label(L('颜色','Color')),div('cover-grid',covers.map((bg,i)=>h('button',{style:{background:bg},'aria-label':L('封面 ','Cover ')+(i+1),onclick:()=>save({preset:i})})))],{width:378})
}
export function coverView(p,mini=false){
  if(!p.cover)return null
  const wrap=div(mini?'mini-cover':'cover')
  if(p.cover.preset!=null)wrap.style.background=covers[p.cover.preset]||covers[0]
  else{
    const node=previewNode(p.cover,'image',{eager:!mini})
    node.style.objectPosition='center '+(p.position??50)+'%'
    wrap.append(node)
  }
  if(!mini&&!p.locked){
    const adjust=()=>{
      const control=input(p.position??50,'',v=>{const img=$('img',wrap);if(img)img.style.objectPosition='center '+v+'%'},{type:'range',min:0,max:100})
      pop(pos(wrap),[label(L('垂直位置','Vertical position')),control,btn(null,L('保存位置','Save position'),()=>{
        dismiss();change(title(p),()=>p.position=Number(control.value),true,p)
      },'btn primary wide-btn')],{align:'center'})
    }
    wrap.append(div('cover-actions',btn(null,L('更换封面','Change cover'),(e,b)=>coverMenu(p,b),'btn small'),p.cover.preset==null?btn(null,L('调整位置','Reposition'),adjust,'btn small'):null))
  }
  return wrap
}
function backlinks(p){
  return pages(S.doc).filter(other=>{
    if(other.id===p.id)return false
    if(other.blocks.some(b=>b.page===p.id||b.html?.includes('#/'+p.id)||b.html?.includes('data-ref="'+p.id+'"')))return true
    return S.doc.dbs[other.db]?.columns.some(c=>c.type==='relation'&&other.props[c.id]?.includes(p.id))
  })
}
function mobilePageActions(p,r){
  const back=backlinks(p)
  return [
    back.length?item('arrowUpRight',back.length+L(' 个反向链接',' backlinks'),()=>pop(r,[
      label(L('链接到此页面','Links to this page')),
      back.map(dest=>item(pageIcon(dest),title(dest),()=>S.navigate(dest)))
    ],{sheet:true})):null,
    !p.locked&&!p.cover?item('image',L('添加封面','Add cover'),()=>coverMenu(p,r)):null,
    item('comment',L('添加评论','Add comment'),()=>comments(p))
  ]
}
export function pageHeader(p,options: any = {}){
  const root=div('page-header')
  if(p.icon)root.append(btn(null,p.icon,(e,t)=>emoji(p,t),'page-emoji',L('更换图标','Change icon')))
  const back=backlinks(p)
  const buttons=div('doc-options',
    back.length?btn('arrowUpRight',back.length+L(' 个反向链接',' backlinks'),(e,b)=>pop(b,[label(L('链接到此页面','Links to this page')),back.map(dest=>item(pageIcon(dest),title(dest),()=>S.navigate(dest)))]),'btn small subtle'):null,
    !p.locked&&!p.icon?btn('smile',L('添加图标','Add icon'),(e,t)=>emoji(p,t),'btn small subtle'):null,
    !p.locked&&!p.cover?btn('image',L('添加封面','Add cover'),(e,t)=>coverMenu(p,t),'btn small subtle'):null,
    btn('comment',L('添加评论','Add comment'),()=>comments(p),'btn small subtle'))
  const placeholder=p.database?L('新数据库','New database'):L('未命名','New page')
  const titleEl=h('h1',{class:'page-title',role:'textbox','aria-label':L('页面标题','Page title'),dir:'auto',contenteditable:p.locked?'false':'plaintext-only','data-placeholder':placeholder,
    oninput:()=>{
      typing(p,p.id+'-title',()=>{
        p.title=titleEl.textContent.replace(/[\r\n]/g,'')
        if(p.database&&S.doc.dbs[p.blocks[0]?.db])S.doc.dbs[p.blocks[0].db].title=p.title
      })
      $$('[data-page="'+p.id+'"] .page-open>.truncate').forEach(x=>{x.textContent=title(p);x.parentElement.setAttribute('aria-label',title(p))})
      if(p.id===S.pageId){document.title=title(p)+' · '+workspaceName(S.doc);const last=$('.breadcrumb .crumb:last-child .truncate');if(last){last.textContent=title(p);last.parentElement.setAttribute('aria-label',title(p))}}
    },onblur:()=>{if(!titleEl.textContent)titleEl.replaceChildren()},
    onkeydown:e=>{
      if(p.locked||e.isComposing||e.keyCode===229||!['Enter','ArrowDown'].includes(e.key))return
      stop(e)
      const first=p.blocks[0]
      if(p.database){S.addRow(p,first);return}
      if(first&&richTypes.includes(first.type)){focusBlock(p,first,0);return}
      addText(p,0)
    },
    onpaste:e=>{
      if(p.locked)return
      stop(e)
      if(e.clipboardData.files.length){insertMedia(p,0,[...e.clipboardData.files],{before:true});return}
      const [first,...tail]=e.clipboardData.getData('text/plain').split(/\r?\n/)
      document.execCommand('insertText',false,first)
      if(tail.length){
        const more=parseMarkdown(tail.join('\n'))
        change(title(p),()=>p.blocks.unshift(...more),true,p);focusBlock(p,more.at(-1))
      }
    }},p.title)
  root.append(buttons,titleEl)
  const db=p.database&&S.doc.dbs[p.blocks[0]?.db]
  if(db?.description){
    root.append(h('div',{class:'db-description',contenteditable:p.locked||db.locked?'false':'plaintext-only',
      oninput:e=>typing(p,db.id+'-description',()=>db.description=e.target.innerText)},db.description))
  }
  const existing=p.comments?.filter(c=>!c.resolved&&!c.block)
  if(existing?.length)root.append(btn('comment',existing.length+L(' 条评论',' comments'),()=>comments(p),'btn small subtle'))
  return root
}
function emptyPageOptions(p){
  const choices=[
    ...(S.team?.emptyChoices(p)||[]),
    ['table',L('数据库','Database'),()=>change(title(p),()=>{
      p.database=true;p.full=true;p.blocks=[createDB(S.doc,p,p.title,[col('title',L('名称','Name')),col('multi',L('标签','Tags'))],[newView('table',L('表格','Table'))])]
    },true,p)],
    ['image',L('图片','Image'),()=>insertKind(p,p.blocks[0],'image')],
    ['video',L('视频','Video'),()=>insertKind(p,p.blocks[0],'video')],
    ['upload',L('导入','Import'),()=>S.importFiles(p)],
    ['book',L('模板中心','Templates'),()=>templateGallery(p)]
  ]
  return div('starter',label(L('开始使用','Get started with')),div('cluster',choices.map(([ic,text,fn])=>btn(ic,text,fn,'btn starter-btn'))))
}
export function documentView(p,peek=false){
  const root=h('article',{class:'doc'+(p.columnLayout?' column-layout':'')+(p.full||p.database?' full':'')+(p.small?' compact':'')+(p.icon?' with-icon':'')+
    (p.cover?' with-cover':'')+(p.database?' full-db':'')+(p.locked?' locked':'')+(peek?' peek-doc':'')+' font-'+(p.font||'default'),'data-doc':p.id})
  const header=pageHeader(p,{peek})
  if(p.notionLayout)root.classList.add('notion-layout')
  const content=div('page-content',header)
  if(p.template)content.prepend(div('template-banner',icon('page'),L('正在编辑数据库模板','Editing a database template')))
  const db=S.doc.dbs[p.db]
  if(db){
    root.classList.add('record-doc')
    content.append(S.rowProperties(p,db))
    if(p.notionLayout)content.append(div('record-discussion',span('',L('讨论','Discussion')),
      btn('comment',L('添加评论…','Add a comment…'),()=>comments(p),'btn subtle')))
  }
  const body=renderBlocks(p)
  content.append(body)
  if(!p.db&&!p.database&&!p.locked&&p.blocks.length===1&&p.blocks[0].type==='text'&&!plain(p.blocks[0].html)){
    const choices=emptyPageOptions(p)
    body.addEventListener('input',()=>{choices.hidden=!!$('.rich',body)?.textContent})
    content.append(choices)
  }
  const end=h('div',{class:'page-end',onclick:()=>{
    if(p.database||p.locked)return
    const b=p.blocks.at(-1)
    if(b?.type==='text'&&!plain(b.html)&&!b.columns&&element(p,b))focusBlock(p,b)
    else addText(p,p.blocks.length)
  }})
  append(root,coverView(p),content,end)
  if(!p.locked&&!p.database){
    root.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){stop(e);e.dataTransfer.dropEffect='copy'}}
    root.ondrop=e=>{if(e.dataTransfer?.files.length){stop(e);insertMedia(p,p.blocks.length-1,[...e.dataTransfer.files])}}
  }
  return root
}
export function setupEditor(){
  setupRich()
  setupSelection()
  Object.assign(S,{convert,convertBlocks,turnBlocksType,moveBlocks,blockMenu,insertKind,removeBlock,duplicateBlock,cloneBlocks,emoji,emojiPicker,comments,focusBlock,coverView,jumpTo,configureView,mobilePageActions,templates:templateGallery})
  document.addEventListener('paste',e=>{
    if(e.defaultPrevented||(e.target as any).closest('input,textarea,[contenteditable],#dialog,#pop,.db-cell')||!e.clipboardData?.files?.length)return
    const p=editing()
    if(!p||p.database||p.locked||S.cell)return
    stop(e);insertMedia(p,p.blocks.length-1,[...e.clipboardData.files])
  })
}
