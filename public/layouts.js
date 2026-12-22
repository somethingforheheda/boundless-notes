import {S,change,title} from './state.js'
import {cell,display,column,empty,groupBy,dayKey,dayRange,plusDays,clamp,types,tagTypes,col,readOnly,row,setCell,parseCell,calculate,colors,matches,moveTo,clone} from './model.js'
import {$,$$,h,div,span,grow,append,btn,ib,tag,icon,item,checkbox,pageIcon,label,input,field,select,line,note,pop,dismiss,pos,modal,modalHead,closeModal,toast,L,stop,prettyTime} from './ui.js'
import {viewChange,cellContent,editCell,calendarGrid,weekLabels,monthText,labelFor,typeIcon,fileDrop,dateLabel,formatNumber} from './properties.js'
import {mediaKind,previewNode,mediaPicker,fileList} from './media.js'
import {plain} from './rich.js'

export function groupLabel(ctx,c,key){
  if(!c)return span('muted',L('未分组','Ungrouped'))
  if(!key)return span('muted',L('无','No ')+c.name)
  if(tagTypes.includes(c.type))return labelFor(c,key)
  if(c.type==='check')return span('row',icon(key==='true'?'checkSquare':'blank',16),key==='true'?L('已勾选','Checked'):L('未勾选','Unchecked'))
  if(c.type==='relation')return span('truncate',title(S.doc.pages[key]))
  if(['date','created','updated'].includes(c.type))return span('truncate',dateLabel(key,{dateFormat:'short'}))
  return span('truncate',String(key))
}
function groupHeader(ctx,c,key,rows){
  const uid=ctx.v.id+':'+key,closed=S.collapsed.has(uid)
  const toggle=()=>{closed?S.collapsed.delete(uid):S.collapsed.add(uid);S.render('db:'+ctx.db.id)}
  return div('group-heading',btn(closed?'right':'down',[groupLabel(ctx,c,key),span('group-count',String(rows.length))],toggle,'btn group-label','',15),grow(),
    !ctx.locked?ib('plus',L('新建页面','New page'),()=>ctx.add({group:key}),'tiny',17):null)
}
function preview(ctx,p){
  const v=ctx.v,mode=v.preview??(v.layout==='gallery'?'content':'none')
  if(mode==='none')return null
  const area=div('card-preview'+(v.fit?' fit':''))
  if(mode==='cover'){append(area,S.coverView(p,true));return area}
  const file=mode==='content'?p.blocks.find(b=>b.type==='image'&&b.media)?.media:p.props[mode]?.find?.(m=>['image','video'].includes(mediaKind(m)))
  if(file)area.append(previewNode(file,mediaKind(file),{thumb:true}))
  else if(mode==='content'){
    const data=p.blocks.filter(b=>b.html).slice(0,5)
    area.append(div('card-excerpt',data.map(b=>h('div',{class:'excerpt-'+b.type},b.type==='todo'?[icon(b.checked?'checkSquare':'square',13),' ']:'',plain(b.html)))))
  }else if(p.cover)append(area,S.coverView(p,true))
  return area
}
import {touchMove} from './motion.js'
function card(ctx,p,kind='card'){
  const list=kind==='list',banner=kind==='calendar'
  const color=ctx.v.colors?.find(f=>matches(S.doc,p,column(ctx.db,f.col),f))
  const node=h('div',{class:'record-'+kind+(color?' tinted color-'+color.color:''),role:'button',tabindex:0,'data-row':p.id,'aria-label':title(p),
    onclick:e=>{if(!e.target.closest('a,button,input')){e.stopPropagation();ctx.open(p)}},
    onkeydown:e=>{if(e.key==='Enter'&&e.target===node){stop(e);ctx.open(p)}},
    oncontextmenu:e=>{stop(e);ctx.menu(p,e)}})
  const props=div('card-fields')
  if(!banner)for(const c of ctx.cols){
    if(c.type==='title'||empty(cell(S.doc,p,c)))continue
    const val=h('div',{class:'card-prop','data-tip':c.name,onclick:e=>{stop(e);editCell(ctx,p,c,val)}},cellContent(ctx,p,c,{plain:true}))
    props.append(val)
  }
  const name=div('card-name',ctx.v.showPageIcon===false?null:pageIcon(p,banner?14:17),span(list||banner?'truncate':'card-heading',title(p)))
  const tools=div('card-actions',ib('more',L('更多','More'),(e,t)=>ctx.menu(p,t),'tiny',16))
  if(banner)node.append(name)
  else if(list)append(node,name,grow(),props,tools)
  else append(node,preview(ctx,p),div('card-content',name,props),tools)
  if(!ctx.locked&&!p.locked){
    ctx.drag(p,node)
    if(ctx.v.layout==='board'&&ctx.v.group){
      const grip=ib('grip',L('拖动卡片','Drag card'),null,'tiny card-grip',16)
      tools.prepend(grip)
      touchMove(grip,node,'card',()=>S.drag={type:'dbrow',db:ctx.db.id,row:p.id},()=>S.drag=null,'.card-section',t=>ctx.menu(p,t))
    }
    const file=ctx.db.columns.find(c=>c.type==='file'&&c.id===ctx.v.preview)||ctx.db.columns.find(c=>c.type==='file')
    if(file)fileDrop(node,ctx,p,file)
  }
  return node
}
function dropTarget(ctx,el,move){
  if(ctx.locked)return
  el.addEventListener('dragover',e=>{
    if(S.drag?.type==='dbrow'&&S.drag.db===ctx.db.id){stop(e);el.classList.add('drop-over')}
  })
  el.addEventListener('dragleave',e=>{if(!el.contains(e.relatedTarget))el.classList.remove('drop-over')})
  el.addEventListener('drop',e=>{
    if(S.drag?.type!=='dbrow'||S.drag.db!==ctx.db.id)return
    stop(e);el.classList.remove('drop-over')
    const source=S.doc.pages[S.drag.row];S.drag=null
    if(!source||source.locked)return
    viewChange(ctx,()=>move(source,e))
  })
}
import {recordTree} from './model.js'
function cards(ctx){
  const {db,v,rows}=ctx
  const c=column(db,v.group),board=v.layout==='board',list=v.layout==='list'
  const groups=groupBy(S.doc,rows,c,!(v.hideEmpty??!board))
  if(!groups.length)groups.push(['',[]])
  const root=div('cards-view '+v.layout+' size-'+(v.cardSize||'medium'))
  for(const [key,items] of groups){
    const closed=c&&S.collapsed.has(v.id+':'+key)
    const section=div('card-section'+(closed?' folded':''))
    if(c)section.append(groupHeader(ctx,c,key,items))
    if(!closed){
      const contents=div('cards')
      const limit=S.limits[ctx.b.id]||100
      const nested=list&&db.subitems&&(!v.subitems||v.subitems==='nested')
      const keyFor=p=>'item:'+v.id+':'+p.id
      const visible=nested?recordTree(items,p=>S.collapsed.has(keyFor(p))):items
      for(const entry of visible.slice(0,limit)){
        const p=nested?entry.p:entry,node=card(ctx,p,list?'list':'card')
        if(nested){
          const arrow=entry.count?ib(entry.closed?'right':'down',L('展开或收起子项目','Toggle sub-items'),()=>{
            if(entry.closed)S.collapsed.delete(keyFor(p));else S.collapsed.add(keyFor(p))
            S.render('db:'+db.id)
          },'tiny',15):span('')
          arrow.style.flex='0 0 18px';arrow.style.marginLeft=Math.min(entry.depth*18,120)+'px'
          node.prepend(arrow)
        }
        contents.append(node)
      }
      if(visible.length>limit)contents.append(btn('down',L('加载更多','Load more'),()=>{S.limits[ctx.b.id]=limit+200;S.render('db:'+db.id)},'btn subtle'))
      if(!ctx.locked)contents.append(btn('plus',L('新建页面','New page'),()=>ctx.add({group:c?key:undefined}),'card-add'))
      section.append(contents)
      if(c&&!readOnly.includes(c.type))dropTarget(ctx,section,(p,e)=>{
        const target=e.target.closest('.record-card,.record-list')
        ctx.move(p,key)
        if(target)moveTo(db.order,p.id,target.dataset.row,e.clientY>pos(target).top+pos(target).height/2)
      })
    }
    root.append(section)
  }
  if(board&&c&&tagTypes.includes(c.type)&&!ctx.configLocked){
    const add=btn('plus',L('新建分组','New group'),()=>{
      const newGroup=input('',L('分组名称','Group name'),null,{onkeydown:e=>{
        if(e.key==='Enter'&&newGroup.value.trim()){
          const name=newGroup.value.trim()
          if(c.options.some(o=>o.name===name))return toast(L('名称已存在','Name already exists'))
          viewChange(ctx,()=>{c.options.push({name,color:colors[(c.options.length+4)%colors.length]});v.hideEmpty=false})
        }
        if(e.key==='Escape'){stop(e);newGroup.blur()}
      }})
      newGroup.onblur=()=>newGroup.replaceWith(add)
      add.replaceWith(newGroup);newGroup.focus()
    },'btn subtle new-group')
    root.append(add)
  }
  return root
}
function dayDiff(a,b){return Math.round((Date.parse(a.slice(0,10))-Date.parse(b.slice(0,10)))/86400000)}
function dateShift(v,next){
  const [a,b]=dayRange(v)
  if(!a)return next
  const days=dayDiff(next,a),start=next+a.slice(10)
  return b?{start,end:plusDays(days,b.slice(0,10)+'T12:00')+b.slice(10)}:start
}
function calendar(ctx,timeline=false){
  const {db,v,rows}=ctx
  const c=column(db,v.date)||db.columns.find(c=>c.type==='date')
  if(!c)return div('empty-state',icon('calendar',26),L('请先添加日期属性','Add a Date property first'))
  const date=S.month[v.id]||new Date()
  const move=n=>{S.month[v.id]=n?new Date(date.getFullYear(),date.getMonth()+n,1):new Date();S.render('db:'+db.id)}
  const missing=rows.filter(p=>empty(cell(S.doc,p,c)))
  const root=div('calendar-layout'+(timeline?' timeline-view':''))
  const controls=div('calendar-controls',span('month-title',monthText(date)),grow(),
    missing.length?btn('calendar',L('无日期 ','No date ')+missing.length,(e,t)=>pop(t,[label(c.name),missing.map(p=>item(pageIcon(p),title(p),()=>ctx.open(p)))],{align:'right'}),'btn small subtle'):null,
    ib('left',L('上个月','Previous month'),()=>move(-1),'tiny',15),btn(null,L('今天','Today'),()=>move(0),'btn small'),ib('right',L('下个月','Next month'),()=>move(1),'tiny',15))
  root.append(controls)
  const weekStart=v.sunday?0:1
  if(timeline){
    const first=dayKey(new Date(date.getFullYear(),date.getMonth(),1))
    const days=new Date(date.getFullYear(),date.getMonth()+1,0).getDate()
    const grid=div('timeline-grid')
    grid.style.setProperty('--days',days)
    const axis=div('time-row time-top',div('time-name',column(db,'title').name))
    for(let i=1;i<=days;i++){
      const key=first.slice(0,-2)+String(i).padStart(2,'0')
      axis.append(btn(null,''+i,()=>!ctx.locked&&ctx.add({day:key}),'time-day'+(key===dayKey()?' current-day':''),key))
    }
    grid.append(axis)
    for(const p of rows){
      const [s,end]=dayRange(cell(S.doc,p,c)),e=end||s
      if(s&&(dayDiff(s,first)>=days||dayDiff(e,first)<0))continue
      const line=div('time-row',btn(pageIcon(p,16),title(p),()=>ctx.open(p),'time-name'))
      for(let i=1;i<=days;i++){
        const key=first.slice(0,-2)+String(i).padStart(2,'0')
        const slot=h('button',{class:'time-day'+(key===dayKey()?' current-day':''),'aria-label':key,onclick:()=>{
          if(!ctx.locked&&!p.locked)viewChange(ctx,()=>setCell(S.doc,p,c,dateShift(cell(S.doc,p,c),key)))
        }})
        dropTarget(ctx,slot,source=>setCell(S.doc,source,c,dateShift(cell(S.doc,source,c),key)))
        line.append(slot)
      }
      if(s){
        const start=clamp(dayDiff(s,first),0,days-1),last=clamp(dayDiff(e,first),0,days-1)
        const bar=btn(null,title(p),()=>ctx.open(p),'time-entry',dateLabel(cell(S.doc,p,c),c))
        bar.style.gridColumn=(start+2)+' / '+(Math.max(start,last)+3)
        if(!p.locked&&!ctx.locked)ctx.drag(p,bar)
        line.append(bar)
      }
      grid.append(line)
    }
    root.append(grid)
    if(!ctx.locked)root.append(btn('plus',L('新建页面','New page'),()=>ctx.add({day:first}),'btn subtle'))
    return root
  }
  const grid=div('calendar-grid',weekLabels(weekStart).map(l=>div('calendar-week',l)))
  const cells=calendarGrid(date,(d,key,other)=>{
    const here=rows.filter(p=>{
      const [start,end]=dayRange(cell(S.doc,p,c))
      return start&&start.slice(0,10)<=key&&(end||start).slice(0,10)>=key
    })
    const cellDiv=div('month-cell'+(other?' adjacent':'')+(dayKey()===key?' current-day':''),
      div('date-number',!ctx.locked?ib('plus',L('在此日期新建','New on this date'),()=>ctx.add({day:key}),'tiny',15):null,grow(),span('',d.getDate()===1?L((d.getMonth()+1)+'月1日',d.toLocaleDateString('en',{month:'short',day:'numeric'})):d.getDate())))
    cellDiv.dataset.day=key
    for(const p of here.slice(0,4))cellDiv.append(card(ctx,p,'calendar'))
    if(here.length>4)cellDiv.append(btn(null,'+'+(here.length-4)+L(' 条',' more'),(e,t)=>pop(t,here.map(p=>item(pageIcon(p),title(p),()=>ctx.open(p)))),'btn small subtle'))
    if(!ctx.locked)cellDiv.ondblclick=e=>{if(e.target===cellDiv)ctx.add({day:key})}
    dropTarget(ctx,cellDiv,p=>setCell(S.doc,p,c,dateShift(cell(S.doc,p,c),key)))
    return cellDiv
  },weekStart)
  grid.append(...cells);root.append(grid);return root
}
function chart(ctx){
  const {rows,v,db}=ctx
  const prop=column(db,v.group)
  const data=column(db,v.chartValue)
  const groups=groupBy(S.doc,rows,prop)
  const values=groups.map(([,items])=>data?calculate(items.map(p=>cell(S.doc,p,data)),'sum'):items.length)
  const max=Math.max(1,...values.map(Math.abs))
  const total=values.reduce((s,x)=>s+Math.abs(x),0)
  const palette=groups.map(([key],i)=>'var(--t-'+(prop?.options.find(o=>o.name===key)?.color||['blue','green','orange','purple','yellow','pink','red','brown','gray'][i%9])+')')
  const panel=div('chart-panel')
  panel.append(div('chart-title',data?data.name:L('记录数','Count'),prop?' · '+prop.name:''))
  if(!rows.length){panel.append(div('empty-state',L('暂无记录','No records')));return panel}
  const show=(idx,t)=>pop(t,[label(stringifyLabel(groups[idx][0])),...groups[idx][1].map(p=>item(pageIcon(p),title(p),()=>ctx.open(p)))],{width:280})
  const stringifyLabel=k=>k||L('无','None')
  const legend=div('chart-legend',groups.map(([key],i)=>btn(null,[h('span',{class:'dot',style:{background:palette[i]}}),groupLabel(ctx,prop,key),grow(),span('val',formatNumber(values[i],data))],(e,t)=>show(i,t),'legend-item')))
  if(v.chart==='donut'){
    const disk=div('donut',div('donut-core',span('donut-num',formatNumber(values.reduce((a,b)=>a+b,0),data)),span('muted',L('合计','Total'))))
    let offset=0
    const stops=values.map((n,i)=>{
      const previous=offset;offset+=Math.abs(n)/(total||1)*100
      return palette[i]+' '+previous+'% '+offset+'%'
    })
    disk.style.background=total?'conic-gradient('+stops.join(',')+')':'var(--hover)'
    panel.append(div('donut-view',disk,legend))
  }else if(v.chart==='line'){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('class','line-chart');svg.setAttribute('viewBox','0 0 620 216')
    const make=(name,attrs)=>{const node=document.createElementNS(svg.namespaceURI,name);for(const [k,val] of Object.entries(attrs))node.setAttribute(k,val);svg.append(node);return node}
    const lo=Math.min(...values,0),hi=Math.max(...values,1)
    for(let i=0;i<5;i++){
      const val=hi-(hi-lo)*i/4
      make('line',{x1:46,x2:606,y1:12+46*i,y2:12+46*i,stroke:'var(--border2)'})
      make('text',{x:36,y:16+46*i,'text-anchor':'end',fill:'currentColor','font-size':11}).textContent=Math.round(val*100)/100
    }
    const points=values.map((n,i)=>[50+548*i/Math.max(values.length-1,1),12+(hi-n)/(hi-lo)*184])
    make('polyline',{points:points.map(p=>p.join(',')).join(' '),fill:'none',stroke:'var(--blue-txt)','stroke-width':'2.3'})
    points.forEach(([cx,cy],i)=>{
      const dot=make('circle',{cx,cy,r:5,fill:palette[i],stroke:'var(--bg)','stroke-width':1.5,cursor:'pointer'})
      dot.onclick=e=>show(i,dot)
      const tip=document.createElementNS(svg.namespaceURI,'title')
      tip.textContent=stringifyLabel(groups[i][0])+' · '+values[i];dot.append(tip)
    })
    panel.append(svg,legend)
  }else{
    panel.append(div('bar-chart',groups.map(([key],i)=>btn(null,[div('bar-name',groupLabel(ctx,prop,key)),div('bar-space',h('div',{class:'bar-fill',style:{width:Math.abs(values[i])/max*100+'%',background:palette[i]}})),span('bar-value',formatNumber(values[i],data))],(e,t)=>show(i,t),'bar-item'))))
  }
  return panel
}
function form(ctx){
  const {db,cols}=ctx
  const root=h('form',{class:'data-form'})
  const formCols=cols.filter(c=>!readOnly.includes(c.type))
  const props={}
  const controls=div('stack form-fields')
  for(const c of formCols){
    let fieldNode
    const write=x=>props[c.id]=x
    if(c.type==='file'){
      fieldNode=div('file-input')
      const draw=()=>{
        fieldNode.replaceChildren(fileList(props[c.id],values=>{write(values);draw()}),
          btn('clip',L('添加文件','Add file'),(e,t)=>mediaPicker(t,'file',files=>{write([...(props[c.id]||[]),...files]);draw()},{multiple:true}),'btn border'))
      }
      draw()
    }else if(c.type==='check')fieldNode=checkbox(false,write,c.name)
    else if(c.type==='multi'||c.type==='relation'){
      const items=c.type==='multi'?c.options.map(o=>[o.name,o.name]):(S.doc.dbs[c.target]?.order||[]).map(id=>S.doc.pages[id]).filter(p=>p&&!p.trash).map(p=>[p.id,title(p)])
      fieldNode=div('form-multi',items.map(([k,text])=>h('label','row',checkbox(false,on=>{
        const arr=props[c.id]||[];write(on?[...arr,k]:arr.filter(x=>x!==k))
      },text),c.type==='multi'?labelFor(c,k):text)))
    }else if(tagTypes.includes(c.type))fieldNode=select([['',L('选择选项…','Select…'),{placeholder:true}],...c.options.map(o=>[o.name,o.name,{color:o.color}])],'',write,'input',{label:c.name})
    else if(c.type==='text')fieldNode=h('textarea',{class:'input',rows:3,oninput:e=>write(e.target.value)})
    else fieldNode=input('',c.type==='date'?'':c.name,value=>write(parseCell(S.doc,c,value)),{type:['number','date','email','url'].includes(c.type)?c.type:'text',step:c.type==='number'?'any':null,required:c.type==='title'?'':null})
    controls.append(div('form-field',div('form-title',typeIcon(c),c.name,c.type==='title'?span('danger','*'):null),fieldNode))
  }
  const submit=h('button',{type:'submit',class:'btn primary',disabled:ctx.locked},L('提交','Submit'))
  root.append(controls,submit)
  root.onsubmit=e=>{
    stop(e)
    if(ctx.locked)return
    const name=props.title?.trim()
    if(!name)return toast(L('请输入标题','A title is required'))
    delete props.title
    const p=ctx.add({title:name,props,template:null,silent:true})
    toast(L('记录已添加','Page added'),L('打开','Open'),()=>ctx.open(p))
  }
  if(ctx.locked)root.querySelectorAll('input,button,textarea,select').forEach(t=>t.disabled=true)
  return root
}
export function renderLayout(ctx){
  switch(ctx.v.layout){
    case 'calendar':return calendar(ctx)
    case 'timeline':return calendar(ctx,true)
    case 'chart':return chart(ctx)
    case 'form':return form(ctx)
    default:return cards(ctx)
  }
}
