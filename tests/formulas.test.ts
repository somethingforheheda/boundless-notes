import test from 'node:test'
import assert from 'node:assert/strict'
import {compileFormula} from '../public/formula.js'
import {col,workspace,newPage,createDB,row,cell,trashPage,stringify} from '../public/model.js'

const evaluate=expr=>compileFormula(expr)(key=>({整数:5,列表:[1,6,3],text:'abc'})[key],'current-id')

test('lexical bindings, lazy evaluation and nested list iteration',()=>{
  assert.equal(evaluate('let(a, 2, let(a, 5, a) + a)'),7)
  assert.equal(evaluate('lets(a, 整数, b, a*2, a+b)'),15)
  assert.deepEqual(evaluate('列表.map(current + index).filter(current > 1).sort()'),[5,7])
  assert.equal(evaluate('列表.find(current > 2)'),6)
  assert.equal(evaluate('列表.findIndex(current == 3)'),2)
  assert.deepEqual(evaluate('[[1,2],[3,4]].map(current.map(current*2)).flat().reverse()'),[8,6,4,2])
  assert.equal(evaluate('if(列表.every(current>0) and 列表.some(current==1), 1, 0)'),1)
  assert.equal(evaluate('ifs(false, 1 / 0, true, "OK", 1 / 0)'),'OK')
  assert.equal(evaluate('or(true, 1/0)'),true)
  assert.equal(evaluate('and(false, 1/0)'),false)
  assert.equal(evaluate('id()'),'current-id')
  assert.equal(evaluate('let(列表, 23, prop("列表").first() + 列表)'),24)
  assert.equal(evaluate('median([5,4,2,1])'),3)
  assert.equal(evaluate('round(pi() * 2 ^ 2, 2)'),12.57)
  assert.equal(evaluate('repeat("✓", 3)'), '✓✓✓')
  assert.equal(evaluate('formatNumber(2345.6,"usd",2)'),'$2,345.60')
})

test('calendar dates are local, end-of-month arithmetic clamps and handles leap days',()=>{
  assert.equal(evaluate('dateAdd("2024-01-31",1,"months")'),'2024-02-29')
  assert.equal(evaluate('dateSubtract("2024-02-29",1,"years")'),'2023-02-28')
  assert.equal(evaluate('dateAdd("2026-10-01",1,"quarters")'),'2027-01-01')
  assert.equal(evaluate('dateBetween("2026-04-01","2026-01-02","months")'),2)
  assert.equal(evaluate('dateBetween("2026-04-01","2026-01-01","quarters")'),1)
  assert.equal(evaluate('dateRange("2026-01-21","2026-03-09").dateEnd()'),'2026-03-09')
  assert.equal(evaluate('formatDate("2026-12-01", "YYYY年M月D日 HH:mm")'),'2026年12月1日 00:00')
  assert.equal(evaluate('week("2021-01-01")'),53)
  assert.equal(evaluate('day("2021-01-03")'),7)
  assert.equal(evaluate('dateBetween("2026-03-09","2026-03-08","days")'),1)
})

test('computed columns traverse relations and exclude discarded records',()=>{
  const doc=workspace(),parent=newPage('A')
  doc.pages[parent.id]=parent
  const one=doc.dbs[createDB(doc,parent,'One',[col('title'),col('number','数量',100,{id:'n'}),col('check','完成',100,{id:'done'})]).db]
  const a=row(doc,one,'笔记 A',{n:3,done:true}),b=row(doc,one,'笔记 B',{n:5})
  const two=doc.dbs[createDB(doc,parent,'Two',[col('title'),col('relation','清单',140,{id:'r',target:one.id}),col('date','时间',100,{id:'t'})]).db]
  const group=row(doc,two,'汇总',{r:[a.id,b.id],t:{start:'2026-11-30',end:'2026-12-05'}})
  const run=formula=>cell(doc,group,col('formula','公式',120,{formula}))
  assert.equal(run('清单.map(current.prop("数量")).sum()'),8)
  assert.equal(run('清单.filter(!current.prop("完成")).map(current.prop("数量")).sum()'),5)
  assert.equal(run('id(prop("清单").first())'),a.id)
  assert.equal(run('清单.join("、")'),'笔记 A、笔记 B')
  assert.equal(stringify(run('清单.first()')),'笔记 A')
  assert.equal(run('dateBetween(时间.dateEnd(), 时间.dateStart(), "days")'),5)
  trashPage(doc,b)
  assert.equal(run('清单.map(current.prop("数量")).sum()'),3)
})

test('expression size, nested work and unsupported access are bounded',()=>{
  assert.throws(()=>evaluate('let(1, "x", 1)'))
  assert.throws(()=>evaluate('repeat("x", 99999999)'))
  assert.throws(()=>evaluate('text.prop("数量")'))
  assert.throws(()=>evaluate('列表.map(current.constructor())'))
  assert.throws(()=>evaluate('1e9999'))
  assert.throws(()=>evaluate('lets(a,repeat("x",200).split(""),a.map(a.map(1)))'))
})
