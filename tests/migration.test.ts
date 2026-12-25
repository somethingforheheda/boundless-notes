import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readZip,writeZip,directoryFiles} from '../public/archive.js'
import {resolveLink,relativePath,prepareMigration,saveMigration,exportEntries} from '../public/migration.js'
import {block,display,delimited,pages,validateDoc,importedCaption,workspace,newPage,createDB,col,row} from '../public/model.js'

const parse=text=>text.split('\n').map(line=>block('text',line))
const path='收集 '+ 'a'.repeat(32)
const table=path+'/文章 '+ 'b'.repeat(32)
const note=table+'/一页 '+ 'c'.repeat(32)
const binary=new Uint8Array([0,13,10,137,254,0,5])
const files=[
  {path:path+'.md',data:'# 收集\n\n内容 **强调**\n\n[文章]('+relativePath(path+'.md',table+'.csv')+')\n\n![封面]('+relativePath(path+'.md',path+'/图.png')+')'},
  {path:table+'.csv',data:'名称,状态\n一页,已读'},
  {path:table+'_all.csv',data:'名称,状态,用时,标签,图片\n一页,已读,1.5,"产品,设计",图.png\n二页,待阅,0,教程,'},
  {path:note+'.md',data:'# 一页\n\n读后感\n\n[回到收集]('+relativePath(note+'.md',path+'.md')+')\n\n[视频](clip.mp4)'},
  {path:path+'/图.png',data:new Blob([binary])},
  {path:table+'/clip.mp4',data:new Blob([binary])},
  {path:'unused.bin',data:'not referenced'},
  {path:'__MACOSX/._test.md',data:'metadata'}
]
const getPlan=async()=>prepareMigration(await readZip(await writeZip(files)),'示例',parse)

test('interoperable ZIP, UTF-8 names and binary checksums',async()=>{
  const pack=await writeZip(files)
  const answer=execFileSync('python3',['-B','-c','import zipfile,sys,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print(len(z.namelist()))'],{input:Buffer.from(await pack.arrayBuffer())})
  assert.equal(Number(answer),files.length)
  const packed=execFileSync('python3',['-B','-c',[
    'import zipfile,sys,io','out=io.BytesIO()',
    'with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED) as z:',
    '    z.writestr("中文 文件.md","测试 "*1000)',
    'sys.stdout.buffer.write(out.getvalue())'].join('\n')])
  const [source]=await readZip(new Blob([packed]))
  assert.equal(source.path,'中文 文件.md')
  assert.equal(await (await source.read()).text(),'测试 '.repeat(1000))
  const altered=new Uint8Array(await pack.arrayBuffer())
  altered[30+new TextEncoder().encode(path+'.md').length]^=1
  await assert.rejects(() =>readZip(new Blob([altered])).then(entries=>entries[0].read()),/校验/)
  await assert.rejects(()=>readZip(pack.slice(0,-5)))
})

test('rejects ambiguous paths, prevents importing external files and supports cancellation',async()=>{
  assert.equal(resolveLink('export/table/row.md','../my%20file.png'),'export/my file.png')
  assert.equal(resolveLink('row.md','../outside.dat'),'')
  assert.equal(resolveLink('row.md','https://site.example/data.tsv'),'')
  assert.equal(resolveLink('row.md','%2e%2e/x'),'')
  await assert.rejects(()=>writeZip([{path:'../file',data:'bad'}]))
  await assert.rejects(()=>writeZip([...files,files[0]]))
  const ac=new AbortController()
  ac.abort()
  await assert.rejects(()=>writeZip(files,null,ac.signal),{name:'AbortError'})
  const [src]=await readZip(await writeZip(files))
  await assert.rejects(()=>src.read(ac.signal),{name:'AbortError'})
  const actual=new File(['# Hello'],'Note.md')
  Object.defineProperty(actual,'webkitRelativePath',{value:'Package/Note.md'})
  const plan=await prepareMigration(directoryFiles([actual]),'demo',parse)
  assert.equal(plan.notes,1)
  assert.equal(plan.root.blocks.length,1)
})

test('Notion-style Markdown and CSV tree joins row pages and only uploads referenced assets',async()=>{
  const plan=await getPlan()
  const {doc,root}=plan
  assert.equal(plan.tables,1)
  assert.equal(plan.rows,2)
  assert.equal(plan.notes,2)
  assert.equal(plan.media.length,2)
  assert.equal(plan.unresolved,0)
  const page=doc.pages[root.blocks[0].page]
  const database=doc.pages[page.blocks.find(b=>b.type==='page').page]
  const db=doc.dbs[database.blocks[0].db]
  const row=doc.pages[db.order[0]]
  assert.equal(page.title,'收集')
  assert.equal(database.title,'文章')
  assert.equal(row.parent,database.id)
  assert.equal(row.title,'一页')
  assert.equal(row.blocks[0].html,'读后感')
  assert.equal(row.blocks[1].page,page.id)
  assert.equal(row.blocks[2].type,'video')
  assert.equal(row.props[db.columns[2].id],1.5)
  assert.deepEqual(row.props[db.columns[3].id],['产品','设计'])
  assert.equal(row.props[db.columns[4].id][0].name,'图.png')
  let writes=0
  await saveMigration(plan,{upload:async f=>{
    assert.deepEqual(new Uint8Array(await f.arrayBuffer()),binary)
    return {asset:'assetkey000'+(++writes)}
  }})
  assert.equal(writes,2)
  assert.equal(row.props[db.columns[4].id][0].asset,page.blocks.find(b=>b.type==='image').media.asset)
  validateDoc(doc)
})

