import type {NotebookDoc,Page,Database} from './types.js'
import {compileFormula,executeBytecode,pageReference,getFormulaGraph,getCachedComputed,setCachedComputed,invalidateFormulaRecord,invalidateFormulaDatabase,invalidateCrossDatabaseDependents} from './formula.js'
import {spanIndex} from './cells.js'
import {queryDatabase,groupRows,groupRowsNested,aggregateValues,evaluateFilterMatch,getTableIndex,invalidateDatabaseIndex,invalidateRecordIndex} from './db-query.js'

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
export const dayKey=(date: any = new Date()): string => {
  let d=typeof date==='object'?date:new Date(date)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const plusDays=(n: number, day: any = new Date()): string => {let d=new Date(day);d.setDate(d.getDate()+n);return dayKey(d)}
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
export function block(type: any = 'text', text: any = '', options: any = {}): any {
  return {id:uid(),type,html:escapeText(text),...options}
}
// Notion can export the same caption as both image alt text and the next
// paragraph. Keep that paragraph editable. Do not hide handwritten captions.
export function importedCaption(b: any, next?: any): any {
  if(!b?.media||!b.caption||b.alt!==b.caption)return ''
  if(next?.type==='text'&&next.html===escapeText(b.caption)&&
      next.columns===b.columns&&next.side===b.side)return 'paragraph'
  const original=b.media.name?.replace(/ \d+(?=\.[a-z0-9]+$)/i,'')
  return original===b.caption&&original!==b.media.name?'filename':''
}
export function newPage(title: any = '', parent: any = null, extra: any = {}): any {
  const id=uid(),now=Date.now()
  return {id,parent,title,created:now,updated:now,icon:'',blocks:[block()],props:{},...extra}
}
// Render the original default name without rewriting existing workspaces or backup contents.
export function workspaceName(doc){
  return !doc.name||doc.name==='墨页'?'无界笔记':doc.name
}
export function workspace(name?: any): any {
  return {schema:1,name:'无界笔记',home:null,pages:{},dbs:{},favorites:[]}
}
export function col(type: any = 'text', name: any = types[type][0], width?: any, extra: any = {}): any {
  return {id:type==='title'?'title':uid(),type,name,width:width||({title:280,text:210,url:245,check:110,number:135,date:185,created:200,updated:200,relation:200}[type]||150),
    options:type==='status'?[{name:'未开始',color:'gray'},{name:'进行中',color:'blue'},{name:'已完成',color:'green'}]:[],...extra}
}
export function newView(layout: any = 'table', name: any = layouts[layout][0], options: any = {}): any {
  return {id:uid(),name,layout,filters:[],sorts:[],hidden:[],widths:{},wrap:{},calc:{},...options}
}
export function createDB(doc: any, page: any, title: any = '新数据库', columns: any = [col('title'),col('multi','标签')], views: any = [newView()]): any {
  const db={id:uid(),page:page.id,title,columns,order:[],seq:0,templates:[]}
  doc.dbs[db.id]=db
  return block('database','',{db:db.id,views})
}
export function row(doc: any, db: any, title: any = '', props: any = {}, extra: any = {}): any {
  const p=newPage(title,db.page,{db:db.id,props, ...extra})
  for(const c of db.columns)if(c.type==='status'&&props[c.id]==null&&c.options.length)props[c.id]=c.options[0].name
  if(p.template)db.templates.push(p.id)
  else {p.num=++db.seq;db.order.push(p.id)}
  doc.pages[p.id]=p
  invalidateDB(db,doc)
  return p
}
export function setRecordParent(doc: any, p: any, parent: any = null): boolean {
  const db=doc.dbs[p?.db]
  if(!db||db.locked||p.locked||p.template||doc.pages[db.page]?.locked)return false
  if(parent&&(parent.db!==db.id||parent.template||parent.locked||trashed(doc,parent)||ancestors(doc,parent.id).some(item=>item.id===p.id)))return false
  p.parent=parent?.id||db.page
  if(parent)db.subitems=true
  p.updated=Date.now()
  invalidateDB(db,doc)
  return true
}
export function recordTree(rows: any[], collapsed: any = () => false): any {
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
export const children=(doc: NotebookDoc, id: any): Page[] =>Object.values(doc.pages).filter(p=>p.parent===id&&!p.db&&!p.trash)
export function ancestors(doc,id){
  let items=[],seen=new Set()
  while(id&&has(doc.pages,id)&&!seen.has(id)){
    items.unshift(doc.pages[id]);seen.add(id);id=doc.pages[id].parent
  }
  return items
}
export const trashed=(doc,p)=>!p||!!p.trash||(p.parent&&ancestors(doc,p.parent).some(x=>x.trash))||false
export const pages=(doc: NotebookDoc, withRows: any = true): Page[] =>Object.values(doc.pages).filter(p=>!p.template&&(withRows||!p.db)&&!trashed(doc,p))
export const visibleCols=(db,v)=>{const cols=db.columns.filter(c=>c.type==='title'||!v.hidden.includes(c.id))
  if(!v.columnOrder)return cols
  return [...v.columnOrder.map(id=>cols.find(c=>c.id===id)).filter(Boolean),...cols.filter(c=>!v.columnOrder.includes(c.id))]
}
export const sourceBlock=(doc,db)=>doc.pages[db?.page]?.blocks.find(b=>b.type==='database'&&b.db===db.id&&!b.linked)
export function allViews(doc: NotebookDoc, db: any) {
  return Object.values(doc.pages).flatMap(p=>p.blocks.filter(b=>b.db===db.id&&b.views).flatMap(b=>b.views))
}
// The displayed order of a linked view can differ from the database schema.
// Resolve the adjacent column by ID in each order before inserting.
export function insertColumn(doc: any, db: any, c: any, near: any = null, after: any = true): any {
  const index=db.columns.findIndex(col=>col.id===near)
  for(const view of allViews(doc,db)){
    if(!view.columnOrder)continue
    const order=[...view.columnOrder,...db.columns.map(k=>k.id).filter(id=>!view.columnOrder.includes(id))]
    const at=order.indexOf(near)
    order.splice(at<0?order.length:at+Number(after),0,c.id)
    view.columnOrder=order
  }
  db.columns.splice(index<0?db.columns.length:index+Number(after),0,c)
  invalidateDB(db,doc)
}
export function moveTo(arr,from,to,after=false){
  const i=arr.indexOf(from)
  if(i<0||from===to)return
  arr.splice(i,1)
  const j=arr.indexOf(to)
  arr.splice(j<0?arr.length:j+Number(after),0,from)
}
export function movePage(doc: any, p: any, to: any, before: any = null): any {
  if(p.db||ancestors(doc,to).some(a=>a.id===p.id)||to&&(!doc.pages[to]||doc.pages[to].database))return false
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
// A selected root covers the following run of deeper blocks, including hidden ones.
export function canMergeBlocks(a: any, b: any, richTypes: string[]): boolean {
  if(!a||!b)return false
  if(!richTypes.includes(a.type)||!richTypes.includes(b.type))return false
  if((a.type==='code')!==(b.type==='code'))return false
  if((a.columns||'')!==(b.columns||''))return false
  if(a.columns&&(a.side||0)!==(b.side||0))return false
  return true
}
export function normalizeColumnGroups(blocks: any[]): void {
  const groups=new Map<string, any[]>()
  for(const b of blocks){
    if(b?.columns){
      let list=groups.get(b.columns)
      if(!list){list=[];groups.set(b.columns,list)}
      list.push(b)
    }
  }
  for(const list of groups.values()){
    const sides=[...new Set(list.map(x=>x.side||0))].sort((a,b)=>a-b)
    if(sides.length<=1){
      for(const x of list){delete x.columns;delete x.side;delete x.columnRatio}
    }else if(sides.some((s,i)=>s!==i)){
      const remap=new Map(sides.map((s,i)=>[s,i]))
      for(const x of list)x.side=remap.get(x.side||0)??0
    }
  }
}
export function shiftBlockSubtree(blocks: any[], index: number, direction: -1 | 1): boolean {
  if(index<0||index>=blocks.length)return false
  const b=blocks[index],baseDepth=b.depth||0
  let end=index+1
  while(end<blocks.length&&(blocks[end].depth||0)>baseDepth)end++
  const run=blocks.slice(index,end)
  const sameSlot=(x: any)=>!!x&&(x.columns||'')===(b.columns||'')&&(!b.columns||(x.side||0)===(b.side||0))
  if(direction===1){
    const nextIdx=index+run.length
    if(nextIdx>=blocks.length||!sameSlot(blocks[nextIdx]))return false
    const nextDepth=blocks[nextIdx].depth||0
    let nextEnd=nextIdx+1
    while(nextEnd<blocks.length&&(blocks[nextEnd].depth||0)>nextDepth&&sameSlot(blocks[nextEnd]))nextEnd++
    const jump=nextEnd-nextIdx
    blocks.splice(index,run.length)
    blocks.splice(index+jump,0,...run)
    return true
  }
  if(index<=0||!sameSlot(blocks[index-1]))return false
  let prevStart=index-1
  while(prevStart>0&&(blocks[prevStart].depth||0)>baseDepth&&sameSlot(blocks[prevStart-1]))prevStart--
  if(!sameSlot(blocks[prevStart]))return false
  blocks.splice(index,run.length)
  blocks.splice(prevStart,0,...run)
  return true
}
export function splicePastedBlocks(target: any, before: string, after: string, parsed: any[], richTypes: string[]): any[] {
  if(!parsed.length)return []
  const inlineMergeable=(x: any)=>richTypes.includes(x.type)&&x.type!=='code'
  const out=[...parsed]
  let keptPrefix=false
  if(inlineMergeable(out[0])){
    out[0].html=before+(out[0].html||'')
    if(out[0].type==='text'&&target.type!=='text')out[0].type=target.type
    out[0].id=target.id
  }else if(before){
    out.unshift({...target,html:before})
    keptPrefix=true
  }else{
    out[0].id=target.id
  }
  if(after){
    const last=out[out.length-1]
    if(inlineMergeable(last))last.html=(last.html||'')+after
    else out.push(block('text',after))
  }
  for(let i=0;i<out.length;i++){
    const x=out[i]
    if(!(keptPrefix&&i===0))x.depth=clamp((x.depth||0)+(target.depth||0),0,8)
    if(target.columns){x.columns=target.columns;x.side=target.side}
  }
  return out
}
export function applyMultiDelta(existing: any[], added: any[] = [], removed: any[] = []): any[] {
  const keyOf=(x: any)=>x&&typeof x==='object'?(x.asset||x.url||JSON.stringify(x)):x
  const drop=new Set(removed.map(keyOf))
  const out=(Array.isArray(existing)?existing:[]).filter(x=>!drop.has(keyOf(x)))
  const seen=new Set(out.map(keyOf))
  for(const item of added){
    const k=keyOf(item)
    if(!seen.has(k)){seen.add(k);out.push(item)}
  }
  return out
}
export function reorderList<T>(list: T[], source: T, target: T): boolean {
  if(source===target)return false
  const from=list.indexOf(source),to=list.indexOf(target)
  if(from<0||to<0||from===to)return false
  list.splice(from,1)
  list.splice(list.indexOf(target),0,source)
  return true
}
export function stripHtmlToText(html: any): string {
  if(!html)return ''
  return String(html)
    .replace(/<br\s*\/?>/gi,' ')
    .replace(/<[^>]*>/g,' ')
    .replace(/&nbsp;/gi,' ')
    .replace(/&amp;/gi,'&')
    .replace(/&lt;/gi,'<')
    .replace(/&gt;/gi,'>')
    .replace(/&quot;/gi,'"')
    .replace(/&#39;/gi,"'")
}
export function pageSearchText(doc: any, p: any): string {
  const fields=(p.blocks||[]).map((b: any)=>[
    stripHtmlToText(b.html),
    b.caption,
    b.name,
    b.url,
    b.cells?.flat().map(stripHtmlToText).join(' '),
    b.media?.name,
    doc.dbs[b.db]?.title,
  ].filter(Boolean).join(' '))
  if(p.db)fields.push(...(doc.dbs[p.db]?.columns||[]).map((c: any)=>display(doc,p,c)))
  return fields.join(' ').replace(/\s+/g,' ').trim()
}
export function blockTrees(blocks,roots){
  const selected=new Set(roots)
  let depth=null
  return blocks.filter(b=>{
    const level=b.depth||0
    if(depth!==null&&level>depth)return true
    depth=selected.has(b)?level:null
    return depth!==null
  })
}

// Resolve incoming links after the complete selection has been removed. A
// reference to a row or nested page must also keep its containing object live.
export function blockRemoval(doc: NotebookDoc, p: any, roots: any){
  const items=blockTrees(p.blocks,roots),chosen=new Set(items)
  const children=new Set(),sources=new Map()
  for(const b of items){
    if(b.linked)continue
    if(b.type==='page'&&doc.pages[b.page]?.parent===p.id&&!doc.pages[b.page].trash)children.add(b.page)
    if(b.type==='database'&&doc.dbs[b.db]?.page===p.id&&!doc.dbs[b.db].trash)sources.set(b.db,b)
  }
  const result={items,children:[],detached:[],sources:[]}
  if(!children.size&&!sources.size)return result
  const edges=new Map()
  function owner(id){
    const seen=new Set()
    while(id&&doc.pages[id]&&!seen.has(id)){
      seen.add(id)
      const target=doc.pages[id]
      if(target.trash)return false
      if(children.has(id))return 'p:'+id
      if(sources.has(target.db))return 'd:'+target.db
      id=target.parent
    }
    return null
  }
  const dbOwner=id=>sources.has(id)?'d:'+id:owner(doc.dbs[id]?.page)
  function ref(src,dst){
    if(!dst||src===false||src===dst)return
    if(!edges.has(src))edges.set(src,new Set())
    edges.get(src).add(dst)
  }
  function links(src,value){
    if(Array.isArray(value))for(const part of value)links(src,part)
    else if(typeof value==='string'){
      for(const m of value.matchAll(/(?:#\/|data-ref\s*=\s*["'])([a-zA-Z0-9_-]+)/g))ref(src,owner(m[1]))
    }
  }
  for(const id of [doc.home,...(doc.favorites||[])])ref(null,owner(id))
  for(const page of Object.values(doc.pages)){
    const src=owner(page.id)
    if(src===false)continue
    for(const b of page.blocks){
      if(chosen.has(b))continue
      if(b.page)ref(src,owner(b.page))
      if(b.db)ref(src,dbOwner(b.db))
      for(const k of ['html','cells','url','href'])links(src,b[k])
    }
    for(const c of doc.dbs[page.db]?.columns||[]){
      const value=page.props?.[c.id]
      if(c.type==='relation'&&Array.isArray(value))for(const id of value)ref(src,owner(id))
      else links(src,value)
    }
  }
  for(const db of Object.values(doc.dbs))if(!db.trash){
    for(const c of db.columns)if(c.type==='relation'&&c.target)ref(dbOwner(db.id),dbOwner(c.target))
  }
  const live=new Set([null])
  for(const src of live)for(const dst of edges.get(src)||[])live.add(dst)
  result.children=[...children].filter((id: any)=>!live.has('p:'+id)).map((id: any)=>doc.pages[id])
  const remaining=new Set(p.blocks.filter(b=>!chosen.has(b)&&b.type==='page').map(b=>b.page))
  result.detached=[...children].filter((id: any)=>live.has('p:'+id)&&!remaining.has(id)).map((id: any)=>doc.pages[id])
  result.sources=[...sources.values()].filter(b=>!live.has('d:'+b.db))
  return result
}

export function trashPage(doc: NotebookDoc, p: any){
  if(!p)return
  p.trash=Date.now()
  if(p.db)invalidateDB(doc.dbs[p.db],doc)
  for(const db of Object.values(doc.dbs))if(db.page===p.id||db.subitems)invalidateDB(db,doc)
}
export function restorePage(doc,p){
  for(const a of ancestors(doc,p.id)){
    delete a.trash
    const parent=doc.pages[a.parent]
    if(parent&&!a.db&&!parent.blocks.some(b=>b.type==='page'&&b.page===a.id)){
      parent.blocks.splice(a.removedAt??parent.blocks.length,0,block('page','',{page:a.id}))
    }
    delete a.removedAt
    if(a.db&&doc.dbs[a.db])invalidateDatabaseIndex(doc.dbs[a.db])
  }
  for(const db of Object.values(doc.dbs))invalidateDB(db)
}
export function trashDatabase(doc,p,b){
  const db=doc.dbs[b.db]
  if(!db||b.linked||db.page!==p.id)return
  invalidateDB(db,doc)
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
export function purgePage(doc: NotebookDoc, p: any, seen: any = new Set()): void {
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
  if(db)invalidateDB(db,doc)
  delete doc.pages[p.id]
}
export function purgeDatabase(doc: NotebookDoc, db: any): void {
  if(!db||!doc.dbs[db.id])return
  invalidateDB(db,doc)
  const ids=new Set([...(db.order||[]),...(db.templates||[]),...(db.removed?.rows||[])])
  for(const id of ids){
    const record=doc.pages[id]
    if(record)purgePage(doc,record)
  }
  for(const other of Object.values(doc.pages)){
    other.blocks=other.blocks.filter(b=>!(b.type==='database'&&b.db===db.id))
  }
  delete doc.dbs[db.id]
}
export function copyPage(doc: NotebookDoc, source: any, extra: any = {}, withChildren: any = true): any {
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
  return aggregateValues(values,mode)
}
const fastBudget={left:30000}
function readBoundDep(doc: NotebookDoc, p: any, dep: any, stack: any, graph: any): any {
  const t=dep.type
  if(t==='number'){
    const v=p.props[dep.id]
    return v==null||v===''?0:v
  }
  if(t==='title')return p.title
  if(t==='check')return !!p.props[dep.id]
  if(t==='text'||t==='select'||t==='status'||t==='url'||t==='email'||t==='phone'||t==='date')return p.props[dep.id]??''
  if(t==='id')return (dep.prefix?dep.prefix+'-':'')+p.num
  if(t==='created'||t==='updated')return new Date(p[t]).toISOString()
  if(t==='formula'||t==='rollup')return value(doc,p,dep,stack,graph)
  if(t==='relation'){
    const ids=p.props[dep.id]
    if(!Array.isArray(ids)||!ids.length)return []
    const out=[]
    for(let i=0;i<ids.length;i++){
      const r=doc.pages[ids[i]]
      if(r&&!trashed(doc,r))out.push(pageReference(r.id,r.title))
    }
    return out
  }
  const v=p.props[dep.id]
  return v??(t==='multi'||t==='file'||t==='person'?[]:'')
}
export function value(doc: NotebookDoc, p: any, c: any, stack: any = null, knownGraph: any = null){
  if(!c||!p)return ''
  const t=c.type
  if(t==='title')return p.title
  if(t==='number'||t==='text'||t==='select'||t==='status'||t==='url'||t==='email'||t==='phone'||t==='date')return p.props[c.id]??''
  if(t==='check')return !!p.props[c.id]
  if(t==='id')return (c.prefix?c.prefix+'-':'')+p.num
  if(t==='created'||t==='updated')return new Date(p[t]).toISOString()
  if(t==='formula'||t==='rollup'){
    const db=doc.dbs[p.db]
    const graph=knownGraph&&db&&(knownGraph.getColumnById(c.id)===c)?knownGraph:(db?getFormulaGraph(db):null)
    const useCache=Boolean(db&&graph&&c===graph.getColumnById(c.id))
    const key=stack?p.id+':'+c.id:''
    if(stack&&(stack.has(key)||stack.size>=16))throw Error('检测到循环引用')
    if(useCache){
      const cycleMsg=graph.getCycleError(c.id)
      if(cycleMsg)throw Error(cycleMsg)
      const hit=getCachedComputed(db,p.id,c.id,p.updated||0,graph)
      if(hit){
        if(hit.ok)return hit.value
        throw Error(hit.error)
      }
    }
    // Zero-allocation hot path for leaf bytecode formulas (no computed dependencies)
    if(t==='formula'&&useCache&&!stack){
      const plan=graph.getColumnPlan(c.id)
      if(plan&&plan.bytecode&&!plan.hasComputedDep){
        fastBudget.left=29999
        const depCols=plan.depCols
        const propNames=plan.bytecode.propNames
        try{
          const out=executeBytecode(plan.bytecode,idx=>{
            const dep=depCols[idx]
            if(!dep)throw Error('找不到属性 '+propNames[idx])
            return readBoundDep(doc,p,dep,null,graph)
          },fastBudget)
          setCachedComputed(db,p.id,c.id,p.updated||0,{ok:true,value:out},graph)
          return out
        }catch(err){
          setCachedComputed(db,p.id,c.id,p.updated||0,{ok:false,error:err.message},graph)
          throw err
        }
      }
    }
    if(!stack)stack=new Set()
    const entryKey=key||(p.id+':'+c.id)
    if(stack.has(entryKey)||stack.size>=16)throw Error('检测到循环引用')
    stack.budget??={left:30000}
    if(--stack.budget.left<0)throw Error('公式计算量过大')
    stack.add(entryKey)
    try{
      let out
      if(t==='formula'){
        const plan=useCache?graph.getColumnPlan(c.id):null
        if(plan&&plan.bytecode){
          const depCols=plan.depCols
          const propNames=plan.bytecode.propNames
          out=executeBytecode(plan.bytecode,idx=>{
            const dep=depCols[idx]
            if(!dep)throw Error('找不到属性 '+propNames[idx])
            return readBoundDep(doc,p,dep,stack,graph)
          },stack.budget)
        }else{
          const runner=plan?plan.runner:compileFormula(c.formula)
          out=runner((name,recordId)=>{
            const record=recordId?doc.pages[recordId]:p
            const recDb=doc.dbs[record?.db]
            const dep=recDb===db&&graph?graph.getColumnByName(name):recDb?.columns.find(x=>x.name===name)
            if(!dep)throw Error('找不到属性 '+name)
            const val=value(doc,record,dep,stack,recDb===db?graph:null)
            if(dep.type==='relation')return (val||[]).map(id=>doc.pages[id]).filter(r=>r&&!trashed(doc,r)).map(r=>pageReference(r.id,r.title))
            if(dep.type==='number'&&empty(val))return 0
            return val
          },p.id,stack.budget)
        }
      }else{
        const rel=graph?graph.getColumnById(c.rel):column(db,c.rel),dest=doc.dbs[rel?.target],prop=dest?column(dest,c.prop):null
        if(!rel||!prop)out=''
        else{
          const ids=p.props[rel.id]
          if(!Array.isArray(ids)||!ids.length)out=calculate([],c.aggregation||'count')
          else{
            const destPage=doc.pages[dest.page]
            const destAlive=Boolean(destPage&&!trashed(doc,destPage))
            const vals=[]
            for(let i=0;i<ids.length;i++){
              const x=doc.pages[ids[i]]
              if(!x||x.trash)continue
              if(x.parent===dest.page?!destAlive:trashed(doc,x))continue
              vals.push(value(doc,x,prop,stack,null))
            }
            out=calculate(vals,c.aggregation||'count')
          }
        }
      }
      if(useCache)setCachedComputed(db,p.id,c.id,p.updated||0,{ok:true,value:out},graph)
      return out
    }catch(err){
      if(useCache&&stack.size<=1)setCachedComputed(db,p.id,c.id,p.updated||0,{ok:false,error:err.message},graph)
      throw err
    }finally{stack.delete(entryKey)}
  }
  const v=p.props[c.id]
  return v??(['multi','file','relation','person'].includes(t)?[]:'')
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
  if(p.db&&doc.dbs[p.db]){
    const db=doc.dbs[p.db]
    recordDirtyCell(db.id,p,c.id)
    const affected=invalidateFormulaRecord(db,p.id,c.id)
    invalidateRecordIndex(doc,db,p.id,[c.id,...affected],queryEvaluator,true)
    invalidateRelated(doc,db.id)
  }
  if(c.type==='relation'&&c.mirror)invalidateDB(doc.dbs[c.target],doc)
}
export function normalizeDateText(raw: any): string {
  return stringify(raw).trim().replace(
    /(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?/g,
    (_, y, m, d, hh, mm) => `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}${hh?`T${hh.padStart(2,'0')}:${mm}`:''}`
  )
}
export function parsePersonCell(raw: any, people: any[] = []): string[] {
  const s=stringify(raw).trim()
  if(!s||!Array.isArray(people)||!people.length)return []
  const eligible=people.filter(p=>p&&p.id&&p.role!=='anonymous')
  const out: string[]=[]
  for(const token of s.split(/[,，、;；]/).map(x=>x.trim()).filter(Boolean)){
    const lower=token.toLowerCase()
    const hit=eligible.find(p=>p.id===token||(p.name&&String(p.name).trim().toLowerCase()===lower)||(p.email&&String(p.email).trim().toLowerCase()===lower))
    if(hit&&!out.includes(hit.id))out.push(hit.id)
  }
  return out
}
export function parseCell(doc: any, c: any, raw: any, {add=true,people=null}: any = {}): any {
  const s=stringify(raw).trim()
  if(empty(s))return ['multi','relation','file','person'].includes(c.type)?[]:c.type==='check'?false:''
  if(c.type==='number'){
    const n=Number(s.replace(/[,，¥￥$%]/g,''))
    return Number.isFinite(n)?(s.endsWith('%')?n/100:n):''
  }
  if(c.type==='check')return /^(1|true|y|yes|x|✓|是|完成|已完成|已勾选|checked|✔|☑)$/i.test(s)
  if(c.type==='date'){
    const [start,end]=normalizeDateText(s).split(/\s*(?:→|～|至|\s-\s)\s*/).map(x=>x.replaceAll('/','-'))
    const fix=x=>{
      if(!x)return ''
      const m=x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$/)
      if(m){
        const [,y,mo,d,hh,mm]=m
        const yr=+y,mon=+mo,day=+d,hr=hh===undefined?0:+hh,min=mm===undefined?0:+mm
        const dt=new Date(yr,mon-1,day,hr,min)
        if(dt.getFullYear()!==yr||dt.getMonth()!==mon-1||dt.getDate()!==day||hr>23||min>59)return ''
        return `${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}${hh!==undefined?`T${hh.padStart(2,'0')}:${mm}`:''}`
      }
      if(Number.isNaN(Date.parse(x)))return ''
      return dayKey(new Date(x))
    }
    return fix(end)&&fix(start)?{start:fix(start),end:fix(end)}:fix(start)
  }
  if(c.type==='relation'){
    const db=doc.dbs[c.target]
    if(!db)return []
    return s.split(/[,，]/).map(t=>db.order.find(id=>id===t.trim()||doc.pages[id]?.title===t.trim())).filter(Boolean)
  }
  if(c.type==='file')return []
  if(c.type==='person')return parsePersonCell(s,people||[])
  if(tagTypes.includes(c.type)){
    const list=c.type==='multi'?[...new Set(s.split(/[,，]/).map(x=>x.trim()).filter(Boolean))]:[s]
    for(const name of list)if(add&&!c.options.some(o=>o.name===name))c.options.push({name,color:colors[(c.options.length+4)%colors.length]})
    return c.type==='multi'?list:s
  }
  return stringify(raw)
}
export function renameOption(doc: NotebookDoc, db: any, c: any, old: any, next: any){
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
  invalidateDB(db,doc)
  return true
}
export function removeColumn(doc: NotebookDoc, db: any, c: any){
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
    for(const k of ['freeze','group','subGroup','date','chartValue'])if(v[k]===c.id)delete v[k]
  }
  invalidateDB(db,doc)
}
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
const queryEvaluator={cell,display,trashed}
const dirtyEdits=new Map()
function markDirtyFull(dbId){if(dbId)dirtyEdits.set(dbId,'full')}
function recordDirtyCell(dbId,p,colId){
  const cur=dirtyEdits.get(dbId)
  if(cur==='full')return
  if(!cur){dirtyEdits.set(dbId,{rows:new Set([p]),cols:new Set([colId])});return}
  cur.rows.add(p);cur.cols.add(colId)
  if(cur.rows.size>64)dirtyEdits.set(dbId,'full')
}
export function consumeCellEdits(dbId: any): any {
  const cur=dirtyEdits.get(dbId)
  dirtyEdits.delete(dbId)
  return cur||null
}
function invalidateRelated(doc,id){
  for(const dependent of invalidateCrossDatabaseDependents(doc.dbs,id)){
    invalidateDatabaseIndex(doc.dbs[dependent])
    markDirtyFull(dependent)
  }
}
export function needsTableRefresh(id){return dirtyEdits.get(id)==='full'}
export function invalidateDB(db: any, doc?: any): void {
  if(!db)return
  markDirtyFull(db.id)
  invalidateFormulaDatabase(db)
  invalidateDatabaseIndex(db)
  if(doc)invalidateRelated(doc,db.id)
}
export function matches(doc,p,c,f){
  if(!c)return true
  return evaluateFilterMatch(cell(doc,p,c),c,f)
}
export function query(doc: any, db: any, v: any, search: any = '', options: any = {}): any[] {
  return queryDatabase(doc,db,v,queryEvaluator,{search,...options})
}
export function calculateColumn(doc,db,rows,c,mode='count'){
  return getTableIndex(db).aggregateColumn(doc,rows,c,mode,queryEvaluator)
}
export function getCachedColumnAggregate(db,rows,c,mode='count'){
  return getTableIndex(db).getCachedAggregate(c.id,mode,rows.length)
}
export function setCachedColumnAggregate(db,rows,c,mode,val){
  getTableIndex(db).setCachedAggregate(c.id,mode,rows.length,val)
}
export function groupBy(doc: any, rows: any[], c: any, showEmpty: any = false): any[] {
  return groupRows(doc,rows,c,queryEvaluator,showEmpty)
}
export function groupByNested(doc: any, rows: any[], c: any, subCol?: any, showEmpty: any = false): any[] {
  return groupRowsNested(doc,rows,c,subCol,queryEvaluator,showEmpty)
}
const relativeDay=key=>key==='today'?dayKey():key==='tomorrow'?plusDays(1):key==='yesterday'?plusDays(-1):key
export function seedForView(doc: any, db: any, v: any, group?: any, day?: any): any {
  const props={}
  function initial(group){
    const list=group.logic==='or'?group.filters.slice(0,1):group.filters
    return list.flatMap(f=>f.filters?initial(f):[f])
  }
  for(const f of initial({logic:v.logic,filters:activeFilters(v.filters)})){
    const c=column(db,f.col)
    if(!c||readOnly.includes(c.type)||c.type==='title')continue
    if(f.op==='checked')props[c.id]=true
    if(f.op==='eq'||f.op==='contains'&&['multi','relation','person'].includes(c.type)){
      const parsed=c.type==='person'
        ?(Array.isArray(f.value)?f.value.filter(Boolean):f.value?[String(f.value)]:[])
        :parseCell(doc,c,c.type==='date'?relativeDay(f.value):f.value,{add:false})
      props[c.id]=Array.isArray(parsed)?[...new Set([...(props[c.id]||[]),...parsed])]:parsed
    }
  }
  if(v.group&&group!==undefined){
    const c=column(db,v.group)
    if(c&&!readOnly.includes(c.type)&&c.type!=='title'){
      props[c.id]=c.type==='person'?(group?[String(group)]:[]):parseCell(doc,c,group)
    }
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
  if(v.every(x=>/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(normalizeDateText(x))))return 'date'
  if(v.every(x=>/^-?(0|[1-9]\d*)(\.\d+)?$/.test(x)&&x.length<16))return 'number'
  return 'text'
}
export function validateDoc(doc){
  const bad=()=>{throw Error('工作区文件格式不正确')}
  const okId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(id)&&!['__proto__','prototype','constructor'].includes(id)
  const validRules=(list,depth=0)=>depth<=3&&Array.isArray(list)&&list.every(f=>f&&
    (f.filters?validRules(f.filters,depth+1):okId(f.col)&&typeof f.op==='string'))
  if(!doc||doc.schema!==1||!doc.pages||!doc.dbs||!Array.isArray(doc.favorites))bad()
  for(const [id,p] of Object.entries<any>(doc.pages)){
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
  for(const [id,db] of Object.entries<any>(doc.dbs)){
    if(!okId(id)||db.id!==id||!Array.isArray(db.order)||!Array.isArray(db.templates)||!Array.isArray(db.columns)||!db.columns.some(c=>c.type==='title'))bad()
    for(const c of db.columns)if(!okId(c.id)||!has(types,c.type)||!Array.isArray(c.options)||typeof c.name!=='string')bad()
  }
  return doc
}
