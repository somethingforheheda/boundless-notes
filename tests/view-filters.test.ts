import test from 'node:test'
import assert from 'node:assert/strict'
import {exampleWorkspace} from '../public/seed.js'
import {col,column,insertColumn,query,seedForView,validateDoc,visibleCols} from '../public/model.js'
import {attachFilters,choiceFilter,choiceValues,filteredView,filterKey,filterState,keepFilters,singleProperty} from '../public/view-filters.js'

function fixture(){
  const doc=exampleWorkspace()
  const p=doc.pages.desk,b=p.blocks.find(x=>x.type==='database')
  const db=doc.dbs[b.db],v=b.views[0]
  const ctx: any={db,p,b,v}
  const status=column(db,'status')
  const rows=()=>query(doc,db,filteredView(ctx))
  return {doc,p,db,b,v,ctx,status,rows}
}
test('a personal filter edits a predicate without renaming, duplicating or writing a linked view',()=>{
  const {doc,p,db,b,v,ctx,status,rows}=fixture()
  const before=structuredClone(doc)
  attachFilters(ctx,'reader')
  assert.equal(v.layout,'list')
  assert.equal(v.name,'进行中')
  assert.ok(rows().length&&rows().every(p=>p.props.status==='进行中'))
  keepFilters(ctx,{filters:[choiceFilter(status,'eq',['未开始'])]})
  assert.equal(filteredView(ctx).filters.length,1)
  assert.equal(rows().length,3)
  assert.ok(rows().every(p=>p.props.status==='未开始'))
  assert.equal(seedForView(doc,db,filteredView(ctx)).status,'未开始')
  assert.deepEqual(before,doc)
  const reload: any={p,b,db,v}
  attachFilters(reload,'reader')
  assert.deepEqual(filteredView(reload).filters,filteredView(ctx).filters)
  for(const next of [{...reload,b:{...b,id:'elsewhere'}},{...reload,v:{...v,id:'different'}},{...reload,p:{...p,id:'another'}}]){
    attachFilters(next,'reader')
    assert.notEqual(filterKey(next),filterKey(ctx))
    assert.equal(next.personalFilters,null)
  }
  attachFilters(reload,'other')
  assert.equal(reload.personalFilters,null)
  attachFilters(reload,'')
  assert.equal(reload.personalFilters,null)
  keepFilters(ctx,null)
  assert.equal(filteredView(ctx),v)
  assert.deepEqual(before,doc)
})
test('multiple checked choices are one OR condition, exclusions use AND; advanced groups stay advanced',()=>{
  const {doc,ctx,status,db,rows}=fixture()
  attachFilters(ctx,'editor')
  const one=choiceFilter(status,'eq',['未开始','已完成','未开始'])
  assert.equal(one.logic,'or')
  assert.equal(singleProperty(db,one),status)
  assert.equal(singleProperty(db,{...one,quick:false}),null)
  assert.equal(singleProperty(db,{...one,logic:'and'}),null)
  assert.deepEqual(choiceValues(one),['未开始','已完成'])
  assert.equal(choiceFilter(status,'eq',[]),null)
  keepFilters(ctx,{filters:[one]})
  assert.equal(rows().length,6)
  assert.ok(rows().every(p=>p.props.status!=='进行中'))
  const other=choiceFilter(column(db,'priority'),'eq',['高'])
  keepFilters(ctx,{filters:[one,other]})
  assert.equal(rows().length,2)
  assert.ok(rows().every(p=>p.props.status!=='进行中'&&p.props.priority==='高'))
  const exclude=choiceFilter(status,'neq',['未开始','已完成'])
  assert.equal(exclude.logic,'and')
  keepFilters(ctx,{filters:[exclude]})
  assert.equal(rows().length,3)
  assert.ok(rows().every(p=>p.props.status==='进行中'))
  keepFilters(ctx,{filters:[]})
  assert.equal(rows().length,db.order.length)
  Object.assign(ctx.v,{filters:[one,other]})
  assert.equal(validateDoc(doc),doc)
  assert.equal(filterState(ctx.v).filters.length,2)
})
test('stale changes are discarded after a shared edit, revocation or a removed option',()=>{
  for(const mode of ['shared','lock','removed']){
    const {ctx,status,v}=fixture()
    attachFilters(ctx,'editor')
    keepFilters(ctx,{filters:[choiceFilter(status,'eq',['未开始'])]})
    assert.ok(ctx.personalFilters)
    if(mode==='shared')v.filters=[choiceFilter(status,'eq',['已完成'])]
    if(mode==='lock')ctx.configLocked=true
    if(mode==='removed')status.options=status.options.filter(o=>o.name!=='未开始')
    attachFilters(ctx,'editor')
    assert.equal(ctx.personalFilters,null)
    ctx.configLocked=false
    attachFilters(ctx,'editor')
    assert.equal(ctx.personalFilters,null)
  }
})
test('left and right insert follow visible column identity after reordering and hiding',()=>{
  const {doc,ctx,db,v}=fixture()
  const baseline=query(doc,db,v).map(p=>p.id)
  v.layout='table'
  v.columnOrder=['when','title','priority']
  const before=col('text','before'),after=col('number','after')
  insertColumn(doc,db,before,'title',false)
  insertColumn(doc,db,after,'title',true)
  assert.deepEqual(visibleCols(db,v).map(c=>c.id),['when',before.id,'title',after.id,'priority'])
  assert.ok(v.hidden.includes('status'))
  assert.equal(v.columnOrder.length,new Set(v.columnOrder).size)
  assert.deepEqual(query(doc,db,ctx.v).map(p=>p.id),baseline)
  assert.equal(v.name,'进行中')
  assert.equal(validateDoc(doc),doc)
})