test('readable workspace exports contain Markdown, CSV and exactly one copy of each referenced file',async()=>{
  const plan=await getPlan()
  let serial=0
  await saveMigration(plan,{upload:async f=>({asset:'filekey00000'+(++serial)})})
  const render=(p,opts)=>['# '+p.title,...p.blocks.map(b=>b.media?'!['+b.media.name+']('+opts.media(b.media)+')':b.html)].join('\n')
  const entries=exportEntries(plan.doc,pages(plan.doc),render,display,delimited,async()=>new Blob([binary]))
  assert.equal(entries.filter(e=>e.path.endsWith('.csv')).length,1)
  assert.equal(entries.filter(e=>e.path.startsWith('assets/')).length,2)
  const next=await prepareMigration(await readZip(await writeZip(entries)),'copy',parse)
  assert.equal(next.tables,1)
  assert.equal(next.rows,2)
  assert.equal(next.media.length,2)
  assert.equal(next.unresolved,0)
  validateDoc(next.doc)
})

const mainId='1'.repeat(32), subId='2'.repeat(32), sourceId='3'.repeat(32), aliasId='4'.repeat(32)
const index='工作区 '+mainId+'.md', topic='工作区/资料 '+subId+'.md'
const dbPath='工作区/资料/收藏 '+sourceId, linked='工作区/资料/无标题 '+aliasId+'.csv'
const article='工作区/资料/收藏/阅读 '+ '5'.repeat(32)+'.md'
const fixture=[
  {path:index,data:'# 工作区\n\n<aside>\n🧭\n\n简介\n</aside>\n\n[资料]('+relativePath(index,topic)+')\n\n其他'},
  {path:topic,data:'# 资料\n\n[收藏]('+relativePath(topic,dbPath+'.csv')+')\n\n[另一个视图]('+relativePath(topic,linked)+')'},
  {path:dbPath+'.csv',data:'标题,类型\n阅读,文章'},
  {path:dbPath+'_all.csv',data:'标题,类型,日期\n阅读,文章,2026年2月1日\n待办,任务,2026年2月2日'},
  {path:linked,data:'标题,类型\n阅读,文章'},
  {path:article,data:'# 阅读\n\n类型: 文章\n日期: 2026年2月1日\n\n第一行\n第二行'}
]
const stage=async entries=>prepareMigration(await readZip(await writeZip(entries)),'外层',parse)
test('Notion duplicate figure captions keep the original paragraph, not a second generated label',async()=>{
  const entries=[{path:index,data:'# 图集\n\n![案例图 1](a.webp)\n\n案例图 1\n\n![image.png](image%201.png)\n\n正文\n\n[视频](clip.mp4)\n\n视频'},
    ...['a.webp','image 1.png','clip.mp4'].map(path=>({path,data:'data'}))]
  const {doc}=await stage(entries)
  const page=Object.values<any>(doc.pages).find(p=>p.title==='图集')
  assert.deepEqual(page.blocks.map(b=>b.caption??b.html),['','案例图 1','','正文','','视频'])
  assert.equal(page.blocks[1].mediaCaption,true)
  assert.equal(page.blocks[3].mediaCaption,undefined)
  assert.equal(page.blocks[0].alt,'案例图 1')
  const legacy={...page.blocks[0],caption:'案例图 1'}
  assert.equal(importedCaption(legacy,page.blocks[1]),'paragraph')
  assert.equal(importedCaption({...legacy,alt:'other'},page.blocks[1]),'')
  assert.equal(importedCaption(legacy,block('text','不同正文')),'')
})
test('Notion ID-free folders join record bodies and open a single real homepage',async()=>{
  const {doc,root,rows,tables,unresolved}=await stage(fixture)
  assert.equal(root.title,'工作区')
  assert.equal(root.parent,null)
  assert.equal(root.blocks[0].emoji,'🧭')
  assert.equal(root.blocks[0].html,'简介')
  assert.equal(tables,1)
  assert.equal(rows,2)
  assert.equal(unresolved,0)
  const sub=doc.pages[root.blocks[1].page]
  assert.equal(sub.title,'资料')
  const db=Object.values<any>(doc.dbs)[0]
  assert.equal(doc.pages[db.page].parent,sub.id)
  assert.equal(sub.blocks[1].db,db.id)
  const record=doc.pages[db.order[0]]
  assert.equal(record.blocks[0].html,'第一行<br>第二行')
  assert.equal(record.props[db.columns[2].id],'2026-02-01')
})
test('layout metadata restores cover, inline data, view settings and independent row order',async()=>{
  const layout={format:'inkstone-layout-v1',pages:{
    [mainId]:{icon:'🧭',full:true,cover:'photo.jpg',columns:[{start:1,split:2,end:3,ratio:55}],callouts:['blue']},
    [sourceId]:{inline:true,recordOrder:['待办','阅读'],schema:{类型:{type:'select',options:[{name:'文章',color:'purple'}]}},
      views:[{type:'table',name:'主页',displayProperties:['标题','类型'],columnWidths:{标题:305},sorts:[{property:'日期',direction:'descending'}]}]},
    [aliasId]:{source:sourceId,inline:true,views:[{type:'table',name:'另一个视图',advancedFilter:{filters:[{property:'类型',operator:'enum_is',value:{value:'文章'}}]}}]}
  }}
  const {doc,root,media}=await stage([...fixture,{path:'inkstone-layout.json',data:JSON.stringify(layout)},{path:'photo.jpg',data:'img'}])
  assert.equal(root.cover,media[0].media)
  assert.equal(root.blocks[0].color,'blue')
  assert.equal(root.blocks[1].columnRatio,55)
  assert.equal(root.blocks[2].side,1)
  const sub=doc.pages[root.blocks[1].page]
  const db=Object.values<any>(doc.dbs)[0]
  assert.equal(db.page,sub.id)
  assert.equal(sub.blocks[0].views[0].widths.title,305)
  assert.equal(sub.blocks[0].views[0].hidden.length,1)
  assert.equal(sub.blocks[1].views[0].filters[0].op,'eq')
  assert.equal(db.columns[1].options[0].color,'purple')
  assert.equal(doc.pages[db.order[0]].title,'待办')
  for(const p of Object.values<any>(doc.pages))if(p.parent)assert.ok(doc.pages[p.parent])
})
test('different CSV data and ambiguous short folders stay separate',async()=>{
  const changed=fixture.map(f=>f.path===linked?{...f,data:'标题,类型\n阅读,其他'}:f)
  const plan=await stage([...changed,{path:'工作区/资料 '+'6'.repeat(32)+'.md',data:'# 资料'}])
  assert.equal(plan.tables,2)
  assert.equal(plan.rows,3)
  assert.equal(Object.values<any>(plan.doc.pages).filter(p=>p.title==='资料').length,2)
})


