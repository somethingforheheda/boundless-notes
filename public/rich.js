import {S,change,typing,title} from './state.js'
import {block,escapeText,safeURL,colors,pages,uid} from './model.js'
import {$,$$,h,div,span,btn,ib,icon,item,input,grow,line,pos,pop,dismiss,tip,L,pref,preferences,stop,toast,pageIcon,append,promptText} from './ui.js'

const allowed=new Set(['B','I','STRONG','EM','S','DEL','STRIKE','U','CODE','MARK','A','SPAN','BR','SUB','SUP','FONT','KBD'])
const skip=new Set(['SCRIPT','STYLE','META','FORM','BUTTON','OBJECT','SVG','IFRAME','TEMPLATE','LINK','HEAD','IMG','VIDEO','MATH','NOSCRIPT'])
export function cleanHTML(html){
  if(!html||html==='<br>')return ''
  const template=document.createElement('template')
  template.innerHTML=String(html)
  const out=document.createElement('div')
  function visit(node,parent,depth=0){
    if(depth>50)return
    if(node.nodeType===3){parent.append(document.createTextNode(node.data));return}
    if(node.nodeType!==1||skip.has(node.tagName))return
    const name=node.tagName
    const separate=['P','DIV','LI','TR','H1','H2','H3','BLOCKQUOTE'].includes(name)
    if(separate&&parent.childNodes.length&&parent.lastChild.nodeName!=='BR')parent.append(h('br'))
    let dst=parent
    if(allowed.has(name)){
      const el=document.createElement(name==='FONT'?'span':name.toLowerCase())
      if(name==='A'){
        let href=node.getAttribute('href')||''
        const local=/^#\/[a-zA-Z0-9_-]+(?:\?[\w=.&%-]*)?$/.test(href)
        if(!local&&/^https?:/i.test(href))href=safeURL(href)
        else if(!local)href=''
        if(href){
          el.setAttribute('href',href)
          if(local){el.className='mention';el.dataset.ref=href.slice(2).split('?')[0]}
          else{el.target='_blank';el.rel='noopener noreferrer'}
        }
      }
      const color=node.getAttribute('color')||node.style?.color||''
      const bg=node.style?.backgroundColor||''
      const safeColor=v=>/^(?:#[0-9a-fA-F]{3,8}|rgba?\([\d., %]+\)|var\(--t?-[a-z]+\))$/.test(v)
      if(safeColor(color))el.style.color=color
      if(safeColor(bg))el.style.backgroundColor=bg
      if(['bold','600','700','800','900'].includes(node.style?.fontWeight))el.style.fontWeight='bold'
      if(node.style?.fontStyle==='italic')el.style.fontStyle='italic'
      if(['underline','line-through'].includes(node.style?.textDecorationLine))el.style.textDecorationLine=node.style.textDecorationLine
      if(S.team&&name==='SPAN'&&node.dataset.blEquation==='1'){
        el.dataset.blEquation='1';el.contentEditable='false'
        el.textContent=node.textContent
        parent.append(el)
        return
      }
      if(S.team&&name==='SPAN'&&/^\d+$/.test(node.dataset.blPrivate||'')){
        el.dataset.blPrivate=node.dataset.blPrivate;el.contentEditable='false'
      }
      if(S.team&&name==='SPAN'&&/^[a-f0-9]{24}$/.test(node.dataset.person||'')){
        el.dataset.person=node.dataset.person;el.className='bl-user-mention';el.contentEditable='false'
      }
      if(name==='SPAN'&&node.dataset.mark&&colors.includes(node.dataset.mark)){
        el.dataset.mark=node.dataset.mark;el.className='color-'+node.dataset.mark+' '+(node.classList.contains('bg-mark')?'bg-mark':'fg-mark')
      }
      if(name==='BR'||name!=='SPAN'&&name!=='FONT'||el.attributes.length){
        parent.append(el);dst=el
      }
    }
    for(const child of node.childNodes)visit(child,dst,depth+1)
  }
  for(const child of template.content.childNodes)visit(child,out)
  return out.innerHTML==='<br>'?'':out.innerHTML
}
export function fillRich(el,html){
  el.innerHTML=cleanHTML(html)
  if(S.team&&html?.includes('data-bl-equation'))S.team.paintMath(el)
  for(const link of $$('a[data-ref]',el)){
    const dest=S.doc.pages[link.dataset.ref]
    if(dest){
      link.textContent=title(dest)
      if(dest.icon)link.dataset.icon=dest.icon
    }
  }
  return el
}
export function plain(html){
  const el=document.createElement('div')
  el.innerHTML=cleanHTML(html).replace(/<br\s*\/?>/gi,'\n')
  return el.textContent
}
export function textHTML(text){
  return escapeText(text).replace(/\r?\n/g,'<br>')
}
export function inlineMarkdown(text){
  return cleanHTML(escapeText(text)
    .replace(/`([^`]+)`/g,'<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g,'<s>$1</s>')
    .replace(/(^|[^*])\*([^*]+)\*/g,'$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2">$1</a>'))
}
export function parseMarkdown(source){
  const lines=source.replace(/\r\n?/g,'\n').split('\n')
  const result=[]
  let code=null
  for(let i=0;i<lines.length;i++){
    const line=lines[i]
    if(code){
      if(/^\s*```/.test(line)){result.push(block('code','',{language:code.lang,html:textHTML(code.lines.join('\n'))}));code=null}
      else code.lines.push(line)
      continue
    }
    if(/^\s*```/.test(line)){code={lang:line.trim().slice(3)||'Plain text',lines:[]};continue}
    if(/^\s*\|.+\|\s*$/.test(line)&&/^\s*\|[\s:|-]+\|\s*$/.test(lines[i+1]||'')){
      const parse=line=>line.trim().slice(1,-1).split(/(?<!\\)\|/).map(x=>x.trim().replaceAll('\\|','|').split(/<br\s*\/?>/i).map(inlineMarkdown).join('<br>'))
      const cells=[parse(line)];i++
      while(/^\s*\|.+\|\s*$/.test(lines[i+1]||''))cells.push(parse(lines[++i]))
      const n=Math.max(...cells.map(x=>x.length))
      for(const r of cells)while(r.length<n)r.push('')
      result.push(block('table','',{cells,widths:Array(n).fill(160),header:true}));continue
    }
    const img=line.trim().match(/^!\[([^\]]*)\]\((https:\/\/\S+)\)$/)
    if(img&&safeURL(img[2])){result.push(block('image','',{media:{name:img[1]||'Image',url:safeURL(img[2]),mime:'image/*'},alt:img[1]}));continue}
    const depth=Math.min(8,Math.floor((line.match(/^\s*/)[0]||'').replace(/\t/g,'  ').length/2))
    let txt=line.trimStart(),type='text',checked=false
    const head=txt.match(/^(#{1,6})\s+/)
    if(head){type='h'+Math.min(3,head[1].length);txt=txt.slice(head[0].length)}
    else if(/^([-*+] )?\[[ xX]\]\s*/.test(txt)){type='todo';checked=/\[[xX]\]/.test(txt);txt=txt.replace(/^([-*+] )?\[[ xX]\]\s*/,'')}
    else if(/^[-*+]\s/.test(txt)){type='bullet';txt=txt.slice(2)}
    else if(/^\d+[.)]\s/.test(txt)){type='number';txt=txt.replace(/^\d+[.)]\s/,'')}
    else if(/^>\s?/.test(txt)){type='quote';txt=txt.replace(/^>\s?/,'')}
    else if(/^(-{3,}|\*{3,})$/.test(txt)){type='divider';txt=''}
    result.push(block(type,'',{html:inlineMarkdown(txt),depth,checked}))
  }
  if(code)result.push(block('code','',{language:code.lang,html:textHTML(code.lines.join('\n'))}))
  return result
}
export function offsetOf(el){
  const s=getSelection()
  if(!s.rangeCount||!el.contains(s.anchorNode))return 0
  const r=s.getRangeAt(0).cloneRange()
  r.selectNodeContents(el)
  r.setEnd(s.anchorNode,s.anchorOffset)
  return r.toString().length
}
export function caret(el,offset='end'){
  if(!el)return
  el.focus({preventScroll:true})
  const range=document.createRange(),s=getSelection()
  range.selectNodeContents(el)
  if(offset==='all'){}
  else if(offset==='end')range.collapse(false)
  else{
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    let cur,rest=Math.max(0,Number(offset)||0)
    while((cur=walker.nextNode())){
      if(rest<=cur.length){range.setStart(cur,rest);range.collapse(true);break}
      rest-=cur.length
    }
    if(!cur)range.collapse(offset===0)
  }
  s.removeAllRanges();s.addRange(range)
  const r=range.getBoundingClientRect()
  const scroller=el.closest('.scroller')
  if(scroller&&r.height){
    const view=pos(scroller)
    if(r.top<view.top+8)scroller.scrollTop-=view.top+40-r.top
    if(r.bottom>view.bottom-22)scroller.scrollTop+=r.bottom-view.bottom+65
  }
}
export function splitAt(el){
  const s=getSelection()
  const toHTML=r=>{const box=div('');box.append(r.cloneContents());return cleanHTML(box.innerHTML)}
  if(!s.rangeCount||!el.contains(s.anchorNode))return [cleanHTML(el.innerHTML),'']
  const r=s.getRangeAt(0),before=document.createRange(),after=document.createRange()
  before.selectNodeContents(el);after.selectNodeContents(el)
  before.setEnd(r.startContainer,r.startOffset);after.setStart(r.endContainer,r.endOffset)
  return [toHTML(before),toHTML(after)]
}
export function insertRich(html){
  document.execCommand('insertHTML',false,cleanHTML(html))
}
export function saveRange(){
  const s=getSelection()
  return s.rangeCount?s.getRangeAt(0).cloneRange():null
}
export function restoreRange(range){
  if(!range?.startContainer?.isConnected)return false
  const s=getSelection();s.removeAllRanges();s.addRange(range);return true
}
export function wrapRange(el,range,tag,attrs={},text){
  if(!range||!restoreRange(range))return
  const wrap=h(tag,attrs)
  if(text!=null){range.deleteContents();wrap.textContent=text}
  else wrap.append(range.extractContents())
  if(attrs['data-mark']){
    const background=wrap.classList.contains('bg-mark')
    const mode=background?'bg-mark':'fg-mark'
    for(const node of $$('[data-mark],[style],font[color]',wrap)){
      if(node.hasAttribute('data-mark')&&node.classList.contains(mode)){
        node.classList.remove(mode,'color-'+node.dataset.mark)
        node.removeAttribute('data-mark')
      }
      node.style?.removeProperty(background?'background-color':'color')
      if(!background)node.removeAttribute('color')
    }
  }
  range.insertNode(wrap)
  range.setStartAfter(wrap);range.collapse(true)
  restoreRange(range)
  el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'format'}))
}
function command(el,range,name,value=null){
  if(!restoreRange(range))return
  if(name==='code'){wrapRange(el,range,'code');return}
  document.execCommand(name,false,value)
}
export function linkPrompt(el,range,anchor){
  const selected=range.toString(),r=anchor||pos(range)
  const old=(range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement)?.closest('a')
  const save=()=>{
    const url=safeURL(urlInput.value)
    if(!url)return toast(L('请输入有效网址','Enter a valid URL'))
    dismiss()
    if(old&&el.contains(old)){old.href=url;old.target='_blank';old.rel='noopener noreferrer';old.textContent=textField.value||url;el.dispatchEvent(new Event('input'))}
    else wrapRange(el,range,'a',{href:url,target:'_blank',rel:'noopener noreferrer'},textField.value||url)
    el.focus()
  }
  const textField=input(selected||old?.textContent||'',L('显示文字','Text'))
  const urlInput=input(old?.getAttribute('href')||'',L('粘贴网址','Paste link'),null,{onkeydown:e=>{if(e.key==='Enter'){stop(e);save()}}})
  pop(r,[div('pad stack',textField,urlInput,div('row',old&&btn('unlink',L('移除链接','Unlink'),()=>{
    dismiss();old.replaceWith(...old.childNodes);el.dispatchEvent(new Event('input'))
  },'btn small'),grow(),btn('link',L('完成','Done'),save,'btn primary')))],{focus:urlInput,width:310})
}
export function colorList(callback,{fg,bg,reset=L('默认颜色','Default color'),format=false}={}){
  const names=L(['灰色','棕色','橙色','黄色','绿色','蓝色','紫色','粉色','红色'],
    ['Gray','Brown','Orange','Yellow','Green','Blue','Purple','Pink','Red'])
  const name=color=>names[colors.indexOf(color)]
  const caption=(color,background)=>color?(L(name(color)+(background?'背景':'文字'),
    name(color)+(background?' background':' text'))):reset
  const sample=(color,background)=>span({class:'palette-sample'+(color?' color-'+color:'')+(background?' palette-bg':''),'aria-hidden':'true'},
    color?(background?'':'A'):format?icon('clearFormat',17):icon('undo',16))
  const apply=(color,background)=>{
    dismiss()
    if(callback(color,background)!==false&&color){
      pref.lastColor={color,background}
      preferences()
    }
  }
  const recent=colors.includes(pref.lastColor?.color)?pref.lastColor:null
  let background=(!fg&&!!bg)||(!fg&&!bg&&recent?.background===true)
  const grid=div({class:'palette-grid',role:'group'})
  const toggle=div({class:'palette-modes',role:'group','aria-label':L('颜色类型','Color type')})
  const modes=[btn(null,L('文字颜色','Text color'),()=>show(false),'palette-mode'),
    btn(null,L('背景颜色','Background color'),()=>show(true),'palette-mode')]
  toggle.append(...modes)
  const recentButton=recent?btn(null,[
    sample(recent.color,recent.background),span('palette-recent-name',caption(recent.color,recent.background)),
    span('palette-recent-label',L('上次使用','Last used')),
  ],()=>apply(recent.color,recent.background),'palette-recent',L('上次使用 · ','Last used · ')+caption(recent.color,recent.background)):null
  function show(next){
    background=next
    modes.forEach((button,i)=>button.setAttribute('aria-pressed',String(Boolean(i)===background)))
    grid.setAttribute('aria-label',background?L('背景颜色','Background color'):L('文字颜色','Text color'))
    grid.replaceChildren(...['',...colors].map(color=>{
      const swatch=btn(null,[sample(color,background),span('palette-swatch-name',color?name(color):
        format?L('清除','Clear'):L('默认','Default'))],
      ()=>apply(color,background),'palette-swatch',caption(color,background))
      const selected=color?(background?bg:fg)===color:!format&&fg===''&&bg===''
      swatch.setAttribute('aria-pressed',String(selected))
      return swatch
    }))
  }
  grid.addEventListener('keydown',e=>{
    if(e.isComposing)return
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-5,ArrowDown:5}[e.key]
    if(!step)return
    const list=[...grid.children],index=list.indexOf(e.target)
    if(index<0)return
    stop(e)
    list[(index+step+list.length)%list.length].focus()
  })
  show(background)
  return div('color-palette',toggle,grid,recentButton)
}
function selectionUI(){
  const root=$('#format')
  if($('#pop').firstChild||$('#dialog').firstChild)return
  root.replaceChildren()
  const s=getSelection()
  if(!s.rangeCount||s.isCollapsed||!s.toString().trim())return
  let el=s.anchorNode.nodeType===1?s.anchorNode:s.anchorNode.parentElement
  el=el?.closest(S.team?'.rich[contenteditable],.simple-edit[contenteditable=true]':'.rich[contenteditable=true],.simple-edit[contenteditable=true]')
  if(!el||!el.contains(s.focusNode)||el.closest('.code-block'))return
  const range=saveRange(),rect=pos(range)
  const bar=div('format-bar')
  bar.onmousedown=e=>e.preventDefault()
  const pid=el.closest('[data-doc]')?.dataset.doc
  const p=S.doc.pages[pid],b=p?.blocks.find(x=>x.id===el.closest('[data-bid]')?.dataset.bid)
  if(b&&b.type!=='table')bar.append(btn('paragraph',L('转换','Turn into'),(e,t)=>{
    const r=pos(t);root.replaceChildren();S.convert(p,b,r)
  },'btn small'))
  for(const [name,caption,key] of [['bold',L('加粗','Bold'),'B'],['italic',L('斜体','Italic'),'I'],['underline',L('下划线','Underline'),'U'],['strikeThrough',L('删除线','Strikethrough'),'⇧ S'],['code',L('行内代码','Inline code'),'E']]){
    bar.append(ib(name,tip(caption,'⌘ '+key),()=>command(el,range,name),name!=='code'&&document.queryCommandState(name)?'blue':'',17))
  }
  bar.append(ib('link',tip(L('链接','Link'),'⌘ K'),(e,t)=>{const r=pos(t);root.replaceChildren();linkPrompt(el,range,r)}),
    ib('palette',L('颜色','Color'),(e,t)=>{
      const r=pos(t);root.replaceChildren()
      const node=range.startContainer
      const mark=kind=>node===range.endContainer&&(node.nodeType===1?node:node.parentElement)?.closest('[data-mark].'+kind)?.dataset.mark
      pop(r,colorList((c,bg)=>{
        if(!el.isConnected||!el.contains(range.commonAncestorContainer))return false
        el.focus({preventScroll:true})
        if(!c){command(el,range,'removeFormat');return}
        wrapRange(el,range,'span',{'data-mark':c,class:'color-'+c+' '+(bg?'bg-mark':'fg-mark')})
      },{fg:mark('fg-mark'),bg:mark('bg-mark'),reset:L('清除格式','Clear formatting'),format:true}),
      {width:266,sheet:true,cls:'palette-pop'})
    }),
    b?ib('comment',L('添加评论','Comment'),()=>{root.replaceChildren();S.comments(p,b,range.toString())}):null)
  if(S.team?.selectionMenu({root,bar,p,b,el,range,rect})||!el.isContentEditable)return
  if(b)bar.append(ib('more',L('区块操作','Block actions'),(e,t)=>S.blockMenu(p,b,t,{
    selection:{text:range.toString()},
    close:reason=>{if(reason==='escape'&&el.isConnected){el.focus({preventScroll:true});restoreRange(range)}}
  })))
  root.append(bar)
  const w=pos(bar).width
  bar.style.left=Math.max(5,Math.min(innerWidth-w-5,rect.left+(rect.width-w)/2))+'px'
  bar.style.top=(rect.top>50?rect.top-43:rect.bottom+8)+'px'
}
export function setupRich(){
  let timer
  document.addEventListener('selectionchange',()=>{clearTimeout(timer);timer=setTimeout(selectionUI,90)})
  document.addEventListener('scroll',e=>{if(e.target.closest?.('.scroller'))$('#format').replaceChildren()},true)
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#format,#pop'))$('#format').replaceChildren()},true)
  document.addEventListener('click',e=>{
    const a=e.target.closest('a')
    if(!a||!a.closest('.rich,.simple-edit'))return
    const ref=a.dataset.ref
    if(ref&&S.doc.pages[ref]){
      stop(e);S.navigate(S.doc.pages[ref]);return
    }
    if(a.isContentEditable&&a.href&&safeURL(a.href)){
      stop(e)
      if(e.metaKey||e.ctrlKey)window.open(a.href,'_blank','noopener,noreferrer')
      else pop(a,[item('external',a.href,()=>window.open(a.href,'_blank','noopener,noreferrer')),
        item('pen',L('编辑链接','Edit link'),()=>{
          const r=document.createRange()
          r.selectNodeContents(a)
          linkPrompt(a.closest('[contenteditable]'),r,pos(a))
        })],{width:300})
    }
  })
}
