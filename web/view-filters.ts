// Simple choice filters are stored as ordinary predicates. Multiple options on
// the same property match *any* selected value; an exclusion must reject *all*.
// Existing advanced groups keep their own logic, even on the same property.
import {activeFilters,clone,column,same,tagTypes} from './model.js'

const includes = ['eq','contains']
const excludes = ['neq','excludes']

export function choiceFilter(c,op,values){
  const rules=[...new Set(values)].map(value=>({col:c.id,op,value}))
  if(!rules.length)return null
  if(rules.length===1)return rules[0]
  return {quick:true,logic:excludes.includes(op)?'and':'or',filters:rules}
}

export function singleProperty(db,rule){
  if(!rule)return null
  if(!rule.filters)return column(db,rule.col)||null
  const first=rule.filters[0]
  if(!rule.quick||!first||!rule.filters.every(r=>!r.filters&&r.col===first.col&&r.op===first.op))return null
  const c=column(db,first.col)
  if(!c||(!tagTypes.includes(c.type)&&c.type!=='person'))return null
  if(rule.logic==='or'?!includes.includes(first.op):!excludes.includes(first.op))return null
  return c
}
export function choiceValues(rule){
  return (rule.filters||[rule]).map(r=>r.value).filter(v=>v!==null&&v!==undefined&&v!=='')
}

export function filterState(view){
  const filters=activeFilters(view.filters)
  return {filters,logic:filters.length>1&&view.logic==='or'?'or':'and',sorts:view.sorts||[]}
}

// All normal commands keep the real view object. Querying rows and creating
// rows use the effective filters without mutating the shared database page.
export function filteredView(ctx){
  return ctx.personalFilters?{...ctx.v,...ctx.personalFilters}:ctx.v
}
export function filterKey(ctx){
  return JSON.stringify([ctx.filterUser||'',ctx.p.id,ctx.db.id,ctx.b.id,ctx.v.id])
}

function valid(db,rules,depth=0){
  return depth<=3&&Array.isArray(rules)&&rules.every(f=>{
    if(!f||typeof f!=='object')return false
    if(f.filters)return valid(db,f.filters,depth+1)
    const c=column(db,f.col)
    if(!c||typeof f.op!=='string')return false
    if(tagTypes.includes(c.type)&&f.value&&[...includes,...excludes].includes(f.op))
      return c.options.some(opt=>opt.name===f.value)
    return true
  })
}

// A temporary filter is specific to an authenticated user, this tab, this
// database block and this view. Nothing is written to notes by a personal edit.
// Discard stale drafts after a shared change, a schema change or loss of access.
const local=new Map()
const draftKey=ctx=>'boundless:filters:1:'+filterKey(ctx)
function load(key){
  if(local.has(key))return local.get(key)
  try{return JSON.parse(sessionStorage.getItem(key))}catch{return null}
}
function store(key,draft){
  if(draft)local.set(key,draft)
  else local.delete(key)
  try{
    if(draft)sessionStorage.setItem(key,JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  }catch{ /* Memory remains available when storage is disabled. */ }
}
export function attachFilters(ctx,user){
  ctx.filterUser=user||''
  ctx.personalFilters=null
  if(!user)return
  const key=draftKey(ctx),draft=load(key)
  if(!draft)return
  if(ctx.configLocked||!same(draft.base,filterState(ctx.v))||!valid(ctx.db,draft.state?.filters)||
     !Array.isArray(draft.state.sorts)||draft.state.sorts.some(s=>!s||!column(ctx.db,s.col))){
    store(key,null)
    return
  }
  ctx.personalFilters=clone(draft.state)
}
export function keepFilters(ctx,proposed){
  if(!ctx.filterUser||ctx.configLocked)return
  const base=filterState(ctx.v)
  const state=proposed&&filterState({...filteredView(ctx),...proposed})
  ctx.personalFilters=state&&!same(state,base)?clone(state):null
  store(draftKey(ctx),ctx.personalFilters?{base,state:ctx.personalFilters}:null)
}
