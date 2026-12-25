import {S,change,typing,title,page,editing} from './state.js'
import {cell,value,display,calculate,col,column,readOnly,tagTypes,colors,empty,uid,stringify,types,parseCell,setCell,renameOption,removeColumn,allViews,dayRange,dayKey,plusDays,safeURL,clone,clamp,trashed,sourceBlock,row,pruneFilters,insertColumn,invalidateDB,same,applyMultiDelta,reorderList} from './model.js'
import {filteredView} from './view-filters.js'
import {compileFormula,functionNames,analyzeFormula,tokenizeFormula,functionCatalog,getFunctionMeta,inspectFormulaCaret} from './formula.js'
import {$,$$,h,div,span,append,btn,ib,grow,icon,input,field,select,checkbox,pageIcon,tag,item,label,line,note,toggle,modal,modalHead,closeModal,pop,dismiss,pos,tip,confirmAction,promptText,toast,copyText,fail,L,pref,stop,focusSoon,prettyTime,submenu} from './ui.js'
import {mediaPicker,mediaKind,previewNode,fileList,lightbox,sendFiles,saveMedia} from './media.js'

export const typeName=type=>L(...types[type])
const glyphs=['page','text','star','pin','calendar','clock','status','checkSquare','person','mail','link','clip','hash','table','folder','flag','bulb','sparkles']
export const typeIcon=(c,size=16)=>icon(glyphs.includes(c?.glyph)?c.glyph:types[typeof c==='string'?c:c.type]?.[2]||'text',size)
export const labelFor=(c,name)=>tag(name,c?.options?.find(x=>x.name===name)?.color||'gray',c?.type==='status')
export const viewChange=(ctx: any, fn: any, why?: any)=>change(why||ctx.db.title||title(ctx.p),()=>{
  const schema=JSON.stringify(ctx.db.columns)
  fn()
  if(schema!==JSON.stringify(ctx.db.columns))invalidateDB(ctx.db,S.doc)
},'db:'+ctx.db.id,ctx.p)
export function uniqueName(db: any, desired: any, ignore?: any){
  let s=desired,n=2
  while(db.columns.some(c=>c!==ignore&&c.name===s))s=desired+' '+n++
  return s
}
export function dateLabel(raw: any, c?: any){
  if(!raw)return ''
  return dayRange(raw).filter(Boolean).map(part=>{
    const str=String(part)
    const moment=new Date(str.length===10?str+'T00:00:00':str)
    if(isNaN(+moment))return str
    const timed=str.includes('T')
    const lang=L('zh-CN','en-US')
    const fmt=c?.dateFormat||'long'
    const key=dayKey(moment)
    let text=fmt==='short'?key:moment.toLocaleDateString(lang,{year:'numeric',month:'short',day:'numeric'})
    if(fmt==='relative')text=key===dayKey()?L('今天','Today'):key===plusDays(1)?L('明天','Tomorrow'):key===plusDays(-1)?L('昨天','Yesterday'):text
    if(timed)text+=' '+moment.toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit',hour12:false})
    return text
  }).join(' → ')
}
function linkNode(v,type){
  const url=type==='url'?safeURL(v):type==='email'?'mailto:'+encodeURIComponent(v):'tel:'+v.replace(/[^\d+]/g,'')
  if(!url)return span('cell-text',v)
  let content=v
  if(type==='url'){
    const u=new URL(url)
    const path=(u.pathname==='/'&&!u.search?'':u.pathname)+u.search+u.hash
    const short=path.length>17?path.slice(0,4)+'…'+path.slice(-6):path
    content=[span('url-domain',u.hostname.replace(/^www\./,'')),span('url-path',short)]
  }
  return h('a',{class:'data-url truncate',href:url,target:'_blank',rel:'noopener noreferrer','data-tip':v,onclick:e=>e.stopPropagation()},content)
}
export function formatNumber(v: any, c?: any){
  if(typeof v!=='number')return stringify(v)
  const fmt=c?.format||'plain'
  if(fmt==='plain')return String(v)
  const opts: Intl.NumberFormatOptions = {maximumFractionDigits:4}
  if(fmt==='percent')opts.style='percent'
  if(['CNY','USD','EUR','JPY','GBP'].includes(fmt)){opts.style='currency';opts.currency=fmt}
  return new Intl.NumberFormat(L('zh-CN','en-US'),opts).format(v)
}
export function cellContent(ctx,p,c,options: any = {}){
  const v=options.hasVal?options.val:cell(S.doc,p,c)
  if(c.type==='title'){
    const open=()=>ctx.root?.classList.contains('selecting-rows')&&matchMedia('(max-width:680px), (pointer:coarse)').matches?ctx.select(p):ctx.open(p)
    return [ctx.v?.showPageIcon===false?null:btn(pageIcon(p,18),null,open,'row-icon',L('打开页面','Open page')),span('row-name cell-text'+(p.title?'':' dim-text'),title(p)),
      !options.plain?btn('panelRight',L('打开','OPEN'),open,'open-row',L('在页面中打开','Open as page'),13):null]
  }
  if(c.type==='check'){
    const tick=checkbox(v,next=>{if(!ctx.locked&&!p.locked&&!S.team?.columnLocked(ctx,c))commit(ctx,[p],c,next)},c.name)
    tick.disabled=!!(p.locked||ctx.locked||S.team?.columnLocked(ctx,c))
    return tick
  }
  if(empty(v))return options.placeholder?span('empty-value',L('空','Empty')):null
  if(c.type==='person')return v.map(id=>tag(globalThis.boundlessName?.(id)||'成员','blue'))
  if(tagTypes.includes(c.type))return (Array.isArray(v)?v:[v]).map(x=>labelFor(c,x))
  if(c.type==='file'){
    return v.map((m,i)=>{
      const kind=mediaKind(m)
      const content=kind==='image'?previewNode(m,'image',{thumb:true}):[icon(kind==='file'?'clip':kind,15),span('truncate',m.name)]
      return btn(null,content,(e,t)=>lightbox(v,i,kind,$('img',t)),'file-chip',m.name)
    })
  }
  if(c.type==='relation'){
    return v.map(id=>S.doc.pages[id]).filter(x=>!trashed(S.doc,x)).map(x=>btn(pageIcon(x,16),title(x),()=>S.openRow(x),'rel-chip'))
  }
  if(['url','email','phone'].includes(c.type))return linkNode(stringify(v),c.type)
  if(['date','created','updated'].includes(c.type))return span('cell-text',dateLabel(v,c))
  if(typeof v==='number'){
    const num=span('number-value',formatNumber(v,c))
    if(c.style==='bar'||c.style==='ring'){
      const pct=clamp(v/Number(c.max||100)*100,0,100)
      return [num,h('span',{class:'value-'+c.style+' color-'+(c.color||'green'),style:{background:c.style==='ring'?'conic-gradient(var(--ink) '+pct+'%, var(--active) 0)':'linear-gradient(to right,var(--ink) '+pct+'%, var(--active) 0)'}})]
    }
    return num
  }
  if(typeof v==='boolean')return icon(v?'checkSquare':'square',16)
  const text=stringify(v)
  if(['formula','rollup'].includes(c.type)&&text.startsWith('⚠ '))return span('cell-text danger',icon('alert',15),' ',text.slice(2))
  return span('cell-text',text)
}
function commit(ctx: any, rows: any, c: any, v: any, after?: any){
  if(ctx.locked||readOnly.includes(c.type)||S.team?.columnLocked(ctx,c))return
  // A remote patch can replace a record while the picker stays mounted.
  const db=S.doc.dbs[ctx.db.id]
  if(!db||db.trash||column(db,c.id)?.type!==c.type)return
  rows=rows.map(r=>S.doc.pages[r.id])
  if(rows.some(r=>!r||r.db!==db.id||trashed(S.doc,r)))return
  c=column(db,c.id)
  const hint={type:'db',db:ctx.db.id,kind:'cell',rows,colId:c.id,delta:!after&&rows.length===1&&c.type!=='relation',multiDelta:!after&&rows.length<=200&&c.type!=='relation'}
  change(c.name,()=>{
    for(const p of rows)if(!p.locked)setCell(S.doc,p,c,clone(v))
    after?.()
  },hint,rows[0])
}
function commitMulti(ctx: any, rows: any[], c: any, added: any[] = [], removed: any[] = [], before?: any){
  viewChange(ctx,()=>{
    before?.()
    for(const rec of rows){
      if(rec.locked)continue
      setCell(S.doc,rec,c,applyMultiDelta(cell(S.doc,rec,c)||[],added,removed))
    }
  })
}
function optionEdit(ctx: any, c: any, option: any, target: any, back?: any){
  const r=pos(target)
  const name=input(option.name,L('选项名称','Option name'),null,{onkeydown:e=>{if(e.key==='Enter'){stop(e);save()}}})
  const save=()=>{
    const next=name.value.trim()
    if(!next)return
    if(c.options.some(o=>o!==option&&o.name===next))return toast(L('已有相同名称','Name already exists'))
    dismiss()
    viewChange(ctx,()=>renameOption(S.doc,ctx.db,c,option.name,next))
    back?.()
  }
  pop(r,[div('pad row',name,ib('check',L('保存','Save'),save)),line(),label(L('颜色','Color')),
    colors.map((color,i)=>item(span('swatch color-'+color),L(['灰色','棕色','橙色','黄色','绿色','蓝色','紫色','粉色','红色'][i],color[0].toUpperCase()+color.slice(1)),()=>{
      viewChange(ctx,()=>{option.color=color;if(name.value.trim())renameOption(S.doc,ctx.db,c,option.name,name.value.trim())})
      back?.()
    },option.color===color?icon('check',15):null)),line(),
    item('trash',L('删除选项','Delete option'),()=>confirmAction(L('删除选项？','Delete option?'),L('所有使用此选项的记录都会更新。','This will update every page using this option.'),()=>{
      viewChange(ctx,()=>renameOption(S.doc,ctx.db,c,option.name,''));back?.()
    },L('删除','Delete'),true),null,'danger')],{width:214,focus:name,select:true})
}
function tagsPicker(ctx,rows,c,target,initial=''){
  const r=pos(target),multi=c.type==='multi'
  const get=()=>cell(S.doc,rows[0],c)
  const selected=()=>multi?[...get()]:get()?[get()]:[]
  const chips=div('chosen-tags')
  const results=div('menu-scroll')
  const text=input(initial,L('搜索或创建…','Search or create…'),draw,{class:'tag-input',onkeydown:e=>{
    if(e.key==='Backspace'&&!text.value&&selected().length){stop(e);choose(selected().at(-1),true)}
    if(e.key==='Enter'&&!e.isComposing){stop(e);($('.current',results)||$('.tag-option',results))?.click()}
  }})
  const reopen=()=>tagsPicker(ctx,rows,c,r)
  function choose(name,remove=false,newName=false){
    const prev=selected()
    const addOption=newName?()=>c.options.push({name,color:colors[(c.options.length+4)%colors.length]}):null
    if(!multi){
      dismiss()
      commit(ctx,rows,c,remove?'':name,addOption)
      return
    }
    const removing=remove||prev.includes(name)
    commitMulti(ctx,rows,c,removing?[]:[name],removing?[name]:[],addOption)
    text.value='';draw();text.focus()
  }
  function draw(){
    const q=text.value.trim().toLowerCase(),items=selected()
    chips.replaceChildren(...items.map(name=>{
      const chip=labelFor(c,name)
      chip.append(ib('x',L('移除','Remove'),()=>choose(name,true),'tiny',12))
      return chip
    }))
    results.replaceChildren(label(L('选择选项或创建一个','Select an option or create one')))
    for(const o of c.options.filter(o=>o.name.toLowerCase().includes(q))){
      const option=item(null,labelFor(c,o.name),()=>choose(o.name),items.includes(o.name)?icon('check',15):null,'tag-option keep')
      const handle=ib('more',L('编辑选项','Edit option'),(e,t)=>optionEdit(ctx,c,o,t,reopen),'tiny',16)
      results.append(div('option-line',option,!ctx.configLocked?handle:null))
    }
    if(q&&!c.options.some(o=>o.name.toLowerCase()===q)&&!ctx.configLocked){
      results.append(item('plus',[span('',L('新建','Create')),tag(text.value.trim(),colors[(c.options.length+4)%colors.length])],()=>choose(text.value.trim(),false,true),null,'tag-option keep'))
    }
    if(!multi&&items.length)results.append(item('x',L('清空','Clear'),()=>choose('',true),null,'keep'))
    $('.tag-option',results)?.classList.add('current')
  }
  draw()
  pop(r,[div('tag-top',chips,text),results],{over:true,width:Math.max(260,Math.min(450,r.width+25)),focus:text,cls:'tag-menu',sheet:true})
}
function relationPicker(ctx,rows,c,target){
  const r=pos(target),dest=S.doc.dbs[c.target]
  if(!dest)return toast(L('请在属性设置中选择目标数据库。','Choose a database in property settings.'))
  const canCreateInDest=!dest.locked&&!S.doc.pages[dest.page]?.locked&&(!S.team||(S.team.info?.dbRoles?.[dest.id]??5)>=3)
  const list=div('menu-scroll'),query=input('',L('搜索或新建页面…','Search or create page…'),draw,{onkeydown:e=>{
    if(e.key==='Enter'&&!e.isComposing){stop(e);($('.current',list)||$('.item',list))?.click()}
  }})
  function draw(){
    const selected=cell(S.doc,rows[0],c)
    const selectedSet=new Set(selected)
    const term=query.value.trim(),lower=term.toLowerCase()
    list.replaceChildren(label(dest.title||title(S.doc.pages[dest.page])))
    const MAX_SHOWN=80
    let shown=0,totalMatches=0
    const appendCandidate=(id: string)=>{
      const p=S.doc.pages[id]
      if(trashed(S.doc,p))return
      if(lower&&!title(p).toLowerCase().includes(lower))return
      totalMatches++
      if(shown>=MAX_SHOWN)return
      shown++
      list.append(item(pageIcon(p),title(p),()=>{
        const removing=selected.includes(id)
        if(c.single)commit(ctx,rows,c,removing?[]:[id])
        else commitMulti(ctx,rows,c,removing?[]:[id],removing?[id]:[])
        if(c.single)dismiss();else{query.value='';draw();query.focus()}
      },selectedSet.has(id)?icon('check',15):null,'keep'))
    }
    // Always surface already-linked records first, then cap remaining candidates for 100k DBs
    for(const id of selected)appendCandidate(id)
    for(let i=0;i<dest.order.length;i++){
      const id=dest.order[i]
      if(selectedSet.has(id))continue
      appendCandidate(id)
      if(!lower&&shown>=MAX_SHOWN){totalMatches=dest.order.length;break}
    }
    if(totalMatches>shown){
      list.append(note(L('已显示前 '+shown+' 条，共 '+totalMatches+' 条；输入关键词精确定位','Showing first '+shown+' of '+totalMatches+'; type to filter')))
    }
    if(term&&canCreateInDest)list.append(item('plus',L('新建 ','Create ')+term,()=>{
      viewChange(ctx,()=>{
        const p=row(S.doc,dest,term)
        for(const rec of rows){
          if(rec.locked)continue
          const existing=cell(S.doc,rec,c)||[]
          setCell(S.doc,rec,c,c.single?[p.id]:[...new Set([...existing,p.id])])
        }
      })
      if(c.single)dismiss();else{query.value='';draw();query.focus()}
    },null,'keep'))
    if(selected.length)list.append(item('x',L('清除关联','Clear relations'),()=>commit(ctx,rows,c,[])))
    $('.item',list)?.classList.add('current')
  }
  draw();pop(r,[div('pad',query),list],{over:true,width:310,focus:query,active:true,sheet:true})
}
export function calendarGrid(date,render,weekStart=1){
  const first=new Date(date.getFullYear(),date.getMonth(),1,12)
  const offset=(first.getDay()-weekStart+7)%7
  const total=new Date(date.getFullYear(),date.getMonth()+1,0).getDate()
  const n=Math.ceil((offset+total)/7)*7
  return Array.from({length:n},(_,i)=>{
    const d=new Date(first);d.setDate(i-offset+1)
    return render(d,dayKey(d),d.getMonth()!==date.getMonth())
  })
}
export const weekLabels=(start=1)=>Array.from({length:7},(_,i)=>L('日一二三四五六'[(i+start)%7],['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][(i+start)%7]))
export const monthText=date=>date.toLocaleDateString(L('zh-CN','en-US'),{year:'numeric',month:'long'})
function datePicker(ctx,rows,c,target){
  const initial=cell(S.doc,rows[0],c)
  let [start,end]=dayRange(initial)
  let timed=start.includes('T'),range=!!end,endpoint=0
  let month=new Date((start||dayKey()).slice(0,10)+'T12:00')
  if(!Number.isFinite(+month))month=new Date()
  let modified=false
  const dates=div('date-inputs'),cal=div('date-grid'),header=div('date-head')
  function update(){
    dates.replaceChildren()
    const props={type:timed?'datetime-local':'date',onkeydown:e=>{if(e.key==='Enter'&&!e.isComposing){stop(e);dismiss()}}}
    const a=input(start,'',v=>{start=v;modified=true;draw()},props)
    a.onfocus=()=>endpoint=0;dates.append(a)
    if(range){
      const b=input(end,'',v=>{end=v;modified=true;draw()},props)
      b.onfocus=()=>endpoint=1;dates.append(b)
    }
    draw()
  }
  function turn(n){month=new Date(month.getFullYear(),month.getMonth()+n,1);draw()}
  function pick(key){
    modified=true
    const fmt=old=>key+(timed?'T'+(old.slice(11,16)||'09:00'):'')
    if(range&&endpoint===1){end=fmt(end);if(start&&end<start)[start,end]=[end,start];endpoint=0}
    else{start=fmt(start);if(range&&(!end||end<start))end=start;endpoint=1}
    if(!range&&!timed){dismiss('escape');commit(ctx,rows,c,start)}
    else update()
  }
  function draw(){
    header.replaceChildren(span('grow',monthText(month)),ib('left',L('上个月','Previous month'),()=>turn(-1),'tiny',15),
      ib('bullet',L('本月','This month'),()=>{month=new Date();draw()},'tiny',14),ib('right',L('下个月','Next month'),()=>turn(1),'tiny',15))
    const ws=pref.weekStart===0?0:1
    cal.replaceChildren(...weekLabels(ws).map(x=>span('weekday',x)),...calendarGrid(month,(d,k,other)=>{
      let cls='day'+(other?' muted-day':'')+(k===dayKey()?' today':'')
      if(k===start.slice(0,10)||range&&k===end.slice(0,10))cls+=' selected'
      else if(range&&k>start.slice(0,10)&&k<end.slice(0,10))cls+=' between'
      return btn(null,String(d.getDate()),()=>pick(k),cls,k)
    },ws))
  }
  const save=reason=>{
    if(reason==='escape'||!modified)return
    if(range&&end&&end<start)[start,end]=[end,start]
    commit(ctx,rows,c,range&&end&&start?{start,end}:start)
  }
  update()
  pop(target,[dates,header,cal,line(),
    toggle(L('结束日期','End date'),range,v=>{range=v;if(range){start=start||(dayKey()+(timed?'T09:00':''));end=end||start;endpoint=1}modified=true;update()},'calendar'),
    toggle(L('包含时间','Include time'),timed,v=>{
      timed=v;const fmt=x=>v?(x.includes('T')?x.slice(0,16):x.slice(0,10)+'T09:00'):x.slice(0,10)
      start=fmt(start||dayKey());end=end?fmt(end):'';modified=true;update()
    },'clock'),line(),div('row',btn(null,L('清除','Clear'),()=>{dismiss('escape');commit(ctx,rows,c,'')},'btn subtle'),
      btn(null,L('今天','Today'),()=>pick(dayKey()),'btn subtle'),grow(),btn(null,L('完成','Done'),()=>dismiss(),'btn primary'))],
    {width:285,cls:'date-pop',arrows:false,close:save,sheet:true})
}
function filesPicker(ctx,rows,c,target){
  const r=pos(target)
  const files=cell(S.doc,rows[0],c)
  const add=added=>rows.length>1?commitMulti(ctx,rows,c,added,[]):commit(ctx,rows,c,[...files,...added])
  const actions=div('row',
    btn('upload',L('添加文件','Add files'),()=>mediaPicker(r,'file',add,{multiple:true}),'btn block-btn'),
    btn('link',L('链接','Link'),()=>mediaPicker(r,'file',add,{multiple:true,tab:'url'}),'btn'))
  const drop=h('div',{class:'file-drop',ondragover:e=>{stop(e);drop.classList.add('drop-over')},ondragleave:()=>drop.classList.remove('drop-over'),
    ondrop:e=>{stop(e);dismiss();sendFiles([...e.dataTransfer.files],add)}},
    files.length?fileList(files,next=>{commit(ctx,rows,c,next);filesPicker(ctx,rows,c,r)}):note(L('拖放文件，或点击下方按钮上传。','Drop files here or upload below.')),line(),actions)
  pop(r,[drop],{width:352,over:true,sheet:true})
}
export function fileDrop(el,ctx,p,c){
  if(!c||p.locked||ctx.locked||S.team?.columnLocked(ctx,c))return
  el.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.includes('Files'))return
    stop(e);el.classList.add('drop-over')
  })
  el.addEventListener('dragleave',()=>el.classList.remove('drop-over'))
  el.addEventListener('drop',e=>{
    if(!e.dataTransfer?.files.length)return
    stop(e);el.classList.remove('drop-over')
    sendFiles([...e.dataTransfer.files],files=>commit(ctx,[p],c,[...cell(S.doc,p,c),...files]))
  })
}
export function editCell(ctx,p,c,target,options: any = {}){
  const rows=Array.isArray(p)?p:[p];p=rows[0]
  if(!p||!c||ctx.locked||p.locked||S.team?.columnLocked(ctx,c))return
  if(readOnly.includes(c.type)){
    if(!ctx.configLocked&&['formula','rollup'].includes(c.type))propertySettings(ctx,c,target)
    return
  }
  const v=cell(S.doc,p,c)
  const r=pos(target)
  if(c.type==='person'&&S.team)return S.team.personPicker(rows,c,r,next=>{
    if(next&&!Array.isArray(next)&&(next.add||next.remove))commitMulti(ctx,rows,c,next.add||[],next.remove||[])
    else commit(ctx,rows,c,next)
  })
  if(tagTypes.includes(c.type))return tagsPicker(ctx,rows,c,r,options.initial)
  if(c.type==='date')return datePicker(ctx,rows,c,r)
  if(c.type==='check')return commit(ctx,rows,c,!v)
  if(c.type==='relation')return relationPicker(ctx,rows,c,r)
  if(c.type==='file')return filesPicker(ctx,rows,c,r)
  const current=options.initial??stringify(v)
  const control=h('textarea',{class:'cell-input',rows:1,placeholder:c.name,'aria-label':c.name,value:current,spellcheck:c.type==='text'})
  control.inputMode=c.type==='number'?'decimal':c.type==='url'?'url':'text'
  const resize=()=>{
    control.style.height='auto';control.style.height=clamp(control.scrollHeight,36,300)+'px'
    control.closest('.popover')?.reposition?.()
  }
  control.oninput=resize
  let composing=false
  control.addEventListener('compositionstart',()=>{composing=true})
  control.addEventListener('compositionend',()=>{composing=false})
  control.onkeydown=e=>{
    if(e.isComposing||composing||e.keyCode===229)return
    if((e.key==='Enter'&&!e.shiftKey)||e.key==='Tab'){
      stop(e);const tab=e.key==='Tab';dismiss()
      if(!ctx.detail)S.stepCell?.(ctx,p,c,tab?0:1,tab?(e.shiftKey?-1:1):0)
    }
  }
  control.onpaste=e=>{
    const text=e.clipboardData.getData('text/plain')
    if(!ctx.detail&&text.includes('\t')&&S.pasteGrid){stop(e);dismiss('escape');S.pasteGrid(ctx,p,c,text)}
  }
  function save(reason){
    S.setEditingCell?.(null)
    if(reason==='escape'||control.value===stringify(v))return
    const raw=control.value
    const next=parseCell(S.doc,c,raw)
    if(c.type==='number'&&raw.trim()&&next===''){toast(L('数字格式无效，已保留原值','Invalid number. Original value kept.'));return}
    function submit(expected){
      const live=S.doc.pages[p.id],db=S.doc.dbs[ctx.db.id]
      if(!live||live.locked||trashed(S.doc,live)||!db||db.trash||column(db,c.id)?.type!==c.type){
        toast(L('记录或属性已变更，无法保存。','The record or property has changed.'))
        return
      }
      const latest=cell(S.doc,live,c)
      if(rows.length===1&&!same(latest,expected)){
        if(same(latest,next))return
        return confirmAction(L('此单元格已被其他人修改','This cell has changed'),
          div('stack',note(L('当前内容','Current value')),div('',stringify(latest)),
            note(L('我的输入','My draft')),div('',raw)),
          ()=>submit(latest),L('使用我的输入','Use my draft'))
      }
      commit(ctx,rows,c,next)
    }
    submit(v)
  }
  const body=[control]
  if(['url','email','phone'].includes(c.type)&&v)body.push(line(),div('row pad',linkNode(v,c.type),grow(),ib('duplicate',L('复制','Copy'),()=>copyText(v),'tiny',16)))
  if(ctx.b?.id)S.setEditingCell?.({block:ctx.b.id,rowId:p.id,colId:c.id})
  pop(r,body,{over:true,width:clamp(Math.ceil(r.width)+2,200,620),x:-1,y:-1,gap:0,focus:control,select:!!options.select,cls:'text-cell-pop',arrows:false,close:save})
  resize()
  if(!options.select)queueMicrotask(()=>control.setSelectionRange(control.value.length,control.value.length))
}
const aggregations={all:['显示原始值','Show original'],uniqueValues:['显示唯一值','Show unique values'],count:['全部计数','Count all'],filled:['非空计数','Count not empty'],empty:['空值计数','Count empty'],unique:['唯一值计数','Count unique'],percent:['非空百分比','Percent not empty'],percentEmpty:['空值百分比','Percent empty'],sum:['求和','Sum'],avg:['平均值','Average'],median:['中位数','Median'],min:['最小值','Min'],max:['最大值','Max'],range:['范围','Range'],checked:['已勾选','Checked'],unchecked:['未勾选','Unchecked'],percentChecked:['勾选百分比','Percent checked'],earliest:['最早日期','Earliest date'],latest:['最晚日期','Latest date']}
export function aggOptions(c,rollup=false){
  let modes=rollup?['all','uniqueValues']:[]
  modes.push('count','filled','empty','unique','percent','percentEmpty')
  if(['number','formula','rollup'].includes(c?.type))modes.push('sum','avg','median','min','max','range')
  if(['date','created','updated'].includes(c?.type))modes.push('earliest','latest')
  if(c?.type==='check')modes.push('checked','unchecked','percentChecked')
  return modes.map(id=>[id,L(...aggregations[id])])
}
export const aggLabel=id=>aggregations[id]?L(...aggregations[id]):''
function calcOptions(ctx,c){
  const v=ctx.v
  return [item('x',L('无','None'),()=>viewChange(ctx,()=>delete v.calc[c.id]),!v.calc[c.id]?icon('check',15):null),
    ...aggOptions(c).map(([id,text])=>item('sigma',text,()=>viewChange(ctx,()=>v.calc[c.id]=id),v.calc[c.id]===id?icon('check',15):null))]
}
export function calcMenu(ctx,c,r){
  pop(r,[label(c.name),calcOptions(ctx,c)],{width:204,above:true})
}
function changeType(ctx,c,type,target){
  if(type===c.type||c.type==='title')return
  const run=()=>{
    viewChange(ctx,()=>{
      const copy=col(type,c.name,c.width,{id:c.id})
      const entries=Object.values(S.doc.pages).filter(p=>p.db===ctx.db.id).map(p=>[p,display(S.doc,p,c)])
      const orig=c.type
      if(tagTypes.includes(orig)&&tagTypes.includes(type))copy.options=clone(c.options)
      if(c.mirror&&column(S.doc.dbs[c.target],c.mirror))delete column(S.doc.dbs[c.target],c.mirror).mirror
      for(const key in c)delete c[key]
      Object.assign(c,copy)
      for(const [p,raw] of entries){
        delete p.props[c.id]
        if(!readOnly.includes(type))setCell(S.doc,p,c,parseCell(S.doc,c,raw))
      }
      for(const v of allViews(S.doc,ctx.db)){
        delete v.calc[c.id]
        v.filters=pruneFilters(v.filters,c.id)
        if(v.colors)v.colors=v.colors.filter(f=>f.col!==c.id)
      }
    })
    propertySettings(ctx,c,target)
  }
  if(ctx.db.order.some(id=>!empty(cell(S.doc,S.doc.pages[id],c))))confirmAction(L('更改属性类型？','Change property type?'),
    L('无法转换的值将被清空。可用撤销恢复。','Incompatible values will be cleared. You can undo this.'),run,L('更改','Change'))
  else run()
}
export function chooseColumnType(ctx: any, target: any, c?: any, near?: any, after: any = true){
  const r=pos(target)
  const list=div('menu-scroll')
  const q=input('',L('搜索属性类型…','Find a type…'),draw)
  function draw(){
    list.replaceChildren()
    for(const [type,info] of Object.entries(types)){
      if(type==='title'||!info.join(' ').toLowerCase().includes(q.value.trim().toLowerCase()))continue
      list.append(item(typeIcon(type),typeName(type),()=>{
        if(c)return changeType(ctx,c,type,r)
        const next=col(type,uniqueName(ctx.db,typeName(type)))
        viewChange(ctx,()=>{
          insertColumn(S.doc,ctx.db,next,near,after)
          if(type==='status')for(const id of ctx.db.order)if(S.doc.pages[id])S.doc.pages[id].props[next.id]=next.options[0]?.name
        })
        propertySettings(ctx,next,r,true)
      },c?.type===type?icon('check',16):null))
    }
    $('.item',list)?.classList.add('current')
  }
  draw()
  pop(r,[div('pad',q),label(c?L('更改类型','Change type'):L('新建属性','New property')),list],{width:254,focus:q})
}
function addOption(ctx: any, c: any, target: any, back?: any){
  const name=input('',L('新选项','New option'),null,{onkeydown:e=>{if(e.key==='Enter'){stop(e);save()}}})
  function save(){
    const s=name.value.trim()
    if(!s||c.options.some(o=>o.name===s))return
    dismiss();viewChange(ctx,()=>c.options.push({name:s,color:colors[(c.options.length+4)%colors.length]}));back()
  }
  pop(target,div('row pad',name,ib('plus',L('添加','Add'),save)),{focus:name,width:255})
}
function updateName(ctx: any, c: any, desired: any, metadata?: any){
  const s=desired.trim()||c.name
  if(c.name===s&&(!metadata||Object.keys(metadata).every(k=>metadata[k]===(c[k]||''))))return
  const next=uniqueName(ctx.db,s,c)
  viewChange(ctx,()=>{
    if(metadata)for(const [k,v] of Object.entries(metadata)){if(v)c[k]=v;else delete c[k]}
    if(c.name===next)return
    for(const f of ctx.db.columns.filter(o=>o.type==='formula'&&o.formula)){
      try{
        const toks=tokenizeFormula(f.formula)
        const edits: Array<{start:number;end:number;text:string}>=[]
        for(let i=0;i<toks.length;i++){
          // Match prop("oldName") with arbitrary whitespace inside parens
          if(toks[i].raw==='prop'&&toks[i+1]?.raw==='('&&toks[i+2]?.kind==='string'&&toks[i+2].value===c.name&&toks[i+3]?.raw===')'){
            edits.push({start:toks[i+2].start,end:toks[i+2].end,text:JSON.stringify(next)})
          }
        }
        if(edits.length){
          let updated=f.formula
          for(let k=edits.length-1;k>=0;k--){
            updated=updated.slice(0,edits[k].start)+edits[k].text+updated.slice(edits[k].end)
          }
          f.formula=updated
        }
      }catch{
        for(const quoted of [JSON.stringify(c.name),"'"+c.name.replaceAll('\\','\\\\').replaceAll("'","\\'")+"'"]){
          f.formula=f.formula.replaceAll('prop('+quoted+')',()=>'prop('+JSON.stringify(next)+')')
        }
      }
    }
    c.name=next
  })
}
function formulaDialog(ctx,c){
  const colTypes=Object.fromEntries(ctx.db.columns.map(o=>[o.name,o.type]))
  const text=h('textarea',{class:'input formula-input formula-textarea',spellcheck:false,rows:5,placeholder:'prop("数量") * prop("单价")',value:c.formula||''})
  const highlight=h('pre',{class:'formula-highlight','aria-hidden':'true'})
  const editorWrap=div('formula-editor-wrap',highlight,text)
  const sigBar=div('formula-sig-bar')
  sigBar.hidden=true
  const suggest=div('formula-suggest')
  suggest.hidden=true
  const result=div('formula-result'),typeTag=span('formula-type-badge','')
  const rows=ctx.db.order.map(id=>S.doc.pages[id]).filter(p=>p&&!p.trash)
  let i=0,activeSuggest=0,suggestItems=[],activeCategory='all'

  const typeLabels={number:L('数字','Number'),string:L('文本','Text'),boolean:L('布尔','Bool'),date:L('日期','Date'),list:L('列表','List'),page:L('页面','Page'),any:L('动态','Any'),unknown:L('错误','Error')}
  const categories=[['all',L('全部','All')],['property',L('属性','Prop')],['logic',L('逻辑','Logic')],['math',L('数学','Math')],['text',L('文本','Text')],['date',L('日期','Date')],['list',L('列表','List')]]

  const insert=(s,inside=false)=>{
    const selected=text.value.slice(text.selectionStart,text.selectionEnd)
    text.setRangeText(inside?s.slice(0,-1)+selected+')':s,text.selectionStart,text.selectionEnd,'end')
    if(inside&&!selected)text.setSelectionRange(text.selectionEnd-1,text.selectionEnd-1)
    suggest.hidden=true
    text.focus();draw()
  }

  function renderHighlight(src,analysis,caretInfo){
    highlight.replaceChildren()
    if(!src){highlight.append(document.createTextNode('\n'));return}
    const errStart=analysis.diagnostics[0]?.start??-1
    const errEnd=analysis.diagnostics[0]?.end??-1
    const matchSet=new Set(caretInfo.matchingBrackets||[])
    const badSet=new Set(caretInfo.unmatchedBrackets||[])
    const tokens=analysis.tokens||[]
    let cursor=0
    const pushSeg=(str,cls)=>{
      if(!str)return
      highlight.append(cls?h('span',{class:cls},str):document.createTextNode(str))
    }
    for(let idx=0;idx<tokens.length;idx++){
      const tok=tokens[idx]
      if(tok.start>cursor)pushSeg(src.slice(cursor,tok.start),'')
      let cls='ft-'+tok.kind
      if(tok.kind==='ident'&&tokens[idx+1]?.raw==='(')cls='ft-fn'
      if(tok.kind==='string'&&tokens[idx-1]?.raw==='('&&tokens[idx-2]?.raw==='prop')cls='ft-prop'
      if(matchSet.has(tok.start))cls+=' ft-bracket-match'
      if(badSet.has(tok.start))cls+=' ft-bracket-bad'
      if(errStart>=0&&tok.start<errEnd&&tok.end>errStart)cls+=' ft-err'
      pushSeg(src.slice(tok.start,tok.end),cls)
      cursor=tok.end
    }
    if(cursor<src.length){
      const tail=src.slice(cursor)
      pushSeg(tail,errStart>=cursor?'ft-err':'')
    }
    if(src.endsWith('\n'))highlight.append(document.createTextNode(' '))
    highlight.scrollTop=text.scrollTop
    highlight.scrollLeft=text.scrollLeft
  }

  function renderSuggest(caretInfo){
    const w=caretInfo.wordAtCaret
    if(!w.text&&!w.inPropString){suggest.hidden=true;suggestItems=[];return}
    const q=w.text.toLowerCase()
    const items=[]
    if(w.inPropString){
      for(const o of ctx.db.columns){
        if(o===c)continue
        if(!q||o.name.toLowerCase().includes(q)){
          items.push({kind:'prop',label:o.name,meta:typeName(o.type),apply:()=>{
            text.setRangeText(o.name,w.start,w.end,'end')
            suggest.hidden=true;text.focus();draw()
          }})
        }
      }
    }else if(q.length>=1){
      for(const o of ctx.db.columns){
        if(o===c)continue
        if(o.name.toLowerCase().includes(q)){
          items.push({kind:'prop',label:'prop("'+o.name+'")',meta:typeName(o.type),apply:()=>{
            text.setRangeText('prop('+JSON.stringify(o.name)+')',w.start,w.end,'end')
            suggest.hidden=true;text.focus();draw()
          }})
        }
      }
      for(const fn of functionCatalog){
        if(fn.name.toLowerCase().startsWith(q)||fn.name.toLowerCase().includes(q)){
          items.push({kind:'fn',label:fn.name+'()',meta:fn.signature,apply:()=>{
            const emptyArgs=['id','pi','today','now'].includes(fn.name)
            text.setRangeText(fn.name+'()',w.start,w.end,'end')
            if(!emptyArgs)text.setSelectionRange(text.selectionEnd-1,text.selectionEnd-1)
            suggest.hidden=true;text.focus();draw()
          }})
        }
      }
    }
    suggestItems=items.slice(0,8)
    if(!suggestItems.length){suggest.hidden=true;return}
    activeSuggest=Math.min(activeSuggest,suggestItems.length-1)
    suggest.hidden=false
    suggest.replaceChildren(...suggestItems.map((it,idx)=>h('button',{
      type:'button',
      class:'formula-suggest-item'+(idx===activeSuggest?' active':''),
      onmousedown:e=>{stop(e);it.apply()}
    },span('fs-kind fs-'+it.kind,it.kind==='prop'?L('属性','P'):'ƒ'),span('fs-label',it.label),span('fs-meta truncate',it.meta))))
  }

  function renderSignature(caretInfo){
    const call=caretInfo.activeCall
    if(!call?.meta){sigBar.hidden=true;return}
    sigBar.hidden=false
    sigBar.replaceChildren(
      span('fsig-sig',call.meta.signature),
      span('fsig-desc',call.meta.description),
      span('fsig-ex',L('示例：','Example: ')+call.meta.example))
  }

  function draw(){
    const src=text.value
    const analysis=analyzeFormula(src,colTypes)
    const caretInfo=inspectFormulaCaret(src,text.selectionStart||0)
    renderHighlight(src,analysis,caretInfo)
    renderSignature(caretInfo)
    renderSuggest(caretInfo)

    const preview=rows[i]
    typeTag.textContent=typeLabels[analysis.inferredType]||''
    typeTag.dataset.kind=analysis.inferredType
    const errDiag=analysis.diagnostics.find(d=>d.severity==='error')
    if(errDiag){
      result.classList.add('danger')
      result.textContent=L('第 '+errDiag.line+' 行第 '+errDiag.column+' 列：','Line '+errDiag.line+', col '+errDiag.column+': ')+errDiag.message
      return false
    }
    try{
      compileFormula(src)
      result.classList.remove('danger')
    }catch(e){
      result.classList.add('danger')
      result.textContent=e.message
      return false
    }
    try{
      const v=preview?value(S.doc,preview,{...c,formula:src}):''
      const warn=analysis.diagnostics.find(d=>d.severity==='warning')
      result.textContent=(preview?L('预览 · ','Preview · ')+title(preview)+' → '+(stringify(v)||L('空','Empty')):L('语法检查通过','Valid expression'))+(warn?'  ·  ⚠ '+warn.message:'')
    }catch(e){
      result.classList.add('danger')
      result.textContent=title(preview)+' · '+e.message
    }
    return true
  }

  const save=()=>{if(!draw())return;closeModal();viewChange(ctx,()=>c.formula=text.value.trim())}
  text.oninput=draw
  text.onscroll=()=>{highlight.scrollTop=text.scrollTop;highlight.scrollLeft=text.scrollLeft}
  text.onclick=draw
  text.onkeyup=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))draw()}
  text.onkeydown=e=>{
    if(e.isComposing)return
    if(!suggest.hidden&&suggestItems.length){
      if(e.key==='ArrowDown'){stop(e);activeSuggest=(activeSuggest+1)%suggestItems.length;renderSuggest(inspectFormulaCaret(text.value,text.selectionStart||0));return}
      if(e.key==='ArrowUp'){stop(e);activeSuggest=(activeSuggest+suggestItems.length-1)%suggestItems.length;renderSuggest(inspectFormulaCaret(text.value,text.selectionStart||0));return}
      if(e.key==='Tab'||(e.key==='Enter'&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey)){stop(e);suggestItems[activeSuggest]?.apply();return}
      if(e.key==='Escape'){stop(e);suggest.hidden=true;return}
    }
    if(e.key==='Tab'){stop(e);insert('  ');return}
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){stop(e);save()}
  }

  const actions=rows.length<2?null:[ib('left',L('上一条记录','Previous record'),()=>{i=(i+rows.length-1)%rows.length;draw()},'tiny',14),
    ib('right',L('下一条记录','Next record'),()=>{i=(i+1)%rows.length;draw()},'tiny',14)]
  const catalog=div('cluster formula-catalog')
  const helpBox=div('formula-help-box',span('muted',L('悬浮或点击下方函数查看签名与示例','Hover a function to inspect its signature and example')))
  const catTabs=div('formula-cats')
  const lookup=input('',L('查找函数…','Find a function…'),()=>renderFns(lookup.value))

  function renderCats(){
    catTabs.replaceChildren(...categories.map(([id,name])=>btn(null,name,()=>{
      activeCategory=id;renderCats();renderFns(lookup.value)
    },'btn small formula-cat'+(activeCategory===id?' active':''))))
  }
  function renderFns(s=''){
    const q=s.toLowerCase().trim()
    const list=functionCatalog.filter(m=>(activeCategory==='all'||m.category===activeCategory)&&
      (!q||m.name.toLowerCase().includes(q)||m.description.toLowerCase().includes(q)))
    catalog.replaceChildren(...list.map(m=>{
      const b=btn(null,m.name,()=>insert(m.name+'()',!['id','pi','today','now'].includes(m.name)),'btn border small',m.signature)
      b.onmouseenter=()=>helpBox.replaceChildren(span('fh-sig',m.signature),span('fh-desc',m.description),span('fh-ex',m.example))
      return b
    }))
    if(!catalog.childElementCount)catalog.append(note(L('没有匹配的函数','No matching functions')))
    catalog.scrollTop=0
  }
  renderCats();draw();renderFns()
  modal([modalHead(L('编辑公式','Edit formula')),div('modal-body stack',S.team?.ai.formula(ctx,c,text,draw),
    div('formula-stage',editorWrap,suggest),sigBar,
    div('row formula-preview',typeTag,result,grow(),actions),
    label(L('属性','Properties')),
    div('cluster',ctx.db.columns.filter(o=>o!==c).map(o=>btn(typeIcon(o),o.name,()=>insert('prop('+JSON.stringify(o.name)+')'),'btn border small'))),
    div('row formula-find',label(L('函数','Functions')),catTabs,grow(),lookup),catalog,helpBox,
    note(L('支持语法高亮、自动补全（↑↓ / Tab）、括号匹配和多行编辑。按 ⌘ 或 Ctrl 加回车保存。','Supports syntax highlighting, autocomplete, bracket matching and multi-line editing. Press ⌘/Ctrl + Enter to save.'))),
    div('modal-foot',btn(null,L('取消','Cancel'),closeModal,'btn border'),btn(null,L('完成','Done'),save,'btn primary'))],{width:680,focus:text})
}
function relationSettings(ctx: any, c: any, r: any, again?: any){
  const targets=Object.values(S.doc.dbs).filter(d=>!d.trash&&!trashed(S.doc,S.doc.pages[d.page]))
  const dest=S.doc.dbs[c.target]
  const switchTarget=id=>{
    if(!id||id===c.target)return
    const run=()=>{
      viewChange(ctx,()=>{
        if(c.mirror&&column(dest,c.mirror))delete column(dest,c.mirror).mirror
        delete c.mirror
        for(const p of Object.values(S.doc.pages))if(p.db===ctx.db.id)delete p.props[c.id]
        c.target=id
      })
      again()
    }
    if(c.target&&ctx.db.order.some(id=>S.doc.pages[id]?.props[c.id]?.length))confirmAction(L('切换数据库？','Change database?'),L('将移除这一列中的原有关联。','Existing links in this column will be cleared.'),run)
    else run()
  }
  return [field(L('关联到','Related to'),select([['',L('选择数据库','Choose database'),{placeholder:true}],...targets.map(x=>[x.id,x.title||title(S.doc.pages[x.page]),{icon:'table'}])],c.target||'',switchTarget)),
    toggle(L('只允许一个页面','Limit to one page'),c.single,v=>viewChange(ctx,()=>c.single=v)),
    dest&&!c.mirror&&!dest.locked?item('both',L('创建双向关联','Add two-way relation'),()=>{
      viewChange(ctx,()=>{
        const other=col('relation',uniqueName(dest,ctx.db.title||title(ctx.p)),200,{target:ctx.db.id,mirror:c.id})
        dest.columns.push(other);c.mirror=other.id
        for(const p of Object.values(S.doc.pages).filter(x=>x.db===ctx.db.id&&!x.template))if(p.props[c.id])setCell(S.doc,p,c,p.props[c.id])
      });again()
    }):c.mirror?note(L('双向关联已开启','Two-way relation enabled')):null]
}
function rollupSettings(ctx: any, c: any, again?: any){
  const rels=ctx.db.columns.filter(x=>x.type==='relation'&&x.target)
  const dest=S.doc.dbs[column(ctx.db,c.rel)?.target]
  if(!rels.length)return note(L('请先添加并配置一个「关联」属性。','Create a relation first.'))
  const prop=column(dest,c.prop)
  return [field(L('关联','Relation'),select([['',L('选择关联','Choose a relation'),{placeholder:true}],...rels.map(x=>[x.id,x.name,{icon:'arrowUpRight'}])],c.rel||'',id=>{
    viewChange(ctx,()=>{c.rel=id;c.prop='';c.aggregation='count'});again()
  })),dest?field(L('目标属性','Target property'),select([['',L('选择属性','Property'),{placeholder:true}],...dest.columns.filter(x=>x!==c).map(x=>[x.id,x.name,{icon:types[x.type]?.[2]}])],c.prop||'',id=>{
    viewChange(ctx,()=>{c.prop=id;c.aggregation='count'});again()
  })):null,prop?field(L('计算方式','Calculate'),select(aggOptions(prop,true),c.aggregation||'count',id=>viewChange(ctx,()=>c.aggregation=id))):null]
}
export function propertySettings(ctx,c,target,selectName=false){
  if(!c||ctx.configLocked)return
  const r=pos(target),again=()=>propertySettings(ctx,c,r)
  const name=input(c.name,L('属性名称','Property name'),null,{onkeydown:e=>{if(e.key==='Enter'){stop(e);dismiss()}}})
  const body=[div('row pad',typeIcon(c,20),name,ib('check',L('完成','Done'),()=>dismiss(),'tiny blue')),line(),
    c.type!=='title'?item('refresh',L('类型','Type'),()=>chooseColumnType(ctx,r,c),typeName(c.type)):note(L('每条记录的页面标题','Page title for each record'))]
  if(tagTypes.includes(c.type)){
    body.push(line(),div('row',label(L('选项','Options')),grow(),ib('plus',L('添加选项','Add option'),()=>addOption(ctx,c,r,again),'tiny')))
    const list=div('menu-scroll')
    c.options.forEach(o=>{
      const current=item('grip',labelFor(c,o.name),()=>optionEdit(ctx,c,o,r,again),icon('more',17))
      current.draggable=true
      current.ondragstart=e=>{S.drag={type:'tag-order',o};e.dataTransfer.setData('text/plain',o.name)}
      current.ondragend=()=>{S.drag=null;current.classList.remove('drop-before')}
      current.ondragover=e=>{if(S.drag?.type==='tag-order'&&S.drag.o!==o){stop(e);current.classList.add('drop-before')}}
      current.ondragleave=()=>current.classList.remove('drop-before')
      current.ondrop=e=>{
        current.classList.remove('drop-before')
        if(S.drag?.type!=='tag-order')return
        stop(e)
        const source=S.drag.o;S.drag=null
        if(source===o)return
        viewChange(ctx,()=>{reorderList(c.options,source,o)})
        again()
      }
      list.append(current)
    })
    body.push(list,item('plus',L('添加选项','Add option'),()=>addOption(ctx,c,r,again)))
  }
  if(c.type==='number'){
    const format=select([['plain',L('数字','Number')],['comma',L('千位分隔','With commas')],['percent',L('百分比','Percent')],['CNY','¥ CNY'],['USD','$ USD'],['EUR','€ EUR'],['JPY','¥ JPY'],['GBP','£ GBP']],c.format||'plain',v=>viewChange(ctx,()=>c.format=v))
    const mode=select([['number',L('数字','Number')],['bar',L('进度条','Bar')],['ring',L('圆环','Ring')]],c.style||'number',v=>{viewChange(ctx,()=>c.style=v);again()})
    body.push(line(),field(L('数字格式','Number format'),format),field(L('显示为','Show as'),mode))
    if(c.style&&c.style!=='number'){
      const max=input(c.max||100,'100',null,{type:'number',min:0.01,onchange:e=>viewChange(ctx,()=>c.max=Math.max(0.01,Number(e.target.value)||100))})
      body.push(field(L('最大值','Divide by'),max),field(L('颜色','Color'),select(colors.map((key,i)=>[key,L(['灰色','棕色','橙色','黄色','绿色','蓝色','紫色','粉色','红色'][i],key),{color:key}]),c.color||'green',v=>viewChange(ctx,()=>c.color=v))))
    }
  }
  if(['date','created','updated'].includes(c.type))body.push(field(L('日期格式','Date format'),select([['long',L('完整日期','Full date')],['short','YYYY-MM-DD'],['relative',L('相对日期','Relative')]],c.dateFormat||'long',v=>viewChange(ctx,()=>c.dateFormat=v))))
  if(c.type==='relation')body.push(relationSettings(ctx,c,r,again))
  if(c.type==='rollup')body.push(rollupSettings(ctx,c,again))
  if(c.type==='formula')body.push(item('sigma',L('编辑公式','Edit formula'),()=>formulaDialog(ctx,c)),note(c.formula||L('尚未设置公式','No formula yet')))
  if(c.type==='id')body.push(field(L('前缀','Prefix'),input(c.prefix||'','ID',null,{onchange:e=>viewChange(ctx,()=>c.prefix=e.target.value)})))
  body.push(line(),btn(null,L('完成','Done'),()=>dismiss(),'btn primary wide-btn'))
  pop(r,body,{width:284,focus:selectName?name:null,select:selectName,close:reason=>{if(reason!=='escape')updateName(ctx,c,name.value)}})
}
export function columnMenu(ctx,c,target){
  const {db,v}=ctx
  const r=pos(target),locked=ctx.configLocked,primary=c.type==='title'
  const name=input(c.name,L('属性名称','Property name'),null,{readOnly:locked,onkeydown:e=>{if(e.key==='Enter'){stop(e);dismiss()}}})
  let glyph=c.glyph||''
  const desc=h('textarea',{class:'input column-description',value:c.description||'',placeholder:L('添加属性说明…','Add a description…'),rows:2,readOnly:locked,'aria-label':L('属性说明','Property description')})
  const choose=div('column-icons')
  desc.hidden=choose.hidden=true
  const info=ib('info',L('属性说明','Property description'),()=>{
    setExtras(desc.hidden?desc:null)
    if(!desc.hidden)desc.focus({preventScroll:true})
  },'column-info'+(c.description?' has-info':''),15)
  const mark=ib(typeIcon(c),L('更改属性图标','Change property icon'),()=>setExtras(choose.hidden?choose:null),'column-type')
  mark.disabled=locked
  function setExtras(el){
    desc.hidden=el!==desc
    choose.hidden=el!==choose
    info.setAttribute('aria-expanded',String(!desc.hidden))
    mark.setAttribute('aria-expanded',String(!choose.hidden))
    box.reposition()
  }
  function setGlyph(value){
    glyph=value
    mark.replaceChildren(typeIcon({...c,glyph}))
    setExtras(null)
    mark.focus({preventScroll:true})
  }
  if(!locked)for(const key of ['',...glyphs]){
    const symbol=key?icon(key,16):typeIcon(c.type)
    choose.append(ib(symbol,key?L('属性图标','Property icon')+' · '+key:L('默认图标','Default icon'),()=>setGlyph(key),'tiny'))
  }
  const head=div('column-edit',mark,div('column-input',name,info))
  const checked=on=>on?icon('check',15):null
  const order=ctx.detail?[]:filteredView(ctx).sorts
  const sorting=()=>[
    ...[false,true].map(desc=>item(desc?'desc':'asc',desc?L('降序','Descending'):L('升序','Ascending'),()=>{
      S.applySorts(ctx,[{col:c.id,desc},...order.filter(s=>s.col!==c.id)])
    },checked(order.some(s=>s.col===c.id&&!!s.desc===desc)))),
    order.some(s=>s.col===c.id)?item('x',L('移除排序','Remove sort'),()=>S.applySorts(ctx,order.filter(s=>s.col!==c.id))):null
  ]
  const group=()=>[
    item(typeIcon(c),L('按「','Group by “')+c.name+L('」分组','”'),()=>viewChange(ctx,()=>{v.group=c.id;v.collapsed=[]}),checked(v.group===c.id)),
    v.group?item('x',L('取消分组','Remove grouping'),()=>viewChange(ctx,()=>{v.group='';v.collapsed=[]})):null,
    line(),item('group',L('分组设置','Group settings'),()=>S.groups(ctx,r),icon('right',14))
  ]
  const viewOptions=ctx.detail||locked?[]:[
    line(),item('filter',L('筛选','Filter'),()=>S.filters(ctx,r,c)),
    submenu('sort',L('排序','Sort'),sorting),
    c.type!=='file'?submenu('group',L('群组','Group'),group):null,
    submenu('sigma',L('计算','Calculate'),()=>calcOptions(ctx,c)),
    item('pin',v.freeze===c.id?L('取消冻结','Unfreeze'):L('冻结至此列','Freeze up to here'),()=>viewChange(ctx,()=>v.freeze=v.freeze===c.id?'':c.id)),
    !primary?item('eye',L('隐藏','Hide'),()=>viewChange(ctx,()=>{if(!v.hidden.includes(c.id))v.hidden.push(c.id)})):null,
    v.hidden?.length?item('eye',L('恢复已隐藏的列 ('+v.hidden.length+')','Restore hidden ('+v.hidden.length+')'),()=>viewChange(ctx,()=>v.hidden=[])):null,
    item('wrap',L('内容换行显示','Wrap content'),()=>viewChange(ctx,()=>v.wrap[c.id]=!(v.wrap[c.id]??v.wrapAll)),checked(v.wrap[c.id]??v.wrapAll))
  ]
  const box=pop(r,[head,desc,choose,
    primary&&!locked&&!ctx.detail?toggle(L('显示页面图标','Show page icon'),v.showPageIcon!==false,on=>{
      dismiss()
      viewChange(ctx,()=>v.showPageIcon=on)
    },'smile'):null,
    !primary&&!locked?[item('settings',L('编辑属性','Edit property'),()=>propertySettings(ctx,c,r),icon('right',14)),
      item('refresh',L('更改类型','Change type'),()=>chooseColumnType(ctx,r,c),typeName(c.type))]:null,
    S.team?.ai.columnItems(ctx,c),
    !locked?[viewOptions,line(),!ctx.detail?[
      item('insertLeft',L('在左侧插入','Insert left'),()=>chooseColumnType(ctx,r,null,c.id,false)),
      item('insertRight',L('在右侧插入','Insert right'),()=>chooseColumnType(ctx,r,null,c.id,true))]:null,
      !primary?[item('duplicate',L('复制属性','Duplicate property'),()=>viewChange(ctx,()=>{
        const next={...clone(c),id:uid(),name:uniqueName(db,c.name)}
        delete next.mirror
        insertColumn(S.doc,db,next,c.id)
        for(const p of Object.values(S.doc.pages))if(p.db===db.id&&p.props[c.id]!=null)p.props[next.id]=clone(p.props[c.id])
      })),item('trash',L('删除属性','Delete property'),()=>confirmAction(L('删除属性？','Delete property?'),
        L('所有视图都会移除「','All views will lose “')+c.name+L('」及该列中的内容。','” and its values.'),()=>viewChange(ctx,()=>removeColumn(S.doc,db,c)),L('删除','Delete'),true),null,'danger')]:null
    ]:note(L('数据库已锁定','Database locked'))],{
      width:248,cls:'column-menu',gap:1,sheet:true,focus:!locked&&!matchMedia('(max-width:680px), (pointer:coarse)').matches?name:null,select:true,
      close:reason=>{if(!locked&&reason!=='escape')updateName(ctx,c,name.value,{description:desc.value.trim(),glyph})}
    })
}
export function rowProperties(p,db){
  const ctx={p,db,detail:true,locked:!!(p.locked||S.doc.pages[db.page]?.locked),configLocked:!!(db.locked||p.locked||S.doc.pages[db.page]?.locked)}
  S.team?.configureDB(ctx)
  const root=h('div',{class:'row-props','data-props':db.id,'data-record':p.id})
  if(db.subitems&&!p.template){
    const source=sourceBlock(S.doc,db)
    const parent=p.parent!==db.page?S.doc.pages[p.parent]:null
    const children=db.order.map(id=>S.doc.pages[id]).filter(x=>x&&x.parent===p.id&&!x.trash)
    const open=x=>btn(pageIcon(x,16),title(x),()=>S.openRow(x),'rel-chip')
    root.append(div('prop-pair',span('prop-key',icon('arrowUpRight',16),L('父项目','Parent item')),
      div('prop-value cluster',parent?open(parent):span('empty-value',L('顶层','Top level')),
        !ctx.configLocked&&source?ib('pen',L('更改父项目','Change parent item'),(e,t)=>S.parentPicker({...ctx,b:source,v:source.views[0]},p,t),'tiny',14):null)))
    if(children.length)root.append(div('prop-pair',span('prop-key',icon('list',16),L('子项目','Sub-items')),
      div('prop-value cluster',children.map(open))))
  }
  for(const c of db.columns.filter(c=>c.type!=='title'&&!c.hideOnPage)){
    const key=btn(typeIcon(c,17),c.name,(e,t)=>columnMenu(ctx,c,t),'prop-key')
    const value=h('div',{class:'prop-value '+(readOnly.includes(c.type)?'readonly':''),role:'button',tabindex:0,'aria-label':c.name,
      onclick:e=>{if(!e.target.closest('a,button,input'))editCell(ctx,p,c,value)},
      onkeydown:e=>{if(e.key==='Enter'&&e.target===value){stop(e);editCell(ctx,p,c,value)}}},
      cellContent(ctx,p,c,{placeholder:true}))
    if(c.type==='file')fileDrop(value,ctx,p,c)
    root.append(div('prop-pair',key,value))
  }
  if(!ctx.configLocked)root.append(btn('plus',L('添加属性','Add a property'),(e,t)=>chooseColumnType(ctx,t),'btn subtle add-prop'))
  return root
}
