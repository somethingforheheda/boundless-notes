import {compileFormula,pageReference} from './formula.js'
import {spanIndex} from './cells.js'

export const uid=()=>[...crypto.getRandomValues(new Uint32Array(3))].map(n=>n.toString(36)).join('')
export const clone=v=>v===undefined?undefined:structuredClone(v)
export const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export const colors=['gray','brown','orange','yellow','green','blue','purple','pink','red']
export const has=(obj,id)=>obj!=null&&Object.hasOwn(obj,id)
export const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
export const empty=v=>v==null||v===''||(Array.isArray(v)&&!v.length)
export const escapeText=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
export const safeURL=(value,protocol='https:')=>{
  const s=String(value||'').trim()
  if(!s)return ''
  try{
    let u=new URL(/^[a-z][\w+.-]*:/i.test(s)?s:protocol+'//'+s)
    return ['http:','https:'].includes(u.protocol)?u.href:''
  }catch{return ''}
}
export const dayKey=(date=new Date())=>{
  let d=typeof date==='object'?date:new Date(date)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const plusDays=(n,day=new Date())=>{let d=new Date(day);d.setDate(d.getDate()+n);return dayKey(d)}
export const dayRange=v=>typeof v==='object'&&v? [v.start||'',v.end||'']:[v||'','']
export const tagTypes=['select','status','multi']
export const readOnly=['formula','rollup','created','updated','id']
export const types={
  title:['名称','Title','type'],text:['文本','Text','text'],number:['数字','Number','hash'],
  select:['单选','Select','select'],multi:['多选','Multi-select','multi'],status:['状态','Status','status'],
  date:['日期','Date','calendar'],check:['复选框','Checkbox','checkSquare'],url:['网址','URL','link'],
  email:['电子邮件','Email','mail'],phone:['电话','Phone','phone'],file:['文件和媒体','Files & media','clip'],
  formula:['公式','Formula','sigma'],relation:['关联','Relation','arrowUpRight'],rollup:['汇总','Rollup','search'],
  created:['创建时间','Created time','clock'],updated:['最后编辑时间','Last edited time','history'],id:['编号','ID','id']
}
export const layouts={table:['表格','Table'],board:['看板','Board'],list:['列表','List'],gallery:['画廊','Gallery'],
  calendar:['日历','Calendar'],timeline:['时间线','Timeline'],chart:['图表','Chart'],form:['表单','Form']}
export function block(type='text',text='',options={}){
  return {id:uid(),type,html:escapeText(text),...options}
}
// Notion can export the same caption as both image alt text and the next
// paragraph. Keep that paragraph editable. Do not hide handwritten captions.
export function importedCaption(b,next){
  if(!b?.media||!b.caption||b.alt!==b.caption)return ''
  if(next?.type==='text'&&next.html===escapeText(b.caption)&&
      next.columns===b.columns&&next.side===b.side)return 'paragraph'
  const original=b.media.name?.replace(/ \d+(?=\.[a-z0-9]+$)/i,'')
  return original===b.caption&&original!==b.media.name?'filename':''
}
export function newPage(title='',parent=null,extra={}){
  const id=uid(),now=Date.now()
  return {id,parent,title,created:now,updated:now,icon:'',blocks:[block()],props:{},...extra}
}
// Render the original default name without rewriting existing workspaces or backup contents.
export function workspaceName(doc){
  return !doc.name||doc.name==='墨页'?'无界笔记':doc.name
}
export function workspace(){
  return {schema:1,name:'无界笔记',home:null,pages:{},dbs:{},favorites:[]}
}
export function col(type='text',name=types[type][0],width,extra={}){
  return {id:type==='title'?'title':uid(),type,name,width:width||({title:280,text:210,url:245,check:110,number:135,date:185,created:200,updated:200,relation:200}[type]||150),
    options:type==='status'?[{name:'未开始',color:'gray'},{name:'进行中',color:'blue'},{name:'已完成',color:'green'}]:[],...extra}
}
export function newView(layout='table',name=layouts[layout][0],options={}){
  return {id:uid(),name,layout,filters:[],sorts:[],hidden:[],widths:{},wrap:{},calc:{},...options}
}
export function createDB(doc,page,title='新数据库',columns=[col('title'),col('multi','标签')],views=[newView()]){
  const db={id:uid(),page:page.id,title,columns,order:[],seq:0,templates:[]}
  doc.dbs[db.id]=db
  return block('database','',{db:db.id,views})
}
export function row(doc,db,title='',props={},extra={}){
  const p=newPage(title,db.page,{db:db.id,props, ...extra})
  for(const c of db.columns)if(c.type==='status'&&props[c.id]==null&&c.options.length)props[c.id]=c.options[0].name
  if(p.template)db.templates.push(p.id)
  else {p.num=++db.seq;db.order.push(p.id)}
  doc.pages[p.id]=p
  return p
}
export function setRecordParent(doc,p,parent=null){
  const db=doc.dbs[p?.db]
  if(!db||db.locked||p.locked||p.template||doc.pages[db.page]?.locked)return false
  if(parent&&(parent.db!==db.id||parent.template||parent.locked||trashed(doc,parent)||ancestors(doc,parent.id).some(item=>item.id===p.id)))return false
  p.parent=parent?.id||db.page
  if(parent)db.subitems=true
  p.updated=Date.now()
  return true
}
export function recordTree(rows,collapsed=()=>false){
  const groups=new Map(),ids=new Set(rows.map(p=>p.id)),roots=[]
  for(const p of rows){
    if(!ids.has(p.parent)){roots.push(p);continue}
    if(!groups.has(p.parent))groups.set(p.parent,[])
    groups.get(p.parent).push(p)
  }
  const result=[],pending=roots.reverse().map(p=>[p,0])
  while(pending.length){
    const [p,depth]=pending.pop()
    const children=groups.get(p.id)||[],closed=!!(children.length&&collapsed(p))
    result.push({p,depth,count:children.length,closed})
    if(!closed)for(let i=children.length-1;i>=0;i--)pending.push([children[i],depth+1])
  }
  return result
}
export const column=(db,id)=>db?.columns.find(c=>c.id===id)
export const children=(doc,id)=>Object.values(doc.pages).filter(p=>p.parent===id&&!p.db&&!p.trash)
export function ancestors(doc,id){
  let items=[],seen=new Set()
  while(id&&has(doc.pages,id)&&!seen.has(id)){
    items.unshift(doc.pages[id]);seen.add(id);id=doc.pages[id].parent
  }
  return items
}
export const trashed=(doc,p)=>!p||!!p.trash||(p.parent&&ancestors(doc,p.parent).some(x=>x.trash))||false
export const pages=(doc,withRows=true)=>Object.values(doc.pages).filter(p=>!p.template&&(withRows||!p.db)&&!trashed(doc,p))
export const visibleCols=(db,v)=>{const cols=db.columns.filter(c=>c.type==='title'||!v.hidden.includes(c.id))
  if(!v.columnOrder)return cols
  return [...v.columnOrder.map(id=>cols.find(c=>c.id===id)).filter(Boolean),...cols.filter(c=>!v.columnOrder.includes(c.id))]
}
export const sourceBlock=(doc,db)=>doc.pages[db?.page]?.blocks.find(b=>b.type==='database'&&b.db===db.id&&!b.linked)
export function allViews(doc,db) {
  return Object.values(doc.pages).flatMap(p=>p.blocks.filter(b=>b.db===db.id&&b.views).flatMap(b=>b.views))
}
// The displayed order of a linked view can differ from the database schema.
// Resolve the adjacent column by ID in each order before inserting.
export function insertColumn(doc,db,c,near=null,after=true){
  const index=db.columns.findIndex(col=>col.id===near)
  for(const view of allViews(doc,db)){
    if(!view.columnOrder)continue
    const order=[...view.columnOrder,...db.columns.map(k=>k.id).filter(id=>!view.columnOrder.includes(id))]
    const at=order.indexOf(near)
    order.splice(at<0?order.length:at+Number(after),0,c.id)
    view.columnOrder=order
  }
  db.columns.splice(index<0?db.columns.length:index+Number(after),0,c)
}
export function moveTo(arr,from,to,after=false){
  const i=arr.indexOf(from)
  if(i<0||from===to)return
  arr.splice(i,1)
  const j=arr.indexOf(to)
  arr.splice(j<0?arr.length:j+Number(after),0,from)
}
export function movePage(doc,p,to,before=null){
  if(p.db||ancestors(doc,to).some(a=>a.id===p.id)||to&&!doc.pages[to])return false
  const old=doc.pages[p.parent]
  if(old)old.blocks=old.blocks.filter(b=>!(b.type==='page'&&b.page===p.id))
  p.parent=to||null
  if(to){
    const a=doc.pages[to].blocks,i=a.findIndex(b=>b.type==='page'&&b.page===before)
    a.splice(i<0?a.length:i,0,block('page','',{page:p.id}))
  }
  if(before){
    const ids=Object.keys(doc.pages)
    moveTo(ids,p.id,before)
    doc.pages=Object.fromEntries(ids.map(k=>[k,doc.pages[k]]))
  }
  return true
}
export function trashPage(doc,p){
  if(!p)return
  p.trash=Date.now()
}
export function restorePage(doc,p){
  for(const a of ancestors(doc,p.id)){
    delete a.trash
    const parent=doc.pages[a.parent]
    if(parent&&!a.db&&!parent.blocks.some(b=>b.type==='page'&&b.page===a.id)){
      parent.blocks.splice(a.removedAt??parent.blocks.length,0,block('page','',{page:a.id}))
    }
    delete a.removedAt
  }
}
export function trashDatabase(doc,p,b){
  const db=doc.dbs[b.db]
  if(!db||b.linked||db.page!==p.id)return
  db.trash=Date.now()
  db.removed={block:clone(b),index:p.blocks.indexOf(b),rows:[]}
  for(const id of [...db.order,...db.templates]){
    const record=doc.pages[id]
    if(record&&!record.trash){record.trash=db.trash;db.removed.rows.push(id)}
  }
}
export function restoreDatabase(doc,db){
  const p=doc.pages[db.page]
  if(!p||!db.removed)return
  restorePage(doc,p)
  const {block:source,index,rows}=db.removed
  if(!p.blocks.some(b=>b.id===source.id))p.blocks.splice(Math.max(0,index),0,source)
  for(const id of rows)if(doc.pages[id]?.trash===db.trash)delete doc.pages[id].trash
  delete db.trash;delete db.removed
}
export function purgePage(doc,p,seen=new Set()){
  if(!p||seen.has(p.id))return
  seen.add(p.id)
  for(const child of Object.values(doc.pages))if(child.parent===p.id)purgePage(doc,child,seen)
  const db=doc.dbs[p.db]
  if(db)for(const k of ['templates','order'])db[k]=db[k].filter(id=>id!==p.id)
  for(const db of Object.values(doc.dbs))if(db.page===p.id)delete doc.dbs[db.id]
  for(const other of Object.values(doc.pages)){
    other.blocks=other.blocks.filter(b=>!(b.type==='page'&&b.page===p.id))
    for(const c of doc.dbs[other.db]?.columns||[]){
      if(c.type==='relation'&&other.props[c.id])other.props[c.id]=other.props[c.id].filter(id=>id!==p.id)
    }
  }
  doc.favorites=doc.favorites.filter(id=>id!==p.id)
  if(doc.home===p.id)doc.home=null
  delete doc.pages[p.id]
}
export function copyPage(doc,source,extra={},withChildren=true){
  const mapping=new Map(),dbmap=new Map(),made=[]
  function copy(original,override){
    const p={...clone(original),id:uid(),updated:Date.now(),created:Date.now(),...override}
    delete p.trash
    made.push(p);mapping.set(original.id,p.id);doc.pages[p.id]=p
    if(p.db){
      const db=doc.dbs[p.db]
      if(p.template)db.templates.push(p.id)
      else{p.num=++db.seq;db.order.push(p.id)}
      if(withChildren&&db.subitems&&!p.template&&p.db===original.db){
        const nested=db.order.map(id=>doc.pages[id]).filter(x=>x&&x.parent===original.id&&!x.trash&&!mapping.has(x.id))
        for(const child of nested)copy(child,{parent:p.id})
      }
    }
    for(const b of p.blocks){
      b.id=uid()
      if(b.type==='page'&&doc.pages[b.page]&&withChildren&&!mapping.has(b.page)){
        const child=doc.pages[b.page]
        if(child.parent===original.id&&!child.trash)b.page=copy(child,{parent:p.id}).id
      }
      if(b.type==='database'){
        b.views.forEach(v=>v.id=uid())
        const src=doc.dbs[b.db]
        if(src&&!b.linked&&src.page===original.id&&!dbmap.has(src.id)){
          const db={...clone(src),id:uid(),page:p.id,order:[],templates:[],seq:0}
          dbmap.set(src.id,db.id);doc.dbs[db.id]=db;b.db=db.id
          for(const id of [...src.order,...src.templates]){
            const r=doc.pages[id]
            if(r&&!r.trash&&!mapping.has(id))copy(r,{db:db.id,parent:p.id})
          }
        }
      }
    }
    return p
  }
  const result=copy(source,extra)
  for(const [old,id] of mapping){
    const p=doc.pages[old],parent=doc.pages[p.parent]
    if(p.db&&parent?.db===p.db&&mapping.has(p.parent))doc.pages[id].parent=mapping.get(p.parent)
  }
  for(const p of made){
    for(const b of p.blocks){
      if(mapping.has(b.page))b.page=mapping.get(b.page)
      if(dbmap.has(b.db))b.db=dbmap.get(b.db)
    }
    for(const c of doc.dbs[p.db]?.columns||[])if(c.type==='relation'&&p.props[c.id])p.props[c.id]=p.props[c.id].map(id=>mapping.get(id)||id)
  }
  for(const id of dbmap.values())for(const c of doc.dbs[id].columns)if(dbmap.has(c.target))c.target=dbmap.get(c.target)
  return result
}
export function stringify(v){
  if(v==null)return ''
  if(Array.isArray(v))return v.map(stringify).join(', ')
  if(typeof v==='object')return v.start?[v.start,v.end].filter(Boolean).join(' → '):v.name||''
  return String(v)
}
export function calculate(values,mode='count'){
  const valid=values.filter(x=>!empty(x)),n=values.length,nums=valid.map(Number).filter(Number.isFinite)
  const ratio=num=>n?Math.round(num*1000/n)/10+'%':'—'
  const sum=()=>nums.reduce((s,v)=>s+v,0)
  const min=()=>nums.length?Math.min(...nums):'',max=()=>nums.length?Math.max(...nums):''
  switch(mode){
    case 'all':return valid.flat()
    case 'uniqueValues':return [...new Set(valid.flat())]
    case 'count':return n
    case 'empty':return n-valid.length
    case 'filled':return valid.length
    case 'unique':return new Set(valid.flat().map(stringify)).size
    case 'percent':return ratio(valid.length)
    case 'percentEmpty':return ratio(n-valid.length)
    case 'checked':return values.filter(Boolean).length
    case 'unchecked':return n-values.filter(Boolean).length
    case 'percentChecked':return ratio(values.filter(Boolean).length)
    case 'sum':return Math.round(sum()*1e9)/1e9
    case 'avg':return nums.length?Math.round(sum()/nums.length*10000)/10000:''
    case 'median':{
      if(!nums.length)return ''
      nums.sort((a,b)=>a-b)
      return (nums[Math.floor((nums.length-1)/2)]+nums[Math.floor(nums.length/2)])/2
    }
    case 'min':return min()
    case 'max':return max()
    case 'range':return nums.length?max()-min():''
    case 'earliest':return valid.map(x=>dayRange(x)[0]).sort()[0]||''
    case 'latest':return valid.map(x=>dayRange(x)[1]||dayRange(x)[0]).sort().at(-1)||''
    default:return ''
  }
}
export function value(doc,p,c,stack=new Set()){
  if(!c||!p)return ''
  const v=p.props[c.id]
  if(c.type==='title')return p.title
  if(c.type==='id')return (c.prefix?c.prefix+'-':'')+p.num
  if(c.type==='created'||c.type==='updated')return new Date(p[c.type]).toISOString()
  if(c.type==='check')return !!v
  if(c.type==='formula'||c.type==='rollup'){
    const key=p.id+':'+c.id
    if(stack.has(key)||stack.size>=16)throw Error('检测到循环引用')
    stack.budget??={left:30000}
    if(--stack.budget.left<0)throw Error('公式计算量过大')
    stack.add(key)
    try{
      const db=doc.dbs[p.db]
      if(c.type==='formula')return compileFormula(c.formula)((name,recordId)=>{
        const record=recordId?doc.pages[recordId]:p
        const dep=doc.dbs[record?.db]?.columns.find(x=>x.name===name)
        if(!dep)throw Error('找不到属性 '+name)
        const val=value(doc,record,dep,stack)
        if(dep.type==='relation')return (val||[]).map(id=>doc.pages[id]).filter(r=>r&&!trashed(doc,r)).map(r=>pageReference(r.id,r.title))
        if(dep.type==='number'&&empty(val))return 0
        return val
      },p.id,stack.budget)
      const rel=column(db,c.rel),dest=doc.dbs[rel?.target],prop=column(dest,c.prop)
      if(!rel||!prop)return ''
      return calculate((p.props[rel.id]||[]).map(id=>doc.pages[id]).filter(x=>!trashed(doc,x))
        .map(x=>value(doc,x,prop,stack)),c.aggregation||'count')
    }finally{stack.delete(key)}
  }
  return v??(['multi','file','relation','person'].includes(c.type)?[]:'')
}
export function cell(doc,p,c){
  try{return value(doc,p,c)}catch(e){return '⚠ '+e.message}
}
export function display(doc,p,c){
  let v=cell(doc,p,c)
  return c?.type==='person'?(v||[]).map(id=>globalThis.boundlessName?.(id)||id).join(', '):c?.type==='relation'?v.map(id=>doc.pages[id]?.title||'').join(', '):stringify(v)
}
export function setCell(doc,p,c,v){
  if(!p||!c||readOnly.includes(c.type))return
  if(c.type==='title')p.title=stringify(v)
  else{
    if(c.type==='relation'&&c.mirror){
      const prev=p.props[c.id]||[]
      for(const id of new Set([...prev,...(v||[])])){
        const target=doc.pages[id]
        if(!target)continue
        const next=new Set(target.props[c.mirror]||[])
        if(v?.includes(id))next.add(p.id);else next.delete(p.id)
        target.props[c.mirror]=[...next]
        target.updated=Date.now()
      }
    }
    if(empty(v)) delete p.props[c.id]
    else p.props[c.id]=v
  }
  p.updated=Date.now()
}
export function parseCell(doc,c,raw,{add=true}={}){
  const s=stringify(raw).trim()
  if(empty(s))return ['multi','relation','file','person'].includes(c.type)?[]:c.type==='check'?false:''
  if(c.type==='number'){
    const n=Number(s.replace(/[,，¥￥$%]/g,''))
    return Number.isFinite(n)?(s.endsWith('%')?n/100:n):''
  }
  if(c.type==='check')return /^(1|true|y|yes|x|✓|是|完成|已完成|已勾选|checked|✔|☑)$/i.test(s)
  if(c.type==='date'){
    const [start,end]=s.split(/\s*(?:→|～|至|\s-\s)\s*/).map(x=>x.replaceAll('/','-'))
    const fix=x=>{
      if(!x||Number.isNaN(Date.parse(x)))return ''
      if(/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(x))return x
      return dayKey(new Date(x))
    }
    return fix(end)&&fix(start)?{start:fix(start),end:fix(end)}:fix(start)
  }
  if(c.type==='relation'){
    const db=doc.dbs[c.target]
    if(!db)return []
    return s.split(/[,，]/).map(t=>db.order.find(id=>id===t.trim()||doc.pages[id]?.title===t.trim())).filter(Boolean)
  }
  if(c.type==='file'||c.type==='person')return []
  if(tagTypes.includes(c.type)){
    const list=c.type==='multi'?[...new Set(s.split(/[,，]/).map(x=>x.trim()).filter(Boolean))]:[s]
    for(const name of list)if(add&&!c.options.some(o=>o.name===name))c.options.push({name,color:colors[(c.options.length+4)%colors.length]})
    return c.type==='multi'?list:s
  }
  return stringify(raw)
}
export function renameOption(doc,db,c,old,next){
  const item=c.options.find(o=>o.name===old)
  if(!item||old===next||c.options.some(o=>o.name===next))return false
  if(next)item.name=next
  else c.options=c.options.filter(o=>o!==item)
  for(const p of Object.values(doc.pages).filter(p=>p.db===db.id)){
    const v=p.props[c.id]
    if(c.type==='multi'&&Array.isArray(v))p.props[c.id]=v.map(x=>x===old?next:x).filter(Boolean)
    else if(v===old)p.props[c.id]=next
  }
  for(const v of allViews(doc,db)){
    for(const f of [...filterLeaves(v.filters),...(v.colors||[])])if(f.col===c.id&&f.value===old)f.value=next
  }
  return true
}
export function removeColumn(doc,db,c){
  if(c.type==='title')return
  db.columns=db.columns.filter(x=>x.id!==c.id)
  for(const p of Object.values(doc.pages))if(p.db===db.id)delete p.props[c.id]
  if(c.mirror){
    const target=doc.dbs[c.target],other=column(target,c.mirror)
    if(other)delete other.mirror
  }
  for(const v of allViews(doc,db)){
    v.filters=pruneFilters(v.filters,c.id)
    v.sorts=v.sorts.filter(x=>x.col!==c.id)
    v.colors=v.colors?.filter(x=>x.col!==c.id)||[]
    v.hidden=v.hidden.filter(id=>id!==c.id)
    if(v.columnOrder)v.columnOrder=v.columnOrder.filter(id=>id!==c.id)
    for(const k of ['widths','wrap','calc'])delete v[k][c.id]
    for(const k of ['freeze','group','date','chartValue'])if(v[k]===c.id)delete v[k]
  }
}
const collator=new Intl.Collator('zh-Hans-CN',{numeric:true,sensitivity:'base'})
export const filterLeaves=rules=>rules.flatMap(x=>x.filters?filterLeaves(x.filters):[x])
export function pruneFilters(rules,id){
  const result=[]
  for(const f of rules){
    if(f.filters){
      const filters=pruneFilters(f.filters,id)
      if(filters.length)result.push({...f,filters})
    }else if(f.col!==id)result.push(f)
  }
  return result
}
export const unaryFilters=['empty','notEmpty','checked','unchecked','next7','last7','thisWeek','thisMonth','lastMonth']
export function activeFilters(rules){
  const result=[]
  for(const f of rules){
    if(f.filters){
      const filters=activeFilters(f.filters)
      if(filters.length)result.push({...f,filters})
    }else if(unaryFilters.includes(f.op)||!empty(f.value))result.push(f)
  }
  return result
}
function filterRow(doc,db,p,group){
  return !group.filters.length||group.filters[group.logic==='or'?'some':'every'](rule=>
    rule.filters?filterRow(doc,db,p,rule):matches(doc,p,column(db,rule.col),rule))
}
const relativeDay=key=>key==='today'?dayKey():key==='tomorrow'?plusDays(1):key==='yesterday'?plusDays(-1):key
export function matches(doc,p,c,f){
  if(!c)return true
  const raw=cell(doc,p,c)
  const arr=Array.isArray(raw)
  let a=typeof raw==='object'&&raw?.start?raw.start:stringify(raw).toLowerCase()
  let b=stringify(f.value).toLowerCase()
  const date=['date','created','updated'].includes(c.type)
  if(date){
    if(a)a=c.type==='date'?a.slice(0,10):dayKey(new Date(a))
    b=relativeDay(b)
  }
  if(f.op==='empty')return empty(raw)
  if(f.op==='notEmpty')return !empty(raw)
  if(f.op==='checked')return !!raw
  if(f.op==='unchecked')return !raw
  if(f.op==='next7')return a>=dayKey()&&a<=plusDays(7)
  if(f.op==='last7')return a<=dayKey()&&a>=plusDays(-7)
  if(f.op==='thisMonth')return a.slice(0,7)===dayKey().slice(0,7)
  if(f.op==='lastMonth'){
    const d=new Date()
    return a.slice(0,7)===dayKey(new Date(d.getFullYear(),d.getMonth()-1,1)).slice(0,7)
  }
  if(f.op==='thisWeek'){
    const day=new Date().getDay()||7
    return a>=plusDays(1-day)&&a<=plusDays(7-day)
  }
  if(empty(b))return true
  if(!empty(raw)&&(c.type==='number'||typeof raw==='number')){
    a=Number(raw);b=Number(b)
  }
  const eq=arr?raw.some(x=>stringify(x).toLowerCase()===b):a===b
  switch(f.op){
    case 'eq':return eq
    case 'neq':return !eq
    case 'contains':return arr&&c.type!=='file'?eq:String(a).includes(b)
    case 'excludes':return arr&&c.type!=='file'?!eq:!String(a).includes(b)
    case 'starts':return String(a).startsWith(b)
    case 'ends':return String(a).endsWith(b)
    case 'gt':return !empty(raw)&&a>b
    case 'gte':return !empty(raw)&&a>=b
    case 'lt':return !empty(raw)&&a<b
    case 'lte':return !empty(raw)&&a<=b
    default:return true
  }
}
export function query(doc,db,v,search=''){
  const q=search.trim().toLowerCase()
  const conditions={logic:v.logic,filters:activeFilters(v.filters)}
  const out=db.order.map(id=>doc.pages[id]).filter(p=>p&&!p.trash&&!p.template&&
      (p.parent===db.page||!trashed(doc,p))&&
      (v.subitems==='parents'?p.parent===db.page:v.subitems==='children'?p.parent!==db.page:true))
    .filter(p=>filterRow(doc,db,p,conditions))
    .filter(p=>!q||db.columns.some(c=>display(doc,p,c).toLowerCase().includes(q)))
  if(v.sorts.length)out.sort((a,b)=>{
    for(const s of v.sorts){
      const c=column(db,s.col)
      if(!c)continue
      let x=cell(doc,a,c),y=cell(doc,b,c)
      if(empty(x)||empty(y)){
        if(empty(x)!==empty(y))return empty(x)?1:-1
        continue
      }
      if(['select','status'].includes(c.type)){
        x=c.options.findIndex(o=>o.name===x);y=c.options.findIndex(o=>o.name===y)
      }
      if(c.type==='relation'){x=display(doc,a,c);y=display(doc,b,c)}
      const result=(typeof x==='number'||typeof x==='boolean')?x-y:collator.compare(stringify(x),stringify(y))
      if(result)return s.desc?-result:result
    }
    return 0
  })
  return out
}
export function groupBy(doc,rows,c,showEmpty=false){
  if(!c)return [['',rows]]
  const groups=new Map()
  if(['select','multi','status'].includes(c.type))c.options.forEach(o=>groups.set(o.name,[]))
  if(c.type==='check'){groups.set('false',[]);groups.set('true',[])}
  for(const p of rows){
    const v=cell(doc,p,c)
    const keys=empty(v)?['']:Array.isArray(v)?v:[v]
    for(let k of keys){
      k=stringify(k)
      if(['date','created','updated'].includes(c.type))k=k.slice(0,10)
      if(!groups.has(k))groups.set(k,[])
      groups.get(k).push(p)
    }
  }
  if(!groups.size)groups.set('',[])
  return [...groups].filter(([,items])=>showEmpty||items.length)
}
export function seedForView(doc,db,v,group,day){
  const props={}
  function initial(group){
    const list=group.logic==='or'?group.filters.slice(0,1):group.filters
    return list.flatMap(f=>f.filters?initial(f):[f])
  }
  for(const f of initial({logic:v.logic,filters:activeFilters(v.filters)})){
    const c=column(db,f.col)
    if(!c||readOnly.includes(c.type)||c.type==='title')continue
    if(f.op==='checked')props[c.id]=true
    if(f.op==='eq'||f.op==='contains'&&['multi','relation'].includes(c.type)){
      const parsed=parseCell(doc,c,c.type==='date'?relativeDay(f.value):f.value,{add:false})
      props[c.id]=Array.isArray(parsed)?[...new Set([...(props[c.id]||[]),...parsed])]:parsed
    }
  }
  if(v.group&&group!==undefined){
    const c=column(db,v.group)
    if(c&&!readOnly.includes(c.type)&&c.type!=='title')props[c.id]=parseCell(doc,c,group)
  }
  if(v.date&&day)props[v.date]=day
  return props
}
export function parseDelimited(text,delimiter=','){
  text=text.replace(/^\uFEFF/,'')
  const rows=[];let line=[],cell='',quotes=false
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(ch==='"'&&quotes&&text[i+1]==='"'){cell+='"';i++}
    else if(ch==='"'&&(quotes||!cell))quotes=!quotes
    else if(ch===delimiter&&!quotes){line.push(cell);cell=''}
    else if((ch==='\r'||ch==='\n')&&!quotes){
      line.push(cell);rows.push(line);line=[];cell=''
      if(ch==='\r'&&text[i+1]==='\n')i++
    }else cell+=ch
  }
  if(quotes)throw Error('引号未闭合')
  if(line.length||cell||text.endsWith('""'))rows.push([...line,cell])
  return rows
}
export function delimited(rows,sep=',',safe=false){
  return rows.map(r=>r.map(cell=>{
    let s=stringify(cell)
    if(safe&&/^[\s]*[=+@\-\t\r]/.test(s)&&!/^[-+]\d+(\.\d+)?$/.test(s))s="'"+s
    return s.includes(sep)||/[\n\r"]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s
  }).join(sep)).join('\r\n')
}
export function inferType(values){
  const v=values.filter(x=>x?.trim())
  if(!v.length)return 'text'
  if(v.every(x=>/^https?:\/\/[^\s]+$/i.test(x)))return 'url'
  if(v.every(x=>/^(true|false|是|否|yes|no|✓|☑|☐)$/i.test(x)))return 'check'
  if(v.every(x=>/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(x)))return 'date'
  if(v.every(x=>/^-?(0|[1-9]\d*)(\.\d+)?$/.test(x)&&x.length<16))return 'number'
  return 'text'
}
export function validateDoc(doc){
  const bad=()=>{throw Error('工作区文件格式不正确')}
  const okId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(id)&&!['__proto__','prototype','constructor'].includes(id)
  const validRules=(list,depth=0)=>depth<=3&&Array.isArray(list)&&list.every(f=>f&&
    (f.filters?validRules(f.filters,depth+1):okId(f.col)&&typeof f.op==='string'))
  if(!doc||doc.schema!==1||!doc.pages||!doc.dbs||!Array.isArray(doc.favorites))bad()
  for(const [id,p] of Object.entries(doc.pages)){
    if(!okId(id)||p.id!==id||typeof p.title!=='string'||!Array.isArray(p.blocks)||!p.props)bad()
    for(const b of p.blocks){
      if(!okId(b.id)||typeof b.type!=='string')bad()
      if(b.type==='database'){
        if(!Array.isArray(b.views)||!b.views.length)bad()
        for(const v of b.views)if(!okId(v.id)||!has(layouts,v.layout)||!Array.isArray(v.hidden)||!validRules(v.filters)||!Array.isArray(v.sorts))bad()
      }
      if(b.type==='table'){
        if(!Array.isArray(b.cells)||!b.cells.length||!Array.isArray(b.widths)||!b.widths.length||
          !b.cells.every(row=>Array.isArray(row)&&row.length===b.widths.length&&row.every(v=>typeof v==='string')))bad()
        if(b.merges){if(!Array.isArray(b.merges))bad();spanIndex(b)}
      }
    }
    if(p.parent&&ancestors(doc,p.parent).some(a=>a.id===p.id))bad()
  }
  for(const [id,db] of Object.entries(doc.dbs)){
    if(!okId(id)||db.id!==id||!Array.isArray(db.order)||!Array.isArray(db.templates)||!Array.isArray(db.columns)||!db.columns.some(c=>c.type==='title'))bad()
    for(const c of db.columns)if(!okId(c.id)||!has(types,c.type)||!Array.isArray(c.options)||typeof c.name!=='string')bad()
  }
  return doc
}