test('Iter 5: Chinese datetime/range CSV columns infer as date and subset exportEntries skips unexported DBs & stale order IDs', async () => {
  const plan = await stage([
    {
      path: '工作区/任务 ' + '9'.repeat(32) + '.csv',
      data: '名称,截止时间,排期\n任务1,2026年12月25日 14:30,2026年12月25日 → 2026年12月28日\n任务2,2026年12月26日 9:05,2026年12月27日 → 2026年12月30日'
    }
  ])
  const db = Object.values<any>(plan.doc.dbs)[0]
  assert.deepEqual(db.columns.map(c => c.type), ['title', 'date', 'date'])
  const r1 = plan.doc.pages[db.order[0]]
  const r2 = plan.doc.pages[db.order[1]]
  assert.equal(r1.props[db.columns[1].id], '2026-12-25T14:30')
  assert.deepEqual(r1.props[db.columns[2].id], { start: '2026-12-25', end: '2026-12-28' })
  assert.equal(r2.props[db.columns[1].id], '2026-12-26T09:05')

  const doc = workspace()
  const p1 = newPage('Solo Note', null)
  const dbPage = newPage('External DB', null, { database: true })
  doc.pages[p1.id] = p1
  doc.pages[dbPage.id] = dbPage
  const dbBlock = createDB(doc, dbPage, 'Tasks', [col('title', 'Name'), col('file', 'Files')])
  dbPage.blocks = [dbBlock]
  const dbObj = doc.dbs[dbBlock.db]
  const rec = row(doc, dbObj, 'Row 1')
  dbObj.order.push('stale_missing_id')
  let dbLink = 'unset'
  const subset = exportEntries(doc, [p1], (_p, opts) => { dbLink = opts.database(dbObj); return '# solo' }, display, delimited, () => null)
  assert.equal(subset.length, 1)
  assert.equal(dbLink, '')

  const fakeGhost = { id: 'stale_missing_id', trash: false, title: 'ghost', blocks: [], props: {} }
  const full = exportEntries(doc, [dbPage, rec, fakeGhost], () => '# note', display, delimited, () => null)
  const csvEntry = full.find(e => e.path.endsWith('.csv'))
  assert.ok(csvEntry)
  assert.match(String(csvEntry.data), /Row 1/)
})
