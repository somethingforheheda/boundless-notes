import test from 'node:test'
import assert from 'node:assert/strict'
import {exampleWorkspace} from '../public/seed.js'
import {compileFormula} from '../public/formula.js'
import {mergeChanges,collectMedia} from '../public/storage.js'
import {cell,query,col,column,renameOption,removeColumn,groupBy,calculate,parseCell,delimited,parseDelimited,
  newView,visibleCols,validateDoc,clone,value,movePage,trashPage,trashDatabase,purgePage,purgeDatabase,restorePage,trashed,copyPage,dayKey,
  safeURL,newPage,createDB,workspace,workspaceName,row,setCell,canMergeBlocks,normalizeColumnGroups,shiftBlockSubtree,splicePastedBlocks,applyMultiDelta,reorderList,pageSearchText,inferType,normalizeDateText,parsePersonCell} from '../public/model.js'
function fixture(){
  const d=validateDoc(exampleWorkspace()),p=d.pages.library,b=p.blocks[1],db=d.dbs[b.db],v=b.views[0]
  return {d,p,b,db,v,first:d.pages[db.order[0]]}
}
test('first screen, view-specific filter and grouping',()=>{
  const {d,b,db,v,first}=fixture()
  const start=query(d,db,b.views[1]).length
  assert.equal(visibleCols(db,v).length,5)
  assert.ok(start>1)
  setCell(d,first,column(db,'state'),'已读')
  assert.equal(query(d,db,b.views[1]).length,start-1)
  assert.equal(query(d,db,v).length,15)
  assert.equal(groupBy(d,query(d,db,v),column(db,'state')).length,4)
  assert.equal(query(d,db,v,'blender').length,1)
  assert.equal(query(d,db,v,'阅读中').length,2)
  v.sorts=[{col:'date',desc:false}]
  assert.equal(query(d,db,v)[0].id,db.order.at(-1))
})
test('options, views and move',()=>{
  const {d,b,db,p,first}=fixture()
  const c=column(db,'state')
  renameOption(d,db,c,'待读','以后看')
  assert.equal(first.props.state,'以后看')
  assert.equal(b.views[1].filters[0].value,'以后看')
  removeColumn(d,db,c)
  assert.equal(b.views[1].filters.length,0)
  assert.equal(first.props.state,undefined)
  assert.equal(movePage(d,d.pages.desk,p.id),false)
  assert.equal(movePage(d,p,null),true)
  assert.equal(p.parent,null)
  trashPage(d,p);assert.ok(trashed(d,first))
  restorePage(d,first);assert.ok(!trashed(d,p))
  purgePage(d,p);assert.equal(d.pages[first.id],undefined)
  assert.ok(!d.dbs[db.id])
  validateDoc(d)
})
test('copy subtrees uses independent pages, rows, IDs and internal relations',()=>{
  const {d,db}=fixture()
  const desk=copyPage(d,d.pages.desk,{title:'copy'})
  const [library,projects]=desk.blocks.filter(b=>b.type==='page').map(b=>d.pages[b.page])
  const db2=d.dbs[library.blocks[1].db],tasks=d.dbs[projects.blocks[0].db]
  assert.notEqual(db.id,db2.id)
  assert.notEqual(db.order[0],db2.order[0])
  assert.equal(tasks.columns.find(c=>c.id==='reading').target,db2.id)
  assert.deepEqual(d.pages[tasks.order[0]].props.reading,[db2.order[0]])
  assert.equal(db2.order.length,db.order.length)
  validateDoc(d)
})
test('formula parser, lazy branches, precedence, functions and isolation',()=>{
  let f=s=>compileFormula(s)(k=>({估时:5,状态:'完成',标签:['A','B']})[k])
  assert.equal(f('if(prop("状态") == "完成", round(估时 * 1.1, 1), 1 / 0)'),5.5)
  assert.equal(f('2 + 3 * 4 ^ 2'),50)
  assert.equal(f('prop("标签").includes("A") and true'),true)
  assert.equal(f('dateBetween("2026-12-03","2026-12-01","days")'),2)
  assert.equal(f('if(1 < 2, "是", "否")'), '是')
  assert.throws(()=>f('constructor("alert(1)")'))
  assert.throws(()=>f('x.toString.constructor()'))
  assert.throws(()=>f('1 / 0'))
  assert.throws(()=>f('10 +'))
})
test('rollups, reverse relations, date and typed cells',()=>{
  let d=workspace(),p=newPage();d.pages[p.id]=p
  const a=d.dbs[createDB(d,p,'A',[col('title'),col('number','n',120,{id:'n'})]).db]
  const b=d.dbs[createDB(d,p,'B',[col('title'),col('relation','rows',140,{id:'rows',target:a.id,mirror:'other'}),
    col('rollup','amount',120,{id:'amount',rel:'rows',prop:'n',aggregation:'sum'})]).db]
  a.columns.push(col('relation','other',110,{id:'other',target:b.id,mirror:'rows'}))
  let x=row(d,a,'x',{n:6}),y=row(d,a,'y',{n:10}),z=row(d,b,'z')
  setCell(d,z,b.columns[1],[x.id,y.id])
  assert.equal(value(d,z,b.columns[2]),16)
  assert.deepEqual(x.props.other,[z.id])
  setCell(d,z,b.columns[1],[y.id])
  assert.deepEqual(x.props.other,[])
  assert.equal(value(d,z,b.columns[2]),10)
  assert.equal(parseCell(d,col('number'),'20%'),.2)
  assert.equal(parseCell(d,col('check'),'已完成'),true)
  assert.deepEqual(parseCell(d,col('date'),'2026-12-01 → 2026-12-03'),{start:'2026-12-01',end:'2026-12-03'})
  assert.equal(calculate([0,2,9,5],'median'),3.5)
  assert.equal(calculate([0,1,'',null],'percent'),'50%')
  assert.equal(calculate([0,1,2],'avg'),1)
  a.columns.push(col('formula','循环',150,{formula:'prop("循环")'}))
  assert.match(cell(d,x,a.columns.at(-1)),/^⚠/)
})
test('CSV/TSV preserves quotes, spaces, trailing blanks and newlines',()=>{
  const x=[['题','正文','金额','空列'],['📖,笔记','a\nb"c','42',''],['test','a\tb','-6.5','']]
  for(const sep of [',','\t'])assert.deepEqual(parseDelimited('\ufeff'+delimited(x,sep)+'\r\n',sep),x)
  assert.equal(delimited([['=1+1',-6,'@SUM()']],',',true),"'=1+1,-6,'@SUM()")
  assert.equal(safeURL('javascript:alert(1)'),'')
  assert.equal(safeURL('example.com'),'https://example.com/')
  assert.equal(safeURL('data:text/html,foo'),'')
})
test('two tab merge never silently overrides conflicting content',()=>{
  const {d}=fixture(),a=clone(d),b=clone(d)
  a.pages.library.title='A';b.pages.library.blocks[0].html='B'
  const merged=mergeChanges(d,a,b)
  assert.deepEqual(merged.conflicts,[])
  assert.equal(merged.doc.pages.library.title,'A')
  assert.equal(merged.doc.pages.library.blocks[0].html,'B')
  b.pages.library.title='other'
  assert.deepEqual(mergeChanges(d,a,b).conflicts,['pages.library.title'])
  const m={asset:'a',mime:'image/png'}
  assert.equal(collectMedia({x:m,y:[m]}).get('a').length,2)
})
test('merges independent simultaneous appends without duplicated row numbers',()=>{
  const {d,db}=fixture(),a=clone(d),b=clone(d)
  const ra=row(a,a.dbs[db.id],'local'),rb=row(b,b.dbs[db.id],'remote')
  assert.equal(ra.num,rb.num)
  const result=mergeChanges(d,a,b),combined=result.doc.dbs[db.id]
  assert.equal(result.conflicts.length,0)
  assert.equal(combined.order.length,db.order.length+2)
  assert.ok(combined.order.includes(ra.id)&&combined.order.includes(rb.id))
  assert.notEqual(result.doc.pages[ra.id].num,result.doc.pages[rb.id].num)
  assert.equal(result.doc.pages[rb.id].num,rb.num)
})
test('sends only changed pages on ordinary edits and keeps insertion order when moving',async()=>{
  const {workspaceDelta}=await import('../public/storage.js')
  const {d,p}=fixture(),b=clone(d)
  b.pages[p.id].title='changed'
  assert.deepEqual(workspaceDelta(d,b),{pages:{[p.id]:b.pages[p.id]}})
  delete b.pages.guide
  const update=workspaceDelta(d,b)
  assert.equal(update.pages.guide,null)
  assert.deepEqual(update.page_order,Object.keys(b.pages))
})
test('restore of an inline database preserves views, excludes individually deleted rows',async()=>{
  const {trashDatabase,restoreDatabase}=await import('../public/model.js')
  const {d,db,p,b,first}=fixture(),second=d.pages[db.order[1]]
  trashPage(d,first)
  trashDatabase(d,p,b)
  p.blocks.splice(p.blocks.indexOf(b),1)
  assert.ok(db.trash&&second.trash)
  restoreDatabase(d,db)
  assert.deepEqual(p.blocks[1],b)
  assert.ok(first.trash)
  assert.ok(!second.trash&&!db.trash)
  assert.equal(query(d,db,b.views[0]).length,db.order.length-1)
})