test('a sort and status share one local draft and never change the source until explicitly saved',()=>{
  const {doc,db,ctx,status,v}=fixture()
  const initial=structuredClone(v)
  attachFilters(ctx,'viewer')
  keepFilters(ctx,{filters:[choiceFilter(status,'eq',['未开始'])]})
  keepFilters(ctx,{sorts:[{col:'priority',desc:true}]})
  const restored={...ctx}
  attachFilters(restored,'viewer')
  const effective=filteredView(restored)
  assert.equal(effective.filters.length,1)
  assert.equal(effective.filters[0].value,'未开始')
  assert.deepEqual(effective.sorts,[{col:'priority',desc:true}])
  const expected=query(doc,db,{...v,...effective,sorts:[]}).map(p=>p.props.status)
  assert.deepEqual(query(doc,db,effective).map(p=>p.props.status),expected)
  assert.deepEqual(v,initial)
  keepFilters(restored,null)
  assert.equal(filteredView(restored),v)
})

test('person choice filters support multi-member contains/excludes and singleProperty recognition',()=>{
  const doc=validateDoc(exampleWorkspace())
  const db: any=Object.values(doc.dbs)[0]
  const personCol={id:'assignee',type:'person',name:'负责人'}
  db.columns.push(personCol)
  const rows=db.order.map(id=>doc.pages[id]).filter(p=>p&&!p.trash)
  rows.forEach((p,i)=>{p.props.assignee=i===0?['u1']:i===1?['u2']:['u1','u3']})
  const v={id:'vp',name:'人员视图',layout:'table',filters:[],sorts:[],hidden:[],widths:{},wrap:{},calc:{}}

  const inc=choiceFilter(personCol,'contains',['u1','u2'])
  assert.equal(singleProperty(db,inc),personCol)
  assert.deepEqual(choiceValues(inc),['u1','u2'])
  const matched=query(doc,db,{...v,filters:[inc]})
  assert.equal(matched.length,rows.length)

  const exc=choiceFilter(personCol,'excludes',['u1'])
  assert.equal(singleProperty(db,exc),personCol)
  const excluded=query(doc,db,{...v,filters:[exc]})
  assert.deepEqual(excluded.map(p=>p.id),[rows[1].id])
})

test('seedForView preserves person filter values and person group keys instead of clearing them',()=>{
  const doc=validateDoc(exampleWorkspace())
  const db: any=Object.values(doc.dbs)[0]
  const personCol={id:'owner_col',type:'person',name:'负责人'}
  db.columns.push(personCol)
  const v={id:'vp2',name:'人员看板',layout:'board',group:'owner_col',filters:[choiceFilter(personCol,'contains',['u_alice'])],sorts:[],hidden:[],widths:{},wrap:{},calc:{}}
  assert.deepEqual(seedForView(doc,db,v),{owner_col:['u_alice']})
  assert.deepEqual(seedForView(doc,db,v,'u_bob'),{owner_col:['u_bob']})
  assert.deepEqual(seedForView(doc,db,v,''),{owner_col:[]})
})
