import {S,change,title,undo} from './state.js'
import {block,clamp,clone} from './model.js'
import {$,$$,div,span,btn,ib,line,icon,stop,toast,hasPop,isModal,dismiss,L,copyText,confirmAction,pop} from './ui.js'
import {caret,plain,textHTML,cleanHTML,saveRange,restoreRange,colorList} from './rich.js'
import {toMarkdown} from './transfer.js'

let current=null
const active=()=>current&&S.doc.pages[current.page]
const node=(p,b)=>$('[data-doc="'+p.id+'"] .block[data-bid="'+b.id+'"]')
function selection(p){
  const a=p.blocks.findIndex(b=>current.start===b.id),b=p.blocks.findIndex(b=>current.end===b.id)
  return a<0||b<0?[]:p.blocks.slice(Math.min(a,b),Math.max(a,b)+1)
}
function release(){
  current=null
  $$('.block-picked').forEach(el=>el.classList.remove('block-picked'))
  $('.block-toolbar')?.remove()
}
function markdown(p,items){
  return toMarkdown({...p,title:'',db:null,blocks:items}).split('\n').slice(2).join('\n')
}
function run(p,items,command){
  if(!items.length||p.locked||p.database)return release()
  const start=p.blocks.indexOf(items[0]),last=p.blocks.indexOf(items.at(-1))
  if(start<0||last<0)return release()
  if(command==='copy'){copyText(markdown(p,items));return}
  const doChange=()=>{
    release()
    let after
    change(title(p),()=>{
      if(command==='delete'){
        for(const b of items)S.handleDelete(p,b)
        p.blocks.splice(start,items.length)
        if(!p.blocks.length)p.blocks.push(block())
      }else if(command==='duplicate'){
        const many=S.cloneBlocks(p,items)
        p.blocks.splice(last+1,0,...many)
        after=[many[0],many.at(-1)]
      }else if(command==='indent'||command==='outdent'){
        const depth=items[0].depth||0
        const changeBy=command==='outdent'?depth>0?-1:0:start&&depth<=(p.blocks[start-1].depth||0)?1:0
        for(const b of items)b.depth=clamp((b.depth||0)+changeBy,0,8)
        after=[items[0],items.at(-1)]
      }else if(command==='up'||command==='down'){
        if(command==='up'&&start>0){
          p.blocks.splice(start-1,0,...p.blocks.splice(start,items.length))
        }else if(command==='down'&&last<p.blocks.length-1){
          p.blocks.splice(start+1,0,...p.blocks.splice(start,items.length))
        }
        after=[items[0],items.at(-1)]
      }else if(typeof command==='function'){
        for(const b of items)command(b)
      }
    },true,p)
    if(after)selectBlocks(p,after[0],after[1])
    else if(command==='delete')toast(L('内容块已删除','Blocks removed'),L('撤销','Undo'),()=>undo())
  }
  if(command==='delete'&&items.some(b=>['database','page'].includes(b.type)&&!b.linked)){
    confirmAction(L('删除所选内容？','Remove selected blocks?'),L('其中的子页面和数据库会移到回收站。','Included subpages and databases will go to Trash.'),doChange,L('删除','Delete'),true)
  }else doChange()
}
export function selectBlocks(p,first,last=first){
  if(p.locked||p.database||!first||!last)return
  release()
  document.activeElement?.blur?.()
  getSelection().removeAllRanges()
  $('#format').replaceChildren()
  current={page:p.id,start:first.id,end:last.id}
  const items=selection(p)
  if(!items.length)return release()
  for(const b of items)node(p,b)?.classList.add('block-picked')
  const bar=div('block-toolbar format-bar',
    span('bulk-count',items.length+L(' 个内容块',' blocks')),
    ib('duplicate',L('创建副本','Duplicate'),()=>run(p,items,'duplicate')),
    ib('code',L('复制为 Markdown','Copy as Markdown'),()=>run(p,items,'copy')),
    ib('palette',L('颜色','Color'),(e,t)=>pop(t,colorList((color,bg)=>run(p,items,b=>{b.color=color;b.bg=bg})),{width:288,above:true})),
    ib('sortUp',L('上移','Move up'),()=>run(p,items,'up')),
    ib('sortDown',L('下移','Move down'),()=>run(p,items,'down')),
    ib('trash',L('删除','Delete'),()=>run(p,items,'delete')),
    ib('x',L('取消选择','Deselect'),release))
  document.body.append(bar)
}
function extend(p,b){
  const first=active()===p?p.blocks.find(x=>x.id===current.start):null
  selectBlocks(p,first||b,b)
}
function editSelection(e){
  const p=active()
  if(!p||isModal()||hasPop()||e.isComposing||e.defaultPrevented)return
  const items=selection(p)
  if(!items.length)return release()
  const key=e.key,mod=e.ctrlKey||e.metaKey
  if(key==='Escape'){stop(e);release();return}
  if(key==='Enter'){stop(e);release();S.focusBlock(p,items[0]);return}
  if(mod&&key.toLowerCase()==='a'){stop(e);selectBlocks(p,p.blocks[0],p.blocks.at(-1));return}
  if(mod&&key.toLowerCase()==='d'){stop(e);run(p,items,'duplicate');return}
  if(mod&&key.toLowerCase()==='z'){release();return}
  if(['Delete','Backspace'].includes(key)){stop(e);run(p,items,'delete');return}
  if(key==='Tab'){stop(e);run(p,items,e.shiftKey?'outdent':'indent');return}
  if(['ArrowUp','ArrowDown'].includes(key)){
    stop(e)
    const dir=key==='ArrowDown'?1:-1
    if(mod||e.altKey){run(p,items,dir===1?'down':'up');return}
    const idx=p.blocks.findIndex(b=>b.id===current.end),next=p.blocks[idx+dir]
    if(!next)return
    if(e.shiftKey)extend(p,next)
    else selectBlocks(p,next)
    node(p,next)?.scrollIntoView({block:'nearest'})
  }
}
export function setupSelection(){
  Object.assign(S,{selectBlocks,releaseBlocks:release,extendBlocks:extend})
  document.addEventListener('pointerdown',e=>{
    if(!current||e.target.closest('.block-toolbar,#pop,#dialog'))return
    const el=e.target.closest('.block')
    if(e.shiftKey&&el&&el.closest('[data-doc]')?.dataset.doc===current.page){
      const p=active()
      stop(e);extend(p,p.blocks.find(b=>b.id===el.dataset.bid));return
    }
    release()
  },true)
  document.addEventListener('keydown',editSelection)
  for(const event of ['copy','cut'])document.addEventListener(event,e=>{
    const p=active()
    if(!p||isModal()||hasPop())return
    const items=selection(p)
    if(!items.length)return
    stop(e);e.clipboardData.setData('text/plain',markdown(p,items))
    if(event==='cut')run(p,items,'delete')
  })
}