test('nested view filters support mixed logic, changes to tags, column removal and seeds',async()=>{
  const {seedForView,activeFilters}=await import('../public/model.js')
  const d=workspace(),p=newPage('Test')
  d.pages[p.id]=p
  const b=createDB(d,p,'Table',[col('title'),col('status','阶段',150,{id:'s'}),col('number','Hours',140,{id:'n'}),col('date','Date',180,{id:'d'})])
  p.blocks=[b]
  const db=d.dbs[b.db]
  row(d,db,'A',{n:10,s:'未开始',d:dayKey()})
  row(d,db,'B',{n:30,s:'未开始'})
  row(d,db,'C',{n:25,s:'已完成'})
  row(d,db,'D',{n:40,s:'进行中'})
  const v=b.views[0]
  v.filters=[{col:'n',op:'gt',value:15},{logic:'or',filters:[{col:'s',op:'eq',value:'未开始'},{col:'s',op:'eq',value:'进行中'}]}]
  const filter=()=>query(d,db,v).map(p=>p.title)
  assert.deepEqual(filter(),['B','D'])
  renameOption(d,db,column(db,'s'),'未开始','待确认')
  assert.deepEqual(filter(),['B','D'])
  assert.deepEqual(seedForView(d,db,v),{s:'待确认'})
  v.filters[1].filters.push({col:'title',op:'contains',value:''})
  v.filters=activeFilters(v.filters)
  assert.deepEqual(filter(),['B','D'])
  validateDoc(d)
  removeColumn(d,db,column(db,'s'))
  assert.equal(v.filters.length,1)
  assert.deepEqual(filter(),['B','C','D'])
  v.filters=[{col:'d',op:'thisWeek'}]
  assert.deepEqual(filter(),['A'])
  v.filters=[{col:'d',op:'thisMonth'}]
  assert.deepEqual(filter(),['A'])
  v.filters=[{col:'d',op:'eq',value:'tomorrow'}]
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(seedForView(d,db,v).d))
})

