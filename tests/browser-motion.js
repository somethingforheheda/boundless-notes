// Only served by tests/browser_check.py with a temporary database.
import {S,flush,page,undo} from './state.js'
import {motionPreference, moving} from './motion.js'
import {$,$$,modal,closeModal,hasPop,dismiss,pop,span,pref} from './ui.js'
import {sidebarClosed} from './navigation.js'
import {lightbox} from './media.js'
const identify=err=>{
  if(!err)return
  const trace=String(err.stack||'')
  const own=trace.includes(location.origin+'/')
  const origin=own?'app':trace.includes('extension://')?'extension':'unknown'
  console.warn('Motion test: '+origin+' · '+String(err.message||err).slice(0,64))
}
window.addEventListener('unhandledrejection',e=>identify(e.reason))
window.addEventListener('error',e=>identify(e.error))
const report=document.createElement('pre'),go=document.createElement('button')
go.textContent='Test motion'
const ui=document.createElement('aside')
ui.style.cssText='position:fixed;right:5px;bottom:8px;background:var(--pop);border:1px solid var(--border);padding:9px;max-height:50vh;overflow:auto;z-index:500;font:12px monospace'
ui.append(go,report);document.body.append(ui)
const delay=n=>new Promise(r=>setTimeout(r,n))
function pointer(el,type,x,y){
  el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:33,isPrimary:true,button:0,clientX:x,clientY:y}))
}
const check=(ok,label)=>{
  if(!ok)throw Error(label)
  report.textContent+='PASS '+label+'\n'
}
function click(sel){
  const el=$(sel)
  if(!el)throw Error('Missing '+sel)
  el.click()
}
go.onclick=async()=>{
  go.disabled=true;report.textContent=''
  const collapsed=pref.collapsed,narrow=matchMedia('(max-width:760px)').matches
  try{
    if(!S.doc?.pages?.tasks||!S.doc?.pages?.jot||S.doc.pages.tasks.title!=='项目与任务')throw Error('Use a fresh temporary sample')
    const sample=structuredClone(S.doc)
    const motion=moving()
    sidebarClosed(false);await delay(52);sidebarClosed(true);await delay(34);sidebarClosed(false)
    await delay(510)
    check(!$('#workspace').classList.contains('closed')&&!$('#sidebar').inert&&!$('.side-moving'),'reverse drawer')
    sidebarClosed(true)
    S.navigate(S.doc.pages.tasks);await delay(430)
    const tabs=()=>$$('#scroll .view-tab')
    check(tabs().length===5,'all views')
    const id=tabs()[0].dataset.view
    for(const i of [1,2,3,4,1,0]){tabs()[i].click();await delay(41)}
    await delay(620)
    check($('.view-tab.active')?.dataset.view===id&&!$('.view-marker')&&$('.record-card'),'rapid tabs settle')
    const cards=$$('.record-card')
    cards[0].click();await delay(38);S.closePeek();await delay(46)
    S.openRow(S.doc.pages[cards[1].dataset.row]);await delay(465)
    check(S.peekId===cards[1].dataset.row&&!$('#peek .leaving')&&$$('#peek .peek-panel').length===1,'interrupted peek')
    if(innerWidth<=680){
      const edge=$('.peek-edge')
      pointer(edge,'pointerdown',5,100);pointer(edge,'pointermove',145,100);pointer(edge,'pointerup',220,100)
      check(!S.peekId,'swipe back')
    }else S.closePeek()
    await delay(460)
    check(!$('#peek').childElementCount,'peek cleanup')
    const dragTo=(handle,target)=>{
      const r=target.getBoundingClientRect()
      const x=Math.min(innerWidth-15,r.left+68),y=r.bottom-7
      pointer(handle,'pointerdown',16,y-70)
      pointer(handle,'pointermove',x,y)
      pointer(handle,'pointerup',x,y)
    }
    if(innerWidth>860){
      const sections=()=>$$('.board .card-section')
      const key=cards[0].dataset.row
      dragTo($('.card-grip',cards[0]),$('.record-card',sections()[1]))
      check(!S.drag&&!$('.move-preview')&&$$('.record-card',sections()[1]).some(c=>c.dataset.row===key),'cross-column card drop')
      undo();await delay(335)
      check($$('.record-card',sections()[0]).some(c=>c.dataset.row===key),'board undo')
    }
    tabs()[1].click();await delay(345)
    const rows=()=>$$('.db-row[data-row]')
    const firstRow=rows()[0].dataset.row
    dragTo($('.row-grip',rows()[0]),rows()[1])
    check(!S.drag&&rows()[1].dataset.row===firstRow,'touch row reorder')
    undo();await delay(310)
    check(rows()[0].dataset.row===firstRow,'row undo')
    const dialog=modal([span('','Motion test')])
    check(narrow===dialog.classList.contains('motion-sheet')||innerWidth>680,'responsive modal')
    if(innerWidth<=680){
      const grip=$('.sheet-handle',dialog)
      pointer(grip,'pointerdown',125,510);pointer(grip,'pointermove',125,620);pointer(grip,'pointerup',125,654)
      check(!$('#dialog').firstChild,'sheet dismissal')
    }else closeModal()
    modal([span('','Reopen')]);closeModal()
    for(let i=0;i<4;i++){pop(go,[span('','menu')],{sheet:true});dismiss()}
    await delay(340)
    check(!hasPop()&&!$('.leaving')&&!$('#dialog').childElementCount,'overlay cleanup')
    S.navigate(S.doc.pages.jot)
    const field=$$('#scroll .rich').at(-1)
    field.focus()
    click('#bar .favorite-action');click('#bar .favorite-action')
    check(field.isConnected&&document.activeElement===field,'stable editor on toolbar redraw')
    const done=page().blocks.find(b=>b.type==='todo'),was=done.checked
    click('#scroll .tick');check(done.checked!==!!was,'todo updates synchronously')
    click('#scroll .tick')
    S.navigate(S.doc.pages.weekly)
    const grid=$('.simple-grid')
    const n=grid.rows.length
    click('.simple-grip.row')
    const insert=$$('#pop button').find(b=>b.textContent.includes('在下方插入')||b.textContent.includes('Insert below'))
    insert.click()
    check($('.simple-grid').rows.length===n+1,'table insert')
    await delay(280)
    const blocks=page().blocks,first=blocks[0].id
    const grip=$('.block .touch-grip')
    const target=$$('.block')[1],r=target.getBoundingClientRect()
    const clientX=Math.min(innerWidth-18,r.left+68),clientY=r.bottom-4
    pointer(grip,'pointerdown',24,clientY-44)
    pointer(grip,'pointermove',clientX,clientY)
    pointer(grip,'pointerup',clientX,clientY)
    check(!$('.move-preview')&&!S.drag&&page().blocks[1].id===first,'touch block reorder')
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=220
    const blob=await new Promise(r=>canvas.toBlob(r))
    const file=await S.store.upload(new File([blob],'motion.png',{type:'image/png'}),()=>{})
    lightbox(file,0,'image',go)
    await delay(375)
    check($('.lightbox img')?.naturalWidth===320,'image preview')
    closeModal()
    S.search()
    await delay(44);check(!!$('#dialog input:focus'),'search focus')
    closeModal()
    motionPreference(true)
    S.navigate(S.doc.pages.tasks);tabs()[1].click()
    check(!$('.view-marker')&&!$('#scroll .db-canvas').getAnimations().length,'reduced motion')
    S.openRow(S.doc.pages[cards[0].dataset.row]);S.closePeek()
    check(!$('#peek').firstChild,'instant close')
    motionPreference(!motion)
    await flush()
    check(S.status==='saved'&&Object.keys(S.doc.pages).length===Object.keys(sample.pages).length,'persistence and page count')
    report.textContent+='COMPLETE'
  }catch(e){report.textContent+='FAIL '+e.message+'\n'+e.stack;console.error(e)}
  finally{motionPreference(!!pref.reduceMotion);sidebarClosed(narrow||collapsed,true);go.disabled=false}
}
