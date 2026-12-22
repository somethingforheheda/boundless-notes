import {S,change,typing,title,undo,editing,pageURL} from './state.js'
import {query,visibleCols,groupBy,column,cell,display,calculate,empty,types,tagTypes,col,clamp,parseCell,setCell,parseDelimited,delimited,row,moveTo,copyPage,clone,trashPage,seedForView,readOnly,matches,trashed,uid} from './model.js'
import {$,$$,h,div,span,append,grow,icon,btn,ib,tag,item,label,line,note,pop,pos,dismiss,hasPop,modal,modalHead,closeModal,confirmAction,promptText,checkbox,preferences,pref,L,toast,copyText,stop,dragResize,fail,rebindMenu} from './ui.js'
import {cellContent,editCell,columnMenu,chooseColumnType,propertySettings,viewChange,labelFor,typeIcon,calcMenu,aggLabel,formatNumber,rowProperties,fileDrop,uniqueName} from './properties.js'
import {toolbar,settings,setupViews} from './views.js'
import {renderLayout,groupLabel} from './layouts.js'
import {mediaKind,sendFiles} from './media.js'
import {caret} from './rich.js'
import {recordTree,setRecordParent,ancestors} from './model.js'
import {input} from './ui.js'

import {viewBefore,viewAfter,touchMove,markEdge} from './motion.js'
import {attachFilters,filteredView} from './view-filters.js'
const contexts=new Map()
let rangeDrag=null,ignoreNextClick=false,pinFrame=0
function pinHeaders(){
  cancelAnimationFrame(pinFrame)
  pinFrame=requestAnimationFrame(()=>{
    for(const segment of $$('.db-segment')){
      const head=$('.db-head',segment)
      if(!head)continue
      const parent=segment.closest('.scroller')
      if(!parent)continue
      const rect=pos(segment),top=pos(parent).top
      const distance=Math.round(clamp(top-rect.top-head.offsetTop,0,Math.max(0,rect.height-head.offsetTop-head.offsetHeight-35)))
      head.style.transform=distance?'translateY('+distance+'px)':''
      head.classList.toggle('pinned',distance>0)
    }
  })
}
function selected(ctx){
  if(!S.rows.has(ctx.b.id))S.rows.set(ctx.b.id,new Set())
  return S.rows.get(ctx.b.id)
}
function selectedRows(ctx){return ctx.rows.filter(p=>selected(ctx).has(p.id))}
function selectRow(ctx,p,yes,shift=false){
  const set=selected(ctx)
  if(shift&&ctx.last){
    const a=ctx.rows.indexOf(ctx.last),b=ctx.rows.indexOf(p)
    if(a>=0)for(const x of ctx.rows.slice(Math.min(a,b),Math.max(a,b)+1))yes?set.add(x.id):set.delete(x.id)
  }else if(yes)set.add(p.id);else set.delete(p.id)
  ctx.last=p
  updateSelected(ctx)
}
function updateSelected(ctx){
  const set=selected(ctx),root=ctx.root
  for(const el of $$('.db-row',root)){
    const active=set.has(el.dataset.row)
    el.classList.toggle('selected-row',active)
    const input=$('.row-selector input',el)
    if(input)input.checked=active
  }
  const picked=selectedRows(ctx)
  root.classList.toggle('selecting-rows',picked.length>0)
  const bar=$('.bulk-holder',root)
  for(const all of $$('.check-all',root)){
    const tick=$('input',all)
    tick.checked=picked.length===ctx.rows.length&&ctx.rows.length>0
    tick.indeterminate=picked.length>0&&picked.length<ctx.rows.length
  }
  if(!bar)return
  bar.replaceChildren()
  if(!picked.length)return
  const available=picked.filter(x=>!x.locked)
  bar.append(div('bulk-bar',span('bulk-count',L('已选 ','')+picked.length+L(' 条',' selected')),
    btn('pen',L('编辑属性','Edit property'),(e,t)=>{
      const r=pos(t)
      if(!available.length)return
      pop(r,[label(L('为选中的行设置属性','Set a property for selected rows')),ctx.db.columns.filter(c=>!readOnly.includes(c.type)&&c.type!=='title'&&!S.team?.columnLocked(ctx,c)).map(c=>item(typeIcon(c),c.name,()=>editCell(ctx,available,c,r)))])
    },'btn small'),ib('duplicate',L('复制所选行','Duplicate selected'),()=>duplicateRows(ctx,picked),'',16),
    !S.team?.public?ib('trash',L('移到回收站','Move to trash'),()=>removeRows(ctx,available),'',16):null,
    ib('x',L('取消选择','Deselect'),()=>{set.clear();updateSelected(ctx)},'',16)))
}
function duplicateRows(ctx,rows){
  if(ctx.locked)return
  viewChange(ctx,()=>{
    const picked=new Set(rows.map(p=>p.id))
    for(const p of rows){
      if(ancestors(S.doc,p.parent).some(a=>picked.has(a.id)))continue
      const next=copyPage(S.doc,p,{title:title(p)+L(' 副本',' copy'),locked:false})
      moveTo(ctx.db.order,next.id,p.id,true)
    }
    selected(ctx).clear()
  })
}
function removeRows(ctx,rows){
  if(ctx.locked||S.team?.public)return
  rows=rows.filter(p=>!p.locked)
  if(!rows.length)return
  viewChange(ctx,()=>{for(const p of rows)trashPage(S.doc,p);selected(ctx).clear();S.cell=null})
  toast(rows.length+L(' 条记录已移到回收站',' pages moved to trash'),L('撤销','Undo'),()=>undo())
}
const foldedKey=(ctx,p)=>'item:'+ctx.v.id+':'+p.id
function parentPicker(ctx,p,r){
  if(ctx.configLocked||p.locked)return
  const choose=next=>{
    dismiss()
    viewChange(ctx,()=>{
      if(!setRecordParent(S.doc,p,next))throw Error(L('无法更改父项目','Unable to change the parent item'))
      if(next)S.collapsed.delete(foldedKey(ctx,next))
    })
    if(S.peekId)S.render()
  }
  const choices=div('menu-scroll')
  const find=input('',L('查找父项目…','Find parent item…'),draw)
  function draw(){
    const q=find.value.toLowerCase()
    const results=ctx.db.order.map(id=>S.doc.pages[id]).filter(x=>x&&!x.locked&&!trashed(S.doc,x)&&
      title(x).toLowerCase().includes(q)&&!ancestors(S.doc,x.id).some(a=>a.id===p.id)).slice(0,80)
    choices.replaceChildren(...results.map(x=>item('page',title(x),()=>choose(x),p.parent===x.id?icon('check',15):null)))
    if(!results.length)choices.append(note(L('没有可选的父项目','No parent items available')))
  }
  draw()
  pop(r,[label(L('更改父项目','Change parent item')),div('pad',find),
    item('arrowUpRight',L('移到顶层','Move to top level'),()=>choose(null),p.parent===ctx.db.page?icon('check',15):null),line(),choices],
    {width:300,focus:find})
}
function subitemTools(ctx,p,r){
  if(ctx.configLocked||p.locked)return null
  return [item('plus',L('添加子项目','Add sub-item'),()=>ctx.add({parent:p,inline:true})),
    item('arrowUpRight',L('更改父项目','Change parent item'),()=>parentPicker(ctx,p,r))]
}
function rowMenu(ctx,p,r){
  const selection=selected(ctx).has(p.id)?selectedRows(ctx):[p]
  pop(r,[item('panelRight',L('侧边打开','Open in side peek'),()=>ctx.open(p,{mode:'side'})),
    item('maximize',L('整页打开','Open as page'),()=>S.navigate(p)),item('link',L('复制链接','Copy link'),()=>copyText(pageURL(p))),
    item('duplicate',L('复制表格内容','Copy cells'),()=>copyText(delimited(selection.map(p=>ctx.cols.map(c=>display(S.doc,p,c))),'\t'))),
    !ctx.locked&&!p.locked?item('pen',L('编辑标题','Edit title'),()=>editCell(ctx,p,ctx.db.columns.find(c=>c.type==='title'),r)):null,
    !ctx.locked?[line(),item('checkSquare',selected(ctx).has(p.id)?L('取消选择此行','Deselect row'):L('选择记录','Select row'),()=>ctx.select(p)),
      item('plus',L('在下方插入','Insert below'),()=>ctx.add({after:p,inline:true})),
      subitemTools(ctx,p,r),
      item('duplicate',L('创建副本','Duplicate'),()=>duplicateRows(ctx,selection)),
      !p.locked&&!S.team?.public?item('trash',L('移到回收站','Move to trash'),()=>removeRows(ctx,selection),null,'danger'):null]:null],{width:230,sheet:true})
}
export function addRow(ctx,options={}){
  if(!ctx?.db||ctx.locked)return
  const {db,v}=ctx
  const template=options.template===null?null:options.template||S.doc.pages[db.default]
  const seed=seedForView(S.doc,db,filteredView(ctx),options.group,options.day)
  let p
  viewChange(ctx,()=>{
    if(template&&!template.trash){
      p=copyPage(S.doc,template,{title:'',template:false,locked:false,props:{...clone(template.props),...seed,...options.props}})
    }else p=row(S.doc,db,options.title||'',{...seed,...options.props})
    const parent=options.parent||(options.after&&S.doc.pages[options.after.parent]?.db===db.id?S.doc.pages[options.after.parent]:null)
    if(parent&&!ctx.configLocked){
      if(!setRecordParent(S.doc,p,parent))throw Error(L('无法更改父项目','Unable to change the parent item'))
      S.collapsed.delete(foldedKey(ctx,parent))
    }
    for(const c of db.columns.filter(x=>x.type==='relation'&&x.mirror))if(p.props[c.id])setCell(S.doc,p,c,p.props[c.id])
    if(options.after)moveTo(db.order,p.id,options.after.id,true)
    if(!options.keepSearch)delete S.query[ctx.b.id]
    selected(ctx).clear()
    S.limits[ctx.b.id]=Math.max(S.limits[ctx.b.id]||100,db.order.length)
  })
  if(options.silent)return p
  if(options.inline&&v.layout==='table'){
    const target=findCell(ctx.b.id,p.id,'title')
    if(target){
      target.scrollIntoView({block:'nearest',inline:'nearest'})
      activateCell(target,false)
      editCell(contexts.get(ctx.b.id)||ctx,p,column(db,'title'),target)
      return p
    }
  }
  ctx.open(p,{focus:true})
  return p
}
function mounted(id){return $('.database[data-block="'+id+'"]')}
function findCell(id,r,c){return mounted(id)?.querySelector('.db-row[data-row="'+r+'"] .db-cell[data-col="'+c+'"]')}
function activateCell(el,focus=true,extend=false){
  if(!el)return
  const block=el.closest('.database').dataset.block
  const p=el.closest('.db-row').dataset.row,c=el.dataset.col
  const prev=S.cell
  S.cell={block,p,c}
  if(extend&&prev?.block===block)S.cell.anchor=prev.anchor||{p:prev.p,c:prev.c}
  $$('.db-cell.focused,.db-cell.in-range').forEach(x=>x.classList.remove('focused','in-range'))
  el.classList.add('focused')
  if(S.cell.anchor)paintRange(contexts.get(block))
  if(focus)el.focus({preventScroll:true})
}
function bounds(ctx){
  const a=S.cell?.anchor||S.cell
  const index=(list,id)=>list.findIndex(x=>x.id===id)
  const x=index(ctx.cols,S.cell.c),y=index(ctx.drawn,S.cell.p),xx=index(ctx.cols,a.c),yy=index(ctx.drawn,a.p)
  return [Math.min(x,xx),Math.max(x,xx),Math.min(y,yy),Math.max(y,yy)]
}
function paintRange(ctx){
  if(!ctx)return
  const [left,right,top,bottom]=bounds(ctx)
  if(left<0||top<0)return
  const ids=new Set(ctx.drawn.slice(top,bottom+1).map(p=>p.id))
  const cols=new Set(ctx.cols.slice(left,right+1).map(c=>c.id))
  for(const row of $$('.db-row',ctx.root))if(ids.has(row.dataset.row)){
    for(const el of $$('.db-cell',row))if(cols.has(el.dataset.col))el.classList.add('in-range')
  }
}
function stepCell(ctx,p,c,dy,dx,extend=false){
  const active=contexts.get(ctx.b.id)||ctx
  let i=active.drawn.indexOf(p)+dy,j=active.cols.indexOf(c)+dx
  if(j>=active.cols.length){i++;j=0}
  if(j<0){i--;j=active.cols.length-1}
  if(!active.drawn[i]||!active.cols[j])return
  const el=findCell(active.b.id,active.drawn[i].id,active.cols[j].id)
  if(el){el.scrollIntoView({block:'nearest',inline:'nearest'});activateCell(el,true,extend)}
}
function pasteGrid(ctx,p,c,text){
  if(ctx.locked||p.locked)return
  let data
  try{data=parseDelimited(text,'\t')}catch(e){fail(e);return}
  if(!data.length)return
  const records=ctx.v.group||ctx.db.subitems?ctx.drawn:ctx.rows
  const start=records.indexOf(p),left=ctx.cols.indexOf(c)
  if(start<0||left<0)return
  let cols=[...ctx.cols]
  const required=Math.max(...data.map(a=>a.length))+left
  const area=S.cell?.anchor&&S.cell.block===ctx.b.id?bounds(ctx):null
  viewChange(ctx,()=>{
    const write=(record,prop,text)=>{
      if(!record||!prop||readOnly.includes(prop.type)||prop.type==='file'||prop.type==='person'||record.locked||S.team?.columnLocked(ctx,prop))return
      const v=parseCell(S.doc,prop,text,{add:!ctx.configLocked})
      if(prop.type==='number'&&text.trim()&&v==='')return
      setCell(S.doc,record,prop,v)
    }
    if(area&&data.length===1&&data[0].length===1){
      for(let y=area[2];y<=area[3];y++)for(let x=area[0];x<=area[1];x++)write(ctx.drawn[y],cols[x],data[0][0])
      return
    }
    while(!ctx.configLocked&&cols.length<required){
      const added=col('text',uniqueName(ctx.db,L('文本','Text')))
      ctx.db.columns.push(added);cols.push(added)
    }
    const seed=seedForView(S.doc,ctx.db,filteredView(ctx))
    data.forEach((line,i)=>{
      const record=records[start+i]||row(S.doc,ctx.db,'',clone(seed))
      line.forEach((value,j)=>write(record,cols[left+j],value))
    })
  },L('粘贴表格','Paste cells'))
  toast(L('已粘贴 ','Pasted ')+data.length+L(' 行',' rows'),L('撤销','Undo'),()=>undo())
}
function clearCells(ctx){
  if(!S.cell||ctx.locked)return
  const [left,right,top,bottom]=bounds(ctx)
  viewChange(ctx,()=>{
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const p=ctx.drawn[y],c=ctx.cols[x]
      if(!p||p.locked||!c||readOnly.includes(c.type)||S.team?.columnLocked(ctx,c))continue
      setCell(S.doc,p,c,['person','relation','multi','file'].includes(c.type)?[]:c.type==='check'?false:'')
    }
  })
}
function keydown(e,ctx,p,c,el){
  if(e.isComposing||e.target!==el)return
  const arrows={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}
  if(arrows[e.key]){
    stop(e);stepCell(ctx,p,c,...arrows[e.key],e.shiftKey);return
  }
  if(e.key==='Tab'){stop(e);stepCell(ctx,p,c,0,e.shiftKey?-1:1);return}
  if(e.key==='Escape'){stop(e);S.cell=null;el.blur();$$('.in-range,.focused',ctx.root).forEach(x=>x.classList.remove('focused','in-range'));return}
  if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){stop(e);ctx.open(p);return}
  if(e.key===' '&&e.shiftKey){stop(e);selectRow(ctx,p,!selected(ctx).has(p.id));return}
  if(e.metaKey||e.ctrlKey||e.altKey||ctx.locked||p.locked)return
  if(['Backspace','Delete'].includes(e.key)){stop(e);clearCells(ctx);return}
  if(['Enter','F2',' '].includes(e.key)){stop(e);editCell(ctx,p,c,el,{select:e.key==='Enter'});return}
  if(e.key.length===1&&c.type!=='check'){
    stop(e);editCell(ctx,p,c,el,{initial:e.key})
  }
}
function cellNode(ctx,p,c,x,tree){
  const {v}=ctx
  const wrap=v.wrap[c.id]??v.wrapAll
  const fixed=ctx.locked||p.locked||readOnly.includes(c.type)||!!S.team?.columnLocked(ctx,c)
  const el=h('div',{class:'db-cell type-'+c.type+(wrap?' wrap':'')+(fixed?' readonly':''),
    tabindex:0,role:'gridcell','aria-readonly':String(fixed),'data-col':c.id,'aria-label':c.name+' '+display(S.doc,p,c),
    onclick:e=>{
      if(ignoreNextClick){stop(e);return}
      if(e.target.closest('button,input,a'))return
      if(c.type==='title'&&matchMedia('(max-width:680px), (pointer:coarse)').matches&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
        if(selected(ctx).size)ctx.select(p)
        else ctx.open(p)
        return
      }
      if(e.shiftKey){stop(e);activateCell(el,true,true);return}
      if(e.metaKey||e.ctrlKey){stop(e);selectRow(ctx,p,!selected(ctx).has(p.id));return}
      activateCell(el)
      if(ctx.locked||p.locked){if(c.type==='title')ctx.open(p);return}
      if(c.type==='title'&&e.target.closest('.row-name')&&p.title&&!e.altKey){ctx.open(p);return}
      editCell(ctx,p,c,el)
    },
    onfocus:e=>{if(e.target===el&&!e.relatedTarget?.closest?.('#pop')&&!el.classList.contains('focused')&&!ctx.shiftSelecting)activateCell(el,false)},
    onpointerdown:e=>{
      if(e.shiftKey)e.preventDefault()
      if(e.pointerType==='mouse'&&e.button===0&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey&&!e.target.closest('input,button,a')){
        rangeDrag={el,block:ctx.b.id,x:e.clientX,y:e.clientY,moved:false}
      }
    },
    onkeydown:e=>keydown(e,ctx,p,c,el),
    oncontextmenu:e=>{
      if(e.target.closest('a'))return
      stop(e);activateCell(el)
      const r=pos(el)
      pop(e,[c.type==='title'?item('panelRight',L('打开页面','Open page'),()=>ctx.open(p)):null,
        !ctx.locked?item('checkSquare',selected(ctx).has(p.id)?L('取消选择此行','Deselect row'):L('选择记录','Select row'),()=>ctx.select(p)):null,
        !fixed?item('pen',L('编辑','Edit'),()=>editCell(ctx,p,c,r)):null,
        item('duplicate',L('复制单元格','Copy value'),()=>copyText(display(S.doc,p,c)),'⌘ C'),
        !fixed?item('x',L('清空','Clear'),()=>clearCells(ctx)):null,
        line(),item('more',L('行操作','Row actions'),()=>rowMenu(ctx,p,r),icon('right',14))],{width:192})
    },
    onpaste:e=>{
      if(ctx.locked)return
      stop(e)
      if(c.type==='file'&&e.clipboardData.files.length){
        if(fixed)return
        sendFiles([...e.clipboardData.files],files=>viewChange(ctx,()=>setCell(S.doc,p,c,[...cell(S.doc,p,c),...files])))
      }else pasteGrid(ctx,p,c,e.clipboardData.getData('text/plain'))
    }},cellContent(ctx,p,c))
  if(c.type==='file')fileDrop(el,ctx,p,c)
  if(c.type==='title'&&tree){
    const control=tree.count?ib(tree.closed?'right':'down',
      (tree.closed?L('展开子项目','Expand sub-items'):L('收起子项目','Collapse sub-items'))+' · '+tree.count,()=>{
        const key=foldedKey(ctx,p)
        if(tree.closed)S.collapsed.delete(key);else S.collapsed.add(key)
        S.render('db:'+ctx.db.id)
      },'sub-toggle tiny',15):!ctx.configLocked&&!p.locked?
        ib('plus',L('添加子项目','Add sub-item'),()=>ctx.add({parent:p,inline:true}),'sub-toggle sub-leaf tiny',14):span('sub-toggle')
    if(tree.count)control.setAttribute('aria-expanded',String(!tree.closed))
    control.style.marginLeft=Math.min(tree.depth*19,Math.max(0,width(ctx,c)-114))+'px'
    el.prepend(control)
    if(tree.closed)el.append(span('meta',tree.count))
  }
  if(S.cell?.block===ctx.b.id&&S.cell.p===p.id&&S.cell.c===c.id)el.classList.add('focused')
  freeze(ctx,x,el)
  return el
}
function width(ctx,c){return ctx.v.widths[c.id]||c.width||160}
function freeze(ctx,x,el){
  const end=ctx.cols.findIndex(c=>c.id===ctx.v.freeze)
  if(x>end)return
  el.classList.add('frozen')
  if(x===end)el.classList.add('freeze-last')
  const offsets=ctx.cols.slice(0,x).map((_,i)=>'var(--col-'+i+')')
  el.style.left='calc('+[(ctx.v.rowNumbers?42:0)+'px',...offsets].join(' + ')+')'
}
function dragRow(ctx,p,grip,el){
  grip.draggable=true
  if(el&&!p.locked)touchMove(grip,el,'row',()=>S.drag={type:'dbrow',db:ctx.db.id,row:p.id},()=>S.drag=null,'.db-row',t=>rowMenu(ctx,p,t))
  grip.ondragstart=e=>{
    e.stopPropagation()
    S.drag={type:'dbrow',db:ctx.db.id,row:p.id}
    e.dataTransfer.setData('text/plain',title(p))
    e.dataTransfer.effectAllowed='move'
    if(el)e.dataTransfer.setDragImage(el,10,10)
  }
  grip.ondragend=()=>{S.drag=null;$$('.drop-before,.drop-after',ctx.root).forEach(x=>x.classList.remove('drop-before','drop-after'))}
}
function tableRow(ctx,p,i,group,tree){
  const {v,b}=ctx
  const tools=div('row-tools')
  if(!ctx.locked){
    const grip=ib('grip',L('拖动排序，点击打开菜单','Drag to reorder, click for options'),(e,t)=>rowMenu(ctx,p,t),'row-grip tiny',16)
    const check=checkbox(selected(ctx).has(p.id),(yes,e)=>selectRow(ctx,p,yes,e.shiftKey||ctx.shiftSelecting),L('选择记录','Select row'))
    check.addEventListener('click',e=>ctx.shiftSelecting=e.shiftKey)
    tools.append(span('row-selector',check),grip)
    queueMicrotask(()=>dragRow(ctx,p,grip,el))
  }
  const color=(v.colors||[]).find(rule=>matches(S.doc,p,column(ctx.db,rule.col),rule))
  const el=h('div',{class:'db-row grid-line'+(selected(ctx).has(p.id)?' selected-row':'')+(color?' tinted color-'+color.color:''),
    role:'row','data-row':p.id,'aria-level':tree?tree.depth+1:null},tools,v.rowNumbers?span('row-no',String(i+1)):null,ctx.cols.map((c,x)=>cellNode(ctx,p,c,x,tree)),div('db-tail'))
  if(!ctx.locked){
    el.ondragover=e=>{
      if(S.drag?.type!=='dbrow'||S.drag.db!==ctx.db.id)return
      stop(e)
      const r=pos(el)
      markEdge(el,e.clientY<r.top+r.height/2?'before':'after')
    }
    el.ondragleave=e=>{if(!el.contains(e.relatedTarget))markEdge(el)}
    el.ondrop=e=>{
      if(S.drag?.type!=='dbrow'||S.drag.db!==ctx.db.id)return
      stop(e)
      const source=S.doc.pages[S.drag.row],after=el.classList.contains('drop-after');S.drag=null
      el.classList.remove('drop-before','drop-after')
      if(!source||source.locked||source===p)return
      if(e.altKey&&!ctx.configLocked&&!p.locked){
        viewChange(ctx,()=>{
          if(!setRecordParent(S.doc,source,p))throw Error(L('不能移入自己的子项目','Cannot move into a descendant'))
          S.collapsed.delete(foldedKey(ctx,p))
        })
        return
      }
      if(filteredView(ctx).sorts.length&&!v.group){toast(L('请先移除排序，再手动调整行顺序。','Remove sorts before manually reordering.'));return}
      viewChange(ctx,()=>{
        moveTo(ctx.db.order,source.id,p.id,after)
        if(v.group&&group!=null)moveGroup(ctx,source,group)
      })
    }
  }
  return el
}
function moveGroup(ctx,p,key){
  const c=column(ctx.db,ctx.v.group)
  if(!c||readOnly.includes(c.type)||c.type==='title'||p.locked||S.team?.columnLocked(ctx,c))return
  setCell(S.doc,p,c,parseCell(S.doc,c,key))
}
function header(ctx){
  const {v,db,cols,rows}=ctx
  const head=h('div',{class:'db-head grid-line',role:'row'})
  if(!ctx.locked){
    const boxes=checkbox(false,yes=>{
      S.rows.set(ctx.b.id,new Set(yes?ctx.rows.map(x=>x.id):[]));updateSelected(ctx)
    },L('选择所有行','Select all rows'))
    head.append(span('row-tools check-all',boxes))
  }
  if(v.rowNumbers)head.append(span('row-no','#'))
  cols.forEach((c,x)=>{
    const el=h('div',{class:'head-cell','data-col':c.id,role:'columnheader'})
    const name=btn(typeIcon(c,16),c.name,(e,t)=>columnMenu(ctx,c,el),'head-name')
    name.setAttribute('aria-haspopup','dialog')
    name.dataset.menuAction='column:'+c.id
    if(c.description)name.dataset.tip=c.description
    const sort=filteredView(ctx).sorts.find(s=>s.col===c.id)
    if(sort)el.setAttribute('aria-sort',sort.desc?'descending':'ascending')
    if(sort)name.append(icon(sort.desc?'sortDown':'sortUp',14))
    el.append(name)
    if(!ctx.configLocked){
      const size=div('col-resize')
      size.onpointerdown=e=>{
        const start=Math.round(el.getBoundingClientRect().width)
        let next=start
        dragResize(e,dx=>{
          next=clamp(Math.round(start+dx),64,1080)
          ctx.root.style.setProperty('--col-'+x,next+'px')
        },()=>{if(next!==start)viewChange(ctx,()=>v.widths[c.id]=next)})
      }
      size.ondblclick=e=>{
        stop(e)
        const canvas=document.createElement('canvas').getContext('2d')
        canvas.font='14px '+getComputedStyle(el).fontFamily
        const max=Math.max(canvas.measureText(c.name).width+25,...rows.slice(0,800).map(p=>canvas.measureText(display(S.doc,p,c)).width))
        viewChange(ctx,()=>v.widths[c.id]=clamp(Math.ceil(max+(c.type==='title'?66:34)),82,650))
      }
      name.draggable=true
      name.ondragstart=e=>{
        e.stopPropagation();S.drag={type:'dbcol',block:ctx.b.id,col:c}
        e.dataTransfer.setData('text/plain',c.name);e.dataTransfer.effectAllowed='move'
      }
      name.ondragend=()=>{S.drag=null}
      el.ondragover=e=>{
        const d=S.drag
        if(d?.type!=='dbcol'||d.block!==ctx.b.id||d.col===c)return
        stop(e);el.classList.remove('before','after')
        el.classList.add(e.clientX>pos(el).left+pos(el).width/2?'after':'before')
      }
      el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.classList.remove('before','after')}
      el.ondrop=e=>{
        const d=S.drag
        if(d?.type!=='dbcol'||d.block!==ctx.b.id)return
        stop(e);S.drag=null
        viewChange(ctx,()=>{
          const order=cols.map(x=>x.id)
          moveTo(order,d.col.id,c.id,el.classList.contains('after'))
          v.columnOrder=order
        })
      }
      el.append(size)
    }
    freeze(ctx,x,el)
    head.append(el)
  })
  head.append(div('db-tail',!ctx.configLocked?ib('plus',L('添加属性','Add property'),(e,t)=>chooseColumnType(ctx,t),'',17):null,
    ib('more',L('更多属性设置','More options'),(e,t)=>ctx.configLocked?settings(ctx,t):S.properties(ctx,t),'',17)))
  return head
}
function summary(ctx,rows){
  return div('grid-line db-summary',ctx.v.rowNumbers?span('row-no'):null,
    ctx.cols.map((c,x)=>{
      const mode=ctx.v.calc[c.id]
      const val=mode?calculate(rows.map(p=>cell(S.doc,p,c)),mode):null
      const label=mode?aggLabel(mode):L('计算','Calculate')
      const el=btn(null,[span('agg-label',label),mode?span('agg-value',typeof val==='number'?formatNumber(val,['sum','avg','median','min','max','range'].includes(mode)?c:null):String(val)):icon('down',12)],(e,t)=>!ctx.configLocked&&calcMenu(ctx,c,t),'calc-cell'+(mode?' set':''))
      freeze(ctx,x,el);return el
    }),div('db-tail'))
}
function renderTable(ctx){
  const {v,db,b}=ctx
  const grid=h('div',{class:'db-grid'+(v.lines===false?' borderless':'')+(v.compact?' compact-rows':''),role:'grid','aria-label':db.title||title(ctx.p)})
  const sizes=ctx.cols.map((c,i)=>{
    const size=width(ctx,c)+'px'
    const fit=i===0&&c.type==='title'&&ctx.cols.length>1&&!v.widths[c.id]
    ctx.root.style.setProperty('--col-'+i,fit?'min('+size+', var(--title-limit, '+size+'))':size)
    return 'var(--col-'+i+')'
  })
  ctx.root.style.setProperty('--grid',(v.rowNumbers?'42px ':'')+sizes.join(' ')+' 64px')
  const prop=column(db,v.group)
  const groups=groupBy(S.doc,ctx.rows,prop,v.hideEmpty===false)
  if(!groups.length)groups.push(['',[]])
  let count=0
  ctx.drawn=[]
  for(const [key,rows] of groups){
    const closed=S.collapsed.has(v.id+':'+key)
    const segment=div('db-segment')
    if(prop){
      const name=groupLabel(ctx,prop,key)
      const label=btn(closed?'right':'down',[name,span('group-count',String(rows.length))],()=>{
        if(closed)S.collapsed.delete(v.id+':'+key);else S.collapsed.add(v.id+':'+key)
        S.render('db:'+db.id)
      },'btn group-label','',14)
      segment.append(div('group-heading',label,!ctx.locked?ib('plus',L('在此组新建','New page in group'),()=>ctx.add({group:key,inline:true}),'tiny',16):null))
      if(closed){grid.append(segment);continue}
    }
    segment.append(header(ctx))
    const limit=S.limits[b.id]||100
    const nested=db.subitems&&(!v.subitems||v.subitems==='nested')
    const visible=nested?recordTree(rows,p=>S.collapsed.has(foldedKey(ctx,p))):rows
    for(const entry of visible.slice(0,limit)){
      const p=nested?entry.p:entry
      ctx.drawn.push(p)
      segment.append(tableRow(ctx,p,count++,key,nested?entry:null))
    }
    if(visible.length>limit)segment.append(btn('down',L('加载更多','Load more')+' · '+(visible.length-limit),()=>{
      S.limits[b.id]=limit+200;S.render('db:'+db.id)
    },'btn add-row'))
    if(!ctx.locked)segment.append(btn('plus',L('新建页面','New page'),()=>ctx.add({group:prop?key:undefined,inline:true}),'btn add-row'))
    if(!ctx.configLocked||Object.keys(v.calc).length)segment.append(summary(ctx,rows))
    grid.append(segment)
  }
  if(!ctx.rows.length&&(filteredView(ctx).filters.length||S.query[b.id]))grid.prepend(div('db-empty-hint',L('没有符合当前筛选或搜索条件的记录','No pages match the current filters or search')))
  return grid
}
function databaseTitle(ctx){
  const {db,b,p}=ctx
  if(p.database&&!ctx.expanded||b.hideTitle&&!ctx.expanded)return null
  const canEdit=!ctx.configLocked
  const name=h('div',{class:'db-title',contenteditable:canEdit?'plaintext-only':'false',role:'textbox','aria-label':L('数据库名称','Database title'),'data-placeholder':L('新数据库','New database'),
    oninput:()=>typing(p,b.id+'-db-name',()=>{
      db.title=name.textContent.replace(/\n/g,'')
      if(S.doc.pages[db.page]?.database)S.doc.pages[db.page].title=db.title
    }),
    onkeydown:e=>{if(e.key==='Enter'&&!e.isComposing){stop(e);name.blur();if(!ctx.locked&&!db.order.length)ctx.add({inline:true})}},
    onblur:()=>{if(!name.textContent)name.replaceChildren()}},db.title)
  const tools=ib('more',L('数据库操作','Database options'),(e,t)=>settings(ctx,t),'db-name-more tiny')
  tools.dataset.menuAction='db-title'
  tools.append(icon('down',18))
  return div('db-title-row',b.linked?ib('arrowUpRight',L('前往数据源','Open source'),()=>S.navigate(S.doc.pages[db.page]),'tiny'):null,name,db.locked?icon('lock',17):null,tools)
}
// Only a titled, inline database with exactly one view can share a heading.
// Full pages, expanded previews and hidden titles still need their view picker.
function databaseHeading(ctx){
  const name=databaseTitle(ctx)
  const single=!!name&&!ctx.expanded&&ctx.b.views.length===1
  ctx.root.classList.toggle('single-toolbar',single)
  if(single)return [toolbar(ctx,name)]
  return [name,toolbar(ctx)].filter(Boolean)
}
function redrawRows(ctx){
  ctx.rows=query(S.doc,ctx.db,filteredView(ctx),S.query[ctx.b.id]||'')
  ctx.drawn=ctx.rows
  const view=$('.db-canvas',ctx.root)
  const x=view.scrollLeft
  view.replaceChildren(ctx.v.layout==='table'?renderTable(ctx):renderLayout(ctx))
  view.scrollLeft=x
  updateSelected(ctx)
}
export function renderDatabase(p,b,expanded=false){
  const db=S.doc.dbs[b.db]
  if(!db||db.trash||trashed(S.doc,S.doc.pages[db.page]))return div('missing-db',icon('table'),L('数据源已移至回收站','Data source removed'))
  const v=b.views.find(x=>x.id===pref.views[b.id])||b.views[0]
  const root=h('section',{class:'database layout-'+v.layout+(expanded?' expanded':''),'data-block':b.id,'data-db':db.id})
  const ctx={p,b,v,db,root,expanded,cols:visibleCols(db,v),locked:!!(p.locked||S.doc.pages[db.page]?.locked),
    configLocked:!!(db.locked||p.locked||S.doc.pages[db.page]?.locked),
    revision:S.rev,serial:S.editSerial,access:S.team?.access}
  S.team?.configureDB(ctx)
  attachFilters(ctx,S.team&&!S.team.public?S.team.info.user.id:'')
  // Expanding the same table is a layout change. Keep its existing cells,
  // images and handlers only across this synchronous render. New data,
  // permissions, views or edits take the normal rebuild path.
  const prior=contexts.get(b.id)
  if(prior&&prior.expanded!==expanded&&prior.root.closest('#scroll')&&prior.root.isConnected&&
    v.layout==='table'&&['p','b','v','db','revision','serial','access','locked','configLocked'].every(k=>prior[k]===ctx[k])&&
    !prior.root.querySelector('video,audio,iframe,.db-cell:focus-within')){
    prior.expanded=expanded
    const live=prior.root
    live.classList.toggle('expanded',expanded)
    $(':scope > .db-title-row',live)?.remove()
    $(':scope > .db-toolbar',live).replaceWith(...databaseHeading(prior))
    for(const el of $$('.db-cell.focused,.db-cell.in-range',live))el.classList.remove('focused','in-range')
    if(live.classList.contains('selecting-rows')||S.rows.get(b.id)?.size)updateSelected(prior)
    pinHeaders()
    return live
  }
  ctx.open=(record,options={})=>S.openRow(record,{ctx,mode:v.peek||'side',...options})
  ctx.add=options=>addRow(ctx,options)
  ctx.menu=(p,r)=>rowMenu(ctx,p,r)
  ctx.move=(p,k)=>moveGroup(ctx,p,k)
  ctx.drag=(p,t)=>dragRow(ctx,p,t)
  ctx.select=p=>selectRow(ctx,p,!selected(ctx).has(p.id))
  contexts.set(b.id,ctx)
  append(root,databaseHeading(ctx),div('bulk-holder'),h('div',{class:'db-canvas','data-scroll-key':b.id}))
  redrawRows(ctx)
  pinHeaders()
  return root
}
export function refreshDatabase(id){
  const focus=document.activeElement,old=focus?.closest?.('.db-cell')
  for(const root of $$('.database[data-db="'+id+'"]')){
    const ctx=contexts.get(root.dataset.block)
    if(!ctx)continue
    const x=$('.db-canvas',root).scrollLeft,tabs=$('.db-tabs',root)?.scrollLeft||0
    const current=S.doc.pages[ctx.p.id],b=current?.blocks.find(x=>x.id===ctx.b.id)
    if(!b)continue
    const previous=viewBefore(root)
    const next=renderDatabase(current,b,ctx.expanded)
    root.replaceWith(next)
    rebindMenu(root,next)
    if($('.db-canvas',next))$('.db-canvas',next).scrollLeft=x
    if($('.db-tabs',next))$('.db-tabs',next).scrollLeft=tabs
    viewAfter(previous,next)
  }
  for(const group of $$('.row-props[data-props="'+id+'"]')){
    const p=S.doc.pages[group.dataset.record]
    if(p)group.replaceWith(rowProperties(p,S.doc.dbs[id]))
  }
  if(old&&S.cell)findCell(S.cell.block,S.cell.p,S.cell.c)?.focus({preventScroll:true})
}
export function setupDB(){
  setupViews()
  document.addEventListener('scroll',pinHeaders,true)
  window.addEventListener('resize',pinHeaders)
  document.addEventListener('pointermove',e=>{
    if(!rangeDrag||!(e.buttons&1)||hasPop())return
    if(!rangeDrag.moved&&Math.hypot(e.clientX-rangeDrag.x,e.clientY-rangeDrag.y)<5)return
    const target=e.target.closest('.db-cell')
    if(!target||target.closest('.database').dataset.block!==rangeDrag.block)return
    if(!rangeDrag.moved){
      if(target===rangeDrag.el)return
      rangeDrag.moved=true
      activateCell(rangeDrag.el,true)
    }
    if(!target.classList.contains('focused'))activateCell(target,true,true)
  })
  function endDrag(){
    if(rangeDrag?.moved){ignoreNextClick=true;setTimeout(()=>ignoreNextClick=false,0)}
    rangeDrag=null
  }
  window.addEventListener('pointerup',endDrag)
  window.addEventListener('pointercancel',endDrag)
  Object.assign(S,{database:renderDatabase,redrawRows,stepCell,pasteGrid,rowProperties,parentPicker,
    context:id=>contexts.get(id),clearContexts:keep=>{
      const ctx=keep&&contexts.get(keep)
      contexts.clear()
      if(ctx)contexts.set(keep,ctx)
    },
    addRow:(p,b)=>{const ctx=contexts.get(b.id);if(ctx)addRow(ctx)}})
  document.addEventListener('pointerdown',e=>{
    if(e.target.closest('.db-cell,#pop,.bulk-bar,.row-tools'))return
    S.cell=null
    $$('.db-cell.focused,.in-range').forEach(x=>x.classList.remove('focused','in-range'))
    for(const [id,selection] of S.rows){
      if(!selection.size||e.target.closest('.database')?.dataset.block===id)continue
      selection.clear();if(contexts.has(id))updateSelected(contexts.get(id))
    }
  },true)
  function clipboard(e,cut){
    const el=document.activeElement
    if(!S.cell||hasPop()||!el?.classList.contains('db-cell'))return
    const ctx=contexts.get(S.cell.block)
    if(!ctx)return
    const [x1,x2,y1,y2]=bounds(ctx)
    const values=ctx.drawn.slice(y1,y2+1).map(p=>ctx.cols.slice(x1,x2+1).map(c=>display(S.doc,p,c)))
    stop(e);e.clipboardData.setData('text/plain',delimited(values,'\t'))
    if(cut)clearCells(ctx)
  }
  document.addEventListener('copy',e=>clipboard(e,false))
  document.addEventListener('cut',e=>clipboard(e,true))
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||hasPop()||e.target.closest('input,textarea,.picker,[contenteditable=true],[contenteditable=plaintext-only],#dialog'))return
    const ctx=[...contexts.values()].find(c=>c.root.isConnected&&S.rows.get(c.b.id)?.size)
    if(!ctx)return
    if(e.key==='Escape'){stop(e);selected(ctx).clear();updateSelected(ctx)}
    if(e.key==='Delete'||e.key==='Backspace'){stop(e);removeRows(ctx,selectedRows(ctx))}
  })
}