test('sub-items stay with parents across filtering, duplicates, soft deletion and restore',async()=>{
  const {setRecordParent,recordTree}=await import('../public/model.js')
  const doc=workspace(),page=newPage('Project')
  doc.pages[page.id]=page
  const b=createDB(doc,page,'Tasks')
  page.blocks=[b]
  const db=doc.dbs[b.db]
  const a=row(doc,db,'A'),b1=row(doc,db,'B'),a1=row(doc,db,'A1'),a2=row(doc,db,'A2')
  assert.equal(setRecordParent(doc,a1,a),true)
  assert.equal(setRecordParent(doc,a2,a1),true)
  assert.equal(setRecordParent(doc,a,a2),false)
  const visible=()=>query(doc,db,b.views[0])
  assert.deepEqual(recordTree(visible()).map(r=>[r.p.title,r.depth]),[['A',0],['A1',1],['A2',2],['B',0]])
  assert.deepEqual(recordTree(visible(),p=>p===a).map(t=>t.p.title),['A','B'])
  b.views[0].subitems='children'
  assert.deepEqual(visible().map(x=>x.title),['A1','A2'])
  delete b.views[0].subitems
  trashPage(doc,a)
  assert.deepEqual(visible(),[b1])
  restorePage(doc,a)
  const another=copyPage(doc,page)
  const imported=doc.dbs[another.blocks[0].db]
  assert.equal(doc.pages[imported.order[2]].parent,imported.order[0])
  assert.equal(doc.pages[imported.order[3]].parent,imported.order[2])
  const twin=copyPage(doc,a)
  assert.equal(db.order.length,7)
  assert.equal(doc.pages[db.order[5]].parent,twin.id)
  assert.equal(doc.pages[db.order[6]].parent,db.order[5])
  assert.ok(setRecordParent(doc,a2,null))
  assert.equal(a2.parent,page.id)
  db.locked=true
  assert.equal(setRecordParent(doc,a2,a),false)
  validateDoc(doc)
})

