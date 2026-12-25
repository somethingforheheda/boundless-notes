import {S,change,flush,title,showHistory,undo} from './state.js'
import {h,div,span,btn,ib,grow,icon,item,label,note,modal,modalHead,closeModal,toast,copyText,confirmAction,fail,L} from './ui.js'
import {clone,block} from './model.js'
import {plain} from './rich.js'
import {animateUI,flashCopied} from './motion.js'

function previewText(doc,p,b){
  if(b.type==='database')return '▦ '+(doc.dbs[b.db]?.title||L('数据库','Database'))
  if(b.type==='page'||b.type==='link')return '↗ '+title(doc.pages[b.page])
  if(b.type==='divider')return '────────'
  if(b.type==='table')return b.cells.map(r=>r.map(plain).join('  │  ')).join('\n')
  if(b.media)return '⧉ '+(b.media.name||'')+(b.caption?' · '+b.caption:'')
  if(b.type==='bookmark')return b.url
  const prefix=b.type==='todo'?(b.checked?'✓ ':'□ '):b.type==='bullet'?'• ':b.type==='quote'?'▎':''
  return prefix+plain(b.html)
}
function previewLine(b,text){
  if(b.type==='divider')return h('hr')
  const name=b.type==='database'?'table':['page','link'].includes(b.type)?'arrowUpRight':
    b.media?'clip':b.type==='todo'?(b.checked?'checkSquare':'square'):
    b.type==='bullet'?'bullet':b.type==='quote'?'quote':null
  return name?[icon(name,16),' ',text.slice(b.type==='quote'?1:2)]:text
}
function restoreContent(p,old){
  const container=b=>b.type==='database'||b.type==='page'
  const stillPresent=new Map(p.blocks.filter(container).map(b=>[b.id,b]))
  const next=[]
  for(const b of old.blocks){
    if(container(b)){
      const match=stillPresent.get(b.id)
      if(match){next.push(match);stillPresent.delete(b.id)}
    }else next.push(clone(b))
  }
  next.push(...stillPresent.values())
  if(!next.length)next.push(block())
  change(L('恢复页面 · ','Restored page · ')+title(old),()=>{
    for(const k of ['title','icon','cover','position','small','full','font']){
      if(Object.hasOwn(old,k))p[k]=clone(old[k]);else delete p[k]
    }
    if(!p.database)p.blocks=next
    if(p.database&&S.doc.dbs[p.blocks[0]?.db])S.doc.dbs[p.blocks[0].db].title=p.title
  },true,p)
  toast(L('已恢复页面','Page restored'),L('撤销','Undo'),()=>undo())
}
export async function pageHistory(p){
  try{
    await flush()
    const versions=await S.store.history()
    const list=div('history-index'),preview=div('history-preview'),footer=div('modal-foot')
    if(!versions.length)return toast(L('尚无历史版本','No history yet'))
    let sequence=0
    async function pick(v,el){
      const token=++sequence
      const switching=preview.childElementCount>0&&!preview.firstElementChild?.classList.contains('empty-note')
      for(const other of list.children)other.classList.toggle('selected',other===el)
      if(switching){
        preview.style.opacity='0.6'
        preview.setAttribute('aria-busy','true')
      }else{
        preview.replaceChildren(note(L('正在读取…','Loading…')))
        footer.replaceChildren()
      }
      const {doc}=await S.store.load(v.rev)
      if(token!==sequence)return
      preview.style.opacity=''
      preview.removeAttribute('aria-busy')
      const old=doc.pages[p.id]
      if(!old){
        preview.replaceChildren(note(L('此时还没有这个页面。','This page did not exist yet.')))
        footer.replaceChildren()
        return
      }
      const entries=old.blocks.map(b=>({b,text:previewText(doc,old,b)}))
      const time=new Date(v.edited).toLocaleString(L('zh-CN','en-US'))
      preview.replaceChildren(span('muted',time+' · v'+v.rev),h('h2','version-title',old.icon||'',title(old)),
        ...entries.map(x=>div('version-block kind-'+x.b.type,previewLine(x.b,x.text))))
      preview.scrollTop=0
      if(switching)animateUI(preview,[{opacity:0.55,translate:'0 4px'},{opacity:1,translate:'0 0'}],165)
      footer.replaceChildren()
      footer.append(btn('duplicate',L('复制纯文本','Copy text'),(_e,t)=>{copyText([title(old),...entries.map(x=>x.text)].join('\n'));flashCopied(t)},'btn subtle'),
        grow(),btn(null,L('工作区版本','Workspace history'),showHistory,'btn border'))
      if(!p.locked&&v.rev!==S.rev&&!p.database){
        footer.append(btn(null,L('恢复本页','Restore page'),()=>confirmAction(L('恢复这一页？','Restore this page?'),
          L('恢复标题、封面、正文和媒体。保留现有的子页面、数据库、属性值和评论。','Restore the title, cover, blocks and media. Existing subpages, databases, property values and comments are kept.'),
          ()=>restoreContent(p,old),L('恢复','Restore')),'btn primary'))
      }
    }
    for(const v of versions){
      const time=new Date(v.edited).toLocaleString(L('zh-CN','en-US'),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})
      const el=btn(null,[span('truncate',time),span('truncate meta','v'+v.rev+' · '+(v.label||''))],()=>pick(v,el).catch(fail),'history-version')
      list.append(el)
    }
    modal([modalHead(L('页面历史','Page history')),div('history-browser',list,preview),footer],{width:850})
    await pick(versions[0],list.firstChild)
  }catch(err){fail(err)}
}
