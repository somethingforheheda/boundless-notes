import {initMotion,retire,cancelRetired,menuIn,modalIn,bindSheet,reveal} from './motion.js'
import {icon} from './icons.js'
import {clamp,safeURL,colors} from './model.js'
export {icon}
export const $=(selector,root=document)=>root.querySelector(selector)
export const $$=(selector,root=document)=>Array.from(root.querySelectorAll(selector))
let cached={}
try{cached=JSON.parse(localStorage.getItem('inkstone-ui')||'{}')}catch{}
export const pref=Object.assign({theme:'dark',lang:'zh',sidebar:270,collapsed:false,sections:{},open:['desk'],recent:['desk','tasks','jot','weekly','journal','guide','media','howtable'],views:{},width:720},cached)
export const L=(zh,en)=>pref.lang==='zh'||en===undefined?zh:en
export function preferences(){
  try{localStorage.setItem('inkstone-ui',JSON.stringify(pref))}catch{}
  document.documentElement.dataset.theme=pref.theme==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):pref.theme
  document.documentElement.lang=L('zh-CN','en')
  document.documentElement.style.setProperty('--sidebar',clamp(pref.sidebar,204,480)+'px')
  document.documentElement.style.setProperty('--peek',pref.width===720&&!pref.resizedPeek?'clamp(440px,50vw,1300px)':clamp(pref.width,380,1300)+'px')
}
export function h(tag,props,...kids){
  const e=document.createElement(tag)
  if(typeof props==='string') e.className=props
  else if(props)for(const [key,v] of Object.entries(props)){
    if(v===null||v===undefined)continue
    if(key==='style'&&typeof v==='object')Object.assign(e.style,v)
    else if(key==='dataset')Object.assign(e.dataset,v)
    else if(key==='class')e.className=v
    else if(key.startsWith('on')&&typeof v==='function')e.addEventListener(key.slice(2),v)
    else if(key==='ref')v(e)
    else if(['disabled','checked','selected','hidden','readOnly','multiple','autofocus','value','indeterminate','controls','muted','draggable','open'].includes(key))e[key]=v
    else e.setAttribute(key,v)
  }
  append(e,...kids)
  return e
}
export function append(el,...kids){
  for(const k of kids.flat(Infinity))if(k!==undefined&&k!==null&&typeof k!=='boolean')el.append(k instanceof Node?k:String(k))
  return el
}
export const div=(cls,...kids)=>h('div',cls,...kids)
export const span=(cls,...kids)=>h('span',cls,...kids)
export const grow=()=>span('grow')
export const line=()=>h('div','line')
export const label=(text,...children)=>div('menu-label',text,...children)
export const note=t=>div('muted note',t)
export const tip=(txt,shortcut)=>[txt,shortcut].filter(Boolean).join('\n')
export function btn(name,text,fn,cls='btn',tooltip='',size=17){
  const aria=(typeof text==='string'&&text)||tooltip.split('\n')[0]||(!text&&typeof name==='string'?name:null)
  const b=h('button',{type:'button',class:cls,'aria-label':aria,'data-tip':tooltip||null,
    onclick:e=>{if(b.disabled)return;e.stopPropagation();fn?.(e,b)}},
    name?icon(name,size):null,typeof text==='string'&&text?span('truncate',text):text)
  return b
}
export const ib=(name,title,fn,cls='',size=18)=>btn(name,null,fn,'icon-btn '+cls,title,size)
export const item=(name,text,fn,after,extra='')=>{
  const el=btn(name,text,(e,b)=>{if(!extra.includes('keep'))dismiss();fn?.(e,b)},'item '+extra)
  if(after)append(el,grow(),typeof after==='string'?span('meta truncate',after):after)
  return el
}
export function toggle(text,active,fn,name=null){
  const sw=span('switch'+(active?' on':''),span('knob'))
  const b=item(name,text,()=>{active=!active;sw.classList.toggle('on',active);b.setAttribute('aria-checked',active);fn(active)},sw,'keep')
  b.setAttribute('role','switch');b.setAttribute('aria-checked',!!active)
  return b
}
export function input(value,placeholder='',change,opts={}){
  const {onkeydown,oninput,...rest}=opts
  const e=h('input',{class:'input',value:value??'',placeholder,'aria-label':placeholder||null,...rest,
    oninput:event=>{change?.(e.value,event);oninput?.(event)},onkeydown:event=>{if(!event.isComposing)onkeydown?.(event)}})
  return e
}
export function select(options,value,change,cls='input'){
  const el=h('select',{class:cls,onchange:()=>change(el.value)},options.map(x=>{
    const [key,title]=Array.isArray(x)?x:[x,x]
    return h('option',{value:key,selected:String(key)===String(value)},title)
  }))
  return el
}
export function field(title,control){return h('label','field',span('field-title',title),control)}
export function tag(name,color='gray',dot=false){
  const safe=colors.includes(color)?color:'gray'
  return span('tag color-'+safe+(dot?' status':''),dot?span('dot'):null,span('truncate',name))
}
export function pageIcon(p,size=18){
  if(p?.icon)return h('span',{class:'emoji',style:{fontSize:size*.96+'px',width:size+'px',height:size+'px'}},p.icon)
  return icon(p?.database?'table':p?.blocks?.some(b=>b.html||b.type!=='text')?'page':'blank',size)
}
export function checkbox(checked,fn,aria=L('选择','Select'),mixed=false){
  return h('input',{class:'tick',type:'checkbox',checked:!!checked,indeterminate:mixed,'aria-label':aria,onclick:e=>e.stopPropagation(),onchange:e=>fn(e.target.checked,e)})
}
export const stop=e=>{e.preventDefault();e.stopPropagation()}
export function pos(target){
  if(target instanceof Element||target instanceof Range)return target.getBoundingClientRect()
  if(target&&target.clientX!=null)return {top:target.clientY,bottom:target.clientY,left:target.clientX,right:target.clientX,width:0,height:0}
  return target||{top:innerHeight/2,bottom:innerHeight/2,left:innerWidth/2,right:innerWidth/2,width:0,height:0}
}
let onDismiss=null,anchor=null,initialFocus=null
export function dismiss(reason='close'){
  const cb=onDismiss
  onDismiss=null;anchor=null
  if(reason==='replace'||reason==='scroll')$('#pop').replaceChildren()
  else retire($('#pop'),'menu')
  hideTip()
  cb?.(reason)
}
export function pop(target,children,opts={}){
  const r=pos(target)
  const replacing=$('#pop').firstElementChild
  const continuing=replacing&&(replacing.className==='popover '+(opts.cls||'')||replacing.classList.contains('motion-sheet'))
  dismiss('replace');cancelRetired('menu')
  $('#format')?.replaceChildren()
  anchor=target
  const box=div('popover '+(opts.cls||''),children)
  box.setAttribute('role',opts.role||'dialog')
  if(opts.width)box.style.width=opts.width+'px'
  if(opts.sheet)bindSheet(box,dismiss)
  $('#pop').replaceChildren(box)
  onDismiss=opts.close
  const place=()=>{
    const pad=8,b={width:box.offsetWidth,height:box.offsetHeight},gap=opts.gap??5
    let left=opts.align==='right'?r.right-b.width:opts.align==='center'?r.left+(r.width-b.width)/2:r.left
    let top=opts.over?r.top:r.bottom+gap
    if(opts.side){
      left=r.right+gap;top=r.top
      if(left+b.width>innerWidth-pad)left=r.left-b.width-gap
    }else if((opts.above||top+b.height>innerHeight-pad)&&r.top>Math.min(b.height,innerHeight-r.bottom))top=r.top-b.height-gap
    left=clamp(left+(opts.x||0),pad,Math.max(pad,innerWidth-pad-b.width))
    top=clamp(top+(opts.y||0),pad,Math.max(pad,innerHeight-pad-b.height))
    Object.assign(box.style,{left:Math.round(left)+'px',top:Math.round(top)+'px'})
  }
  place()
  if(!continuing)menuIn(box,r)
  if(opts.focus)focusSoon(opts.focus===true?$('input,textarea,[contenteditable]',box):opts.focus,opts.select)
  if(opts.arrows!==false)menuKeys(box,!!opts.active)
  box.reposition=place
  return box
}
export const hasPop=()=>!!$('#pop').firstChild
export function menuKeys(root,active=false){
  const controls=()=>$$('.item:not(:disabled)',root).filter(x=>x.offsetHeight>0)
  if(active)controls()[0]?.classList.add('current')
  root.addEventListener('pointermove',()=>$('.current',root)?.classList.remove('current'),{once:true})
  root.addEventListener('keydown',event=>{
    if(event.isComposing||event.defaultPrevented||event.target.matches('select,textarea,input[type=date],input[type=number]'))return
    if(!['ArrowUp','ArrowDown','Enter'].includes(event.key))return
    const items=controls()
    if(!items.length)return
    const last=$('.current',root)
    if(event.key==='Enter'){
      if(last){stop(event);last.click()}
      return
    }
    stop(event)
    last?.classList.remove('current')
    const idx=items.indexOf(last)
    const current=items[idx===-1?(event.key==='ArrowDown'?0:items.length-1):(idx+(event.key==='ArrowDown'?1:items.length-1))%items.length]
    current.classList.add('current');current.scrollIntoView({block:'nearest'})
  })
}
export const isModal=()=>!!$('#dialog').firstChild
let afterModal=null
export function closeModal(){
  dismiss()
  const cb=afterModal;afterModal=null
  retire($('#dialog'),'modal')
  if(initialFocus?.isConnected)initialFocus.focus({preventScroll:true})
  initialFocus=null
  cb?.()
}
export function modal(children,opts={}){
  if(isModal())closeModal()
  dismiss()
  $('#format')?.replaceChildren()
  initialFocus=document.activeElement
  const box=h('div',{class:'modal '+(opts.cls||''),role:'dialog','aria-modal':'true','aria-label':opts.title||L('工作区','Workspace'),tabindex:-1},children)
  if(opts.width)box.style.width=opts.width+'px'
  const dim=h('div',{class:'dim',onpointerdown:e=>{if(e.target===dim&&!opts.strict)closeModal()}},box)
  cancelRetired('modal')
  if(!opts.strict&&!opts.focus&&!opts.cls&&!box.querySelector('input,textarea'))bindSheet(box,closeModal)
  $('#dialog').replaceChildren(dim)
  modalIn(dim,box)
  afterModal=opts.close
  const dest=opts.focus===false?box:opts.focus||$('input,textarea',box)||box
  focusSoon(dest,opts.select)
  if(opts.arrows)menuKeys(box,opts.active)
  return box
}
export const modalHead=(title)=>div('modal-head',h('h2','',title),grow(),ib('x',L('关闭','Close'),closeModal))
export function confirmAction(title,body,run,ok=L('确认','Confirm'),danger=false){
  const submit=btn(null,ok,()=>{closeModal();run()},danger?'btn danger-fill':'btn primary')
  modal([modalHead(title),div('modal-body',body),div('modal-foot',btn(null,L('取消','Cancel'),closeModal,'btn border'),submit)],{width:410,title,focus:false})
}
export function promptText(title,initial,save,placeholder='',multiline=false){
  const field=multiline?h('textarea',{class:'input',value:initial,rows:5,placeholder}):input(initial,placeholder)
  const go=()=>{const v=field.value;closeModal();save(v)}
  field.addEventListener('keydown',e=>{if(!e.isComposing&&e.key==='Enter'&&(!multiline||e.metaKey||e.ctrlKey)){stop(e);go()}})
  modal([modalHead(title),div('modal-body',field),div('modal-foot',btn(null,L('取消','Cancel'),closeModal,'btn border'),btn(null,L('完成','Done'),go,'btn primary'))],{width:420,title,select:true})
}
export function focusSoon(e,select=false){
  if(!e)return
  queueMicrotask(()=>{if(e.isConnected){e.focus({preventScroll:true});if(select)e.select?.()}})
}
let toastTimer
export function toast(text,action,fn,duration=3200){
  clearTimeout(toastTimer)
  const root=$('#toast')
  const close=()=>{retire(root,'toast');clearTimeout(toastTimer)}
  root.replaceChildren(div('toast',span('',text),action&&btn(null,action,()=>{close();fn?.()},'btn toast-link'),ib('x',L('关闭','Close'),close,'',15)))
  cancelRetired('toast');reveal(root.firstElementChild,0,8)
  toastTimer=setTimeout(close,duration)
}
export function fail(err){
  if(err?.name!=='AbortError')toast(err?.name==='QuotaExceededError'?L('浏览器存储空间不足，请导出备份。','Storage is full. Please export a backup.'):err?.message||String(err),null,null,6500)
}
export function download(blob,name){
  const url=typeof blob==='string'?blob:URL.createObjectURL(blob)
  const a=h('a',{href:url,download:name.replace(/[\\/:*?"<>|]/g,'-').slice(0,160),rel:'noopener noreferrer'})
  document.body.append(a);a.click();a.remove()
  if(typeof blob!=='string')setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export function fileInput(accept,multiple,directory,finish){
  const el=h('input',{type:'file',accept,multiple,hidden:true,webkitdirectory:directory?'':null})
  let active=true
  const done=files=>{
    if(!active)return
    active=false
    el.remove()
    finish(files)
  }
  el.onchange=()=>done([...el.files]);el.oncancel=()=>done([])
  return el
}
export function pickFiles(accept,multiple=false,directory=false){
  return new Promise(resolve=>{
    const el=fileInput(accept,multiple,directory,resolve)
    document.body.append(el)
    el.click()
  })
}
export async function copyText(text){
  try{await navigator.clipboard.writeText(text)}
  catch{
    const tmp=h('textarea',{style:{position:'fixed',top:'-500px'},value:text}),last=document.activeElement
    document.body.append(tmp);tmp.focus();tmp.select()
    const ok=document.execCommand('copy')
    tmp.remove();last?.focus({preventScroll:true})
    if(!ok){promptText(L('复制内容','Copy'),text,()=>{});return}
  }
  toast(L('已复制','Copied'))
}
export function dragResize(event,update,done){
  stop(event)
  const x=event.clientX,y=event.clientY
  const move=e=>update(e.clientX-x,e.clientY-y,e)
  const finish=e=>{
    document.body.classList.remove('resizing')
    window.removeEventListener('pointermove',move)
    window.removeEventListener('pointerup',finish)
    window.removeEventListener('pointercancel',finish)
    done?.(e)
  }
  document.body.classList.add('resizing')
  window.addEventListener('pointermove',move)
  window.addEventListener('pointerup',finish)
  window.addEventListener('pointercancel',finish)
}
export function prettyTime(stamp,clock=false){
  if(!stamp)return ''
  const d=new Date(stamp)
  return d.toLocaleDateString(L('zh-CN','en-US'),{month:'short',day:'numeric',year:d.getFullYear()!==new Date().getFullYear()?'numeric':undefined,...clock?{hour:'2-digit',minute:'2-digit'}:{}})
}
export function sizeText(n){
  if(n<1024)return n+' B'
  const unit=Math.min(4,Math.floor(Math.log(n)/Math.log(1024)))
  return (n/1024**unit).toFixed(unit>2?2:1)+' '+['B','KiB','MiB','GiB','TiB'][unit]
}
let tipTimer,tipNode
function hideTip(){clearTimeout(tipTimer);$('#tooltip').hidden=true;tipNode=null}
export function initUI(){
  initMotion(pref)
  preferences()
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',preferences)
  window.addEventListener('resize',()=>{if(hasPop())$('#pop').firstChild.reposition?.()})
  document.addEventListener('pointerdown',e=>{
    hideTip()
    if(hasPop()&&e.target===$('#pop')){stop(e);dismiss('outside');return}
    if(!e.target.closest('#pop,#format')&&hasPop())dismiss('outside')
  },true)
  document.addEventListener('scroll',e=>{
    hideTip()
    if(hasPop()&&anchor instanceof Element&&e.target instanceof Element&&e.target.contains(anchor)&&!e.target.closest('#pop'))dismiss('scroll')
  },true)
  document.addEventListener('pointerover',e=>{
    const target=e.target.closest?.('[data-tip]')
    if(target===tipNode)return
    hideTip()
    if(!target||e.pointerType==='touch'||!target.dataset.tip)return
    tipNode=target
    tipTimer=setTimeout(()=>{
      if(!target.isConnected)return
      const t=$('#tooltip'),[txt,key]=target.dataset.tip.split('\n')
      t.replaceChildren(span('',txt));if(key)t.append(span('tip-key',key))
      t.hidden=false
      const rect=pos(target),b=pos(t)
      t.style.left=clamp(rect.left+(rect.width-b.width)/2,5,innerWidth-b.width-5)+'px'
      t.style.top=(rect.bottom+b.height+9>innerHeight?rect.top-b.height-7:rect.bottom+6)+'px'
    },540)
  })
  document.addEventListener('pointerout',e=>{if(tipNode&&!tipNode.contains(e.relatedTarget))hideTip()})
  document.addEventListener('keydown',e=>{
    hideTip()
    if(e.isComposing||e.defaultPrevented)return
    if(e.key==='Escape'&&(hasPop()||isModal())){
      stop(e)
      if(hasPop())dismiss('escape')
      else if(!$('#dialog .strict'))closeModal()
    }else if(e.key==='Tab'&&isModal()&&!hasPop()){
      const controls=$$('button:not(:disabled),input,textarea,select,[tabindex="0"]',$('#dialog')).filter(x=>x.offsetHeight)
      if(e.shiftKey&&controls[0]===document.activeElement){stop(e);controls.at(-1)?.focus()}
      else if(!e.shiftKey&&controls.at(-1)===document.activeElement){stop(e);controls[0]?.focus()}
    }
  })
}