test('branding keeps existing workspace data and custom names intact',()=>{
  assert.equal(workspace().name,'无界笔记')
  const legacy=Object.freeze({name:'墨页'})
  assert.equal(workspaceName(legacy),'无界笔记')
  assert.equal(legacy.name,'墨页')
  assert.equal(workspaceName({name:'自定义空间'}),'自定义空间')
})

test('delete trees include every hidden descendant once and stop at the next sibling',async()=>{
  const {blockTrees,canMergeBlocks,normalizeColumnGroups,shiftBlockSubtree,splicePastedBlocks,blockRemoval}=await import('../public/model.js')
  const blocks: any[]=[{type:'text'},{type:'toggle',closed:true,depth:1},{type:'toggle',depth:2},
    {type:'text',depth:3},{type:'page',page:'child',depth:2},{type:'database',db:'db',depth:2},
    {type:'text',depth:1},{type:'text'}]
  assert.deepEqual(blockTrees(blocks,[blocks[1],blocks[2]]),blocks.slice(1,6))
  assert.deepEqual(blockTrees(blocks,[blocks[2],blocks[6]]),[blocks[2],blocks[3],blocks[6]])
  const p={id:'hub',blocks},child={id:'child',parent:p.id,blocks:[]}
  const doc: any={pages:{hub:p,child,other:{id:'other',blocks:[]}},dbs:{db:{id:'db',page:'hub',columns:[]}}}
  const plan=()=>blockRemoval(doc,p,[blocks[1]])
  assert.deepEqual(plan().children,[child])
  assert.deepEqual(plan().detached,[])
  assert.deepEqual(plan().sources,[blocks[5]])
  doc.pages.other.blocks=[{type:'text',html:'<a href="#/child?x=1">child</a>'},{type:'database',linked:true,db:'db'}]
  assert.deepEqual(plan().children,[])
  assert.deepEqual(plan().detached,[child])
  assert.deepEqual(plan().sources,[])
  blocks.push({type:'page',page:'child'})
  assert.deepEqual(plan().detached,[])
  blocks.pop()
  doc.pages.other.trash=10
  assert.deepEqual(plan().children,[child])
  assert.deepEqual(plan().detached,[])
  assert.deepEqual(plan().sources,[blocks[5]])
  doc.pages.other.trash=0
  doc.pages.other.blocks=[{type:'link',page:'child'}]
  child.blocks=[{type:'database',db:'db',linked:true}]
  assert.deepEqual(plan().detached,[child])
  assert.deepEqual(plan().sources,[])
  doc.pages.other.blocks=[]
  assert.deepEqual(plan().sources,[blocks[5]])
})

test('purgeDatabase removes trashed database, its rows and linked blocks',()=>{
  const doc=workspace('t')
  const host=newPage('宿主页')
  doc.pages[host.id]=host
  const dbBlock=createDB(doc,host,'任务表',[col('title','名称'),col('status','状态')],[newView('table','表格')])
  host.blocks=[dbBlock]
  const db=doc.dbs[dbBlock.db]
  const r1=row(doc,db,'任务 1')
  const r2=row(doc,db,'任务 2')
  const other=newPage('引用页')
  other.blocks=[{id:'lnk1',type:'database',db:db.id,linked:true,views:[newView('table','视图')]}]
  doc.pages[other.id]=other
  trashDatabase(doc,host,dbBlock)
  host.blocks=[]
  assert.ok(db.trash&&db.removed)
  assert.ok(doc.pages[r1.id]?.trash&&doc.pages[r2.id]?.trash)
  purgeDatabase(doc,db)
  assert.equal(doc.dbs[db.id],undefined)
  assert.equal(doc.pages[r1.id],undefined)
  assert.equal(doc.pages[r2.id],undefined)
  assert.equal(doc.pages[other.id].blocks.length,0)
})

test('Iter 1 (Wave 8): shiftBlockSubtree jumps whole sibling subtrees without splitting children', () => {
  const blocks: any[] = [
    { id: 'A', depth: 0 },
    { id: 'B', depth: 0 },
    { id: 'B1', depth: 1 },
    { id: 'B2', depth: 1 },
    { id: 'C', depth: 0 },
  ]
  assert.equal(shiftBlockSubtree(blocks, 0, 1), true)
  assert.deepEqual(blocks.map(x => x.id), ['B', 'B1', 'B2', 'A', 'C'])
  assert.equal(shiftBlockSubtree(blocks, 4, -1), true)
  assert.deepEqual(blocks.map(x => x.id), ['B', 'B1', 'B2', 'C', 'A'])
  assert.equal(shiftBlockSubtree(blocks, 3, -1), true)
  assert.deepEqual(blocks.map(x => x.id), ['C', 'B', 'B1', 'B2', 'A'])
  // Cannot jump across different column sides
  const cols: any[] = [
    { id: 'L', depth: 0, columns: 'g1', side: 0 },
    { id: 'R', depth: 0, columns: 'g1', side: 1 },
  ]
  assert.equal(shiftBlockSubtree(cols, 0, 1), false)
  assert.equal(shiftBlockSubtree(cols, 1, -1), false)
})

test('Iter 1 (Wave 8): canMergeBlocks blocks cross-column & code/rich merges; normalizeColumnGroups unwraps 1-column remnants', () => {
  const rich = ['text', 'h1', 'bullet', 'code']
  assert.equal(canMergeBlocks({ type: 'text', columns: 'g', side: 0 }, { type: 'text', columns: 'g', side: 1 }, rich), false)
  assert.equal(canMergeBlocks({ type: 'text', columns: 'g', side: 0 }, { type: 'text', columns: 'g', side: 0 }, rich), true)
  assert.equal(canMergeBlocks({ type: 'code' }, { type: 'text' }, rich), false)
  assert.equal(canMergeBlocks({ type: 'code' }, { type: 'code' }, rich), true)

  const blocks: any[] = [
    { id: 'a', columns: 'g1', side: 0, columnRatio: 50 },
    { id: 'b', columns: 'g2', side: 0 },
    { id: 'c', columns: 'g2', side: 2 },
  ]
  normalizeColumnGroups(blocks)
  assert.equal(blocks[0].columns, undefined)
  assert.equal(blocks[0].side, undefined)
  assert.equal(blocks[1].columns, 'g2')
  assert.equal(blocks[1].side, 0)
  assert.equal(blocks[2].side, 1)
})

test('Iter 1 (Wave 8): splicePastedBlocks preserves text before divider/table/code and after table/divider', () => {
  const rich = ['text', 'h1', 'bullet', 'code']
  const target = { id: 'b0', type: 'text', html: '', depth: 1, columns: 'g1', side: 1 }
  const parsed = [
    { id: 'p1', type: 'divider', html: '', depth: 0 },
    { id: 'p2', type: 'table', cells: [['A']], html: '', depth: 0 },
  ]
  const out = splicePastedBlocks(target, 'Hello ', ' world', parsed, rich)
  assert.equal(out.length, 4)
  assert.equal(out[0].id, 'b0')
  assert.equal(out[0].html, 'Hello ')
  assert.equal(out[0].depth, 1)
  assert.equal(out[1].type, 'divider')
  assert.equal(out[2].type, 'table')
  assert.equal(out[3].type, 'text')
  assert.equal(out[3].html, ' world')
  assert.equal(out[3].columns, 'g1')
  assert.equal(out[3].side, 1)
})

test('Iter 3 (Wave 10): applyMultiDelta preserves per-row items on bulk edit & reorderList is safe on self-drop', () => {
  // Bulk add TagC onto rows with different existing tags
  assert.deepEqual(applyMultiDelta(['TagA'], ['TagC'], []), ['TagA', 'TagC'])
  assert.deepEqual(applyMultiDelta(['TagB'], ['TagC'], []), ['TagB', 'TagC'])
  // Deduplicates primitives and file objects by asset/url
  assert.deepEqual(applyMultiDelta(['TagA'], ['TagA', 'TagC'], []), ['TagA', 'TagC'])
  assert.deepEqual(
    applyMultiDelta([{ asset: 'a1', name: '1.png' }], [{ asset: 'a1', name: '1.png' }, { asset: 'a2', name: '2.png' }], []),
    [{ asset: 'a1', name: '1.png' }, { asset: 'a2', name: '2.png' }],
  )
  // Bulk remove preserves unrelated tags
  assert.deepEqual(applyMultiDelta(['TagA', 'TagB'], [], ['TagA']), ['TagB'])

  // Option reorder self-drop must be a no-op (previously moved A to index -1)
  const opts = [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]
  assert.equal(reorderList(opts, opts[0], opts[0]), false)
  assert.deepEqual(opts.map(o => o.name), ['A', 'B', 'C', 'D'])
  assert.equal(reorderList(opts, opts[2], opts[0]), true)
  assert.deepEqual(opts.map(o => o.name), ['C', 'A', 'B', 'D'])
})

test('Iter 4 (Wave 11): movePage forbids nesting into full-page databases & pageSearchText strips table HTML and indexes bookmarks', () => {
  const doc = validateDoc(exampleWorkspace())
  const dbPage = newPage('Full DB', null, { database: true })
  doc.pages[dbPage.id] = dbPage
  dbPage.blocks = [createDB(doc, dbPage, 'Full DB')]
  const note = newPage('My Note', null)
  doc.pages[note.id] = note

  assert.equal(movePage(doc, note, dbPage.id, null), false)
  assert.equal(note.parent, null)
  assert.equal(dbPage.blocks.length, 1)

  note.blocks = [
    { id: 'b1', type: 'text', html: 'R&amp;D &lt;team&gt;' },
    { id: 'b2', type: 'table', cells: [['<b>BoldCell</b>', '<a href="https://hidden.example">LinkLabel</a>']], widths: [120, 120] },
    { id: 'b3', type: 'bookmark', name: 'Notion API Docs', url: 'https://developers.notion.com' },
  ]
  const txt = pageSearchText(doc, note)
  assert.match(txt, /R&D <team>/)
  assert.match(txt, /BoldCell/)
  assert.match(txt, /LinkLabel/)
  assert.doesNotMatch(txt, /<b>|<a href/)
  assert.match(txt, /Notion API Docs/)
  assert.match(txt, /developers\.notion\.com/)
})

test('Iter 5: normalizeDateText, parseCell date/time/range & parsePersonCell', () => {
  const doc = workspace()
  assert.equal(normalizeDateText('2026年12月25日 9:05'), '2026-12-25T09:05')
  assert.equal(normalizeDateText('2026年1月2日 → 2026年1月5日'), '2026-01-02 → 2026-01-05')
  assert.equal(inferType(['2026年12月25日 14:30', '2026年12月26日']), 'date')
  assert.equal(parseCell(doc, { type: 'date' }, '2026-12-25 14:30'), '2026-12-25T14:30')
  assert.equal(parseCell(doc, { type: 'date' }, '2026/1/5 9:05'), '2026-01-05T09:05')
  assert.equal(parseCell(doc, { type: 'date' }, '2026年12月25日 14:30'), '2026-12-25T14:30')
  assert.deepEqual(parseCell(doc, { type: 'date' }, '2026年12月25日 → 2026年12月28日'), { start: '2026-12-25', end: '2026-12-28' })
  assert.equal(parseCell(doc, { type: 'date' }, '2026-02-31'), '')

  const people = [
    { id: 'u1', name: '王宁', email: 'wn@example.com', role: 'owner' },
    { id: 'u2', name: 'Alice', email: 'alice@example.com', role: 'member' },
    { id: 'anon', name: 'Guest', email: '', role: 'anonymous' },
  ]
  assert.deepEqual(parsePersonCell('王宁，alice@example.com, Guest, 王宁', people), ['u1', 'u2'])
  assert.deepEqual(parseCell(doc, { type: 'person' }, 'Alice, u1', { people }), ['u2', 'u1'])
})

test('Iter 6: mergeChanges reports conflicts on opposite concurrent block reorders and preserves one-sided reorder', () => {
  const base = workspace()
  const p = newPage('Page', null)
  const b1 = { id: 'b1', type: 'text', html: 'A' }
  const b2 = { id: 'b2', type: 'text', html: 'B' }
  const b3 = { id: 'b3', type: 'text', html: 'C' }
  p.blocks = [b1, b2, b3]
  base.pages[p.id] = p

  const mine = clone(base)
  mine.pages[p.id].blocks = [b2, b1, b3]
  const theirs = clone(base)
  theirs.pages[p.id].blocks = [b3, b2, b1]
  const conflicting = mergeChanges(base, mine, theirs)
  assert.ok(conflicting.conflicts.some(c => c.endsWith('.blocks')))

  // One-sided reorder + concurrent append on the other side stays conflict-free
  const onlyRemoteReorder = clone(base)
  onlyRemoteReorder.pages[p.id].blocks = [b2, b1, b3]
  const localAppend = clone(base)
  localAppend.pages[p.id].blocks = [b1, b2, b3, { id: 'b4', type: 'text', html: 'D' }]
  const clean = mergeChanges(base, localAppend, onlyRemoteReorder)
  assert.deepEqual(clean.conflicts, [])
  assert.deepEqual(clean.doc.pages[p.id].blocks.map(b => b.id), ['b2', 'b1', 'b3', 'b4'])
})
