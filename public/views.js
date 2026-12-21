import {S,change,title,pageURL} from './state.js'
import {column,types,visibleCols,tagTypes,colors,readOnly,layouts,clone,uid,moveTo,dayKey,trashed,sourceBlock,copyPage,trashPage,row,activeFilters,filterLeaves} from './model.js'
import {$,$$,h,div,span,append,grow,icon,btn,ib,input,select,field,toggle,tag,checkbox,item,line,label,note,pop,dismiss,pos,modal,modalHead,closeModal,tip,toast,fail,copyText,promptText,confirmAction,stop,L,pref,preferences} from './ui.js'
import {typeIcon,typeName,viewChange,propertySettings,chooseColumnType,aggOptions} from './properties.js'
const ops={eq:['是','Is'],neq:['不是','Is not'],contains:['包含','Contains'],excludes:['不包含','Does not contain'],starts:['开头是','Starts with'],ends:['结尾是','Ends with'],gt:['大于','Greater than'],gte:['大于或等于','At least'],lt:['小于','Less than'],lte:['小于或等于','At most'],empty:['为空','Is empty'],notEmpty:['不为空','Is not empty'],checked:['已勾选','Checked'],unchecked:['未勾选','Unchecked'],last7:['过去 7 天','Past 7 days'],next7:['未来 7 天','Next 7 days']}
const dates=['date','created','updated']
Object.assign(ops,{thisWeek:['本周','This week'],thisMonth:['本月','This month'],lastMonth:['上月','Last month']})
const layoutName=x=>L(...layouts[x])
function operators(c){
  if(!c)return []
  if(c.type==='check')return ['checked','unchecked']
  let keys=['contains','excludes','eq','neq','starts','ends']
  if(['number','formula','rollup'].includes(c.type)||dates.includes(c.type))keys=['eq','neq','gt','gte','lt','lte']
  if(dates.includes(c.type))keys.push('last7','next7','thisWeek','thisMonth','lastMonth')
  if(['status','select'].includes(c.type))keys=['eq','neq']
  if(['multi','relation'].includes(c.type))keys=['contains','excludes']
  if(c.type==='file')keys=[]
  return [...keys,'empty','notEmpty']
}
function opText(key,c){
  if(dates.includes(c?.type)&&['gt','lt','gte','lte'].includes(key))return L(
    {gt:'晚于',lt:'早于',gte:'不早于',lte:'不晚于'}[key],{gt:'After',lt:'Before',gte:'On or after',lte:'On or before'}[key])
  return ops[key]?L(...ops[key]):''
}
const columnOptions=db=>db.columns.map(c=>[c.id,c.name])
const head=(text,back)=>div('head-row',back?ib('left',L('返回','Back'),back,'tiny',15):null,span('grow',text),ib('x',L('关闭','Close'),()=>dismiss(),'tiny',16))
function colPicker(ctx,r,run,allow=()=>true,caption=L('选择属性','Choose a property')){
  const results=div('menu-scroll')
  const q=input('',L('查找属性…','Find a property…'),draw)
  function draw(){
    results.replaceChildren(...ctx.db.columns.filter(c=>allow(c)&&c.name.toLowerCase().includes(q.value.trim().toLowerCase())).map(c=>item(typeIcon(c),c.name,()=>run(c))))
    if(!results.childElementCount)results.append(note(L('没有匹配的属性','No matching properties')))
    $('.item',results)?.classList.add('current')
  }
  draw()
  pop(r,[label(caption),div('pad',q),results],{width:242,focus:q,align:'right'})
}
function ruleEditor(db,f,redraw){
  const c=column(db,f.col)||db.columns[0]
  const fields=select(columnOptions(db),c.id,id=>{
    const next=column(db,id)
    f.col=id;f.op=operators(next)[0];f.value='';redraw()
  })
  const op=select(operators(c).map(k=>[k,opText(k,c)]),f.op,next=>{f.op=next;redraw()})
  let control
  const placeholder=L('值…','Value…')
  const set=v=>f.value=v
  const blank=['',L('选择值…','Choose…')]
  if(!['checked','unchecked','empty','notEmpty','last7','next7','thisMonth','lastMonth','thisWeek'].includes(f.op)){
    if(tagTypes.includes(c.type))control=select([blank,...c.options.map(o=>o.name)],f.value,set)
    else if(c.type==='relation'){
      const db=S.doc.dbs[c.target]
      control=select([blank,...(db?.order||[]).map(id=>S.doc.pages[id]).filter(p=>!trashed(S.doc,p)).map(p=>[p.id,title(p)])],f.value,set)
    }else if(dates.includes(c.type)){
      const relative=['today','yesterday','tomorrow'].includes(f.value)
      control=div('stack',select([['',L('指定日期','Exact date')],['today',L('今天','Today')],['yesterday',L('昨天','Yesterday')],['tomorrow',L('明天','Tomorrow')]],relative?f.value:'',v=>{set(v);redraw()}),relative?null:input(f.value,'',set,{type:'date'}))
    }else control=input(f.value,placeholder,set,{type:c.type==='number'?'number':'text'})
  }
  return [fields,op,control]
}
export function filters(ctx,target,c,mode='filters'){
  if(ctx.configLocked)return
  const {v,db}=ctx,r=pos(target),color=mode==='colors'
  const root={filters:clone(v[mode]||[]),logic:v.logic||'and'}
  function add(prop,group=root){
    group.filters.push({col:prop.id,op:operators(prop)[0],value:'',...color?{color:colors[(group.filters.length+4)%colors.length]}:{}})
  }
  if(c)add(c)
  if(!root.filters.length)return colPicker(ctx,r,prop=>filters(ctx,r,prop,mode),()=>true,color?L('按属性着色','Color by'):L('按属性筛选','Filter by'))
  const list=div('rules-list')
  let box
  const draw=()=>{list.replaceChildren();renderGroup(root,list,0);box?.reposition()}
  function renderGroup(group,container,depth){
    const {logic,filters:rules}=group
    rules.forEach((f,i)=>{
      const del=ib('x',f.filters?L('删除条件组','Remove group'):L('删除条件','Remove rule'),()=>{rules.splice(i,1);draw()},'tiny',15)
      const prefix=!i?span('logic',L('当','Where')):i===1&&!color?
        select([['and',L('且','And')],['or',L('或','Or')]],logic,next=>{group.logic=next;draw()},'logic-select'):
        span('logic',color?L('当','Where'):logic==='or'?L('或','Or'):L('且','And'))
      if(f.filters){
        const children=div('nested-rules')
        children.append(div('row',prefix,span('meta',L('条件组','Filter group')),grow(),del))
        renderGroup(f,children,depth+1)
        container.append(children)
        return
      }
      const fields=ruleEditor(db,f,draw)
      const colorPicker=color?div('color-pick',colors.map(n=>btn(null,n===f.color?icon('check',12):null,()=>{f.color=n;draw()},'swatch color-'+n,n))):null
      container.append(div('rule-group',div('rule',prefix,fields,del),colorPicker))
    })
    const another=btn('plus',color?L('添加颜色条件','Add rule'):L('添加筛选条件','Add filter'),()=>{add(db.columns[0],group);draw()},'btn subtle small')
    const nested=!color&&depth<3?btn('plus',L('添加条件组','Add filter group'),()=>{
      const child={logic:'or',filters:[]}
      add(db.columns[0],child);add(db.columns[0],child)
      rules.push(child);draw()
    },'btn subtle small'):null
    container.append(div('cluster',another,nested))
  }
  function save(){
    dismiss()
    const rules=activeFilters(root.filters)
    if(!color&&rules.length)S.showFilters.add(ctx.b.id)
    viewChange(ctx,()=>{v[mode]=rules;if(!color)v.logic=root.logic})
  }
  draw()
  box=pop(r,[head(color?L('条件颜色','Conditional color'):L('筛选','Filter')),list,line(),
    div('row pad',btn('trash',L('全部清除','Clear all'),()=>{root.filters.length=0;save()},'btn subtle small'),grow(),btn(null,L('取消','Cancel'),()=>dismiss(),'btn'),btn(null,L('完成','Done'),save,'btn primary'))],
    {width:548,align:'right',arrows:false,cls:'rules-pop'})
  box.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.target.tagName==='INPUT'){stop(e);save()}}
}
export function sorts(ctx,target,c){
  if(ctx.configLocked)return
  const {v,db}=ctx,r=pos(target),rules=clone(v.sorts)
  if(c&&!rules.find(s=>s.col===c.id))rules.push({col:c.id,desc:false})
  if(!rules.length)return colPicker(ctx,r,prop=>sorts(ctx,r,prop),()=>true,L('排序依据','Sort by'))
  const list=div('rules-list')
  function draw(){
    list.replaceChildren(...rules.map((s,i)=>div('sort-rule',
      ib('sortUp',L('提高优先级','Move up'),()=>{if(i){rules.splice(i-1,0,...rules.splice(i,1));draw()}},'tiny',14),
      select(columnOptions(db),s.col,id=>s.col=id),
      select([['asc',L('升序','Ascending')],['desc',L('降序','Descending')]],s.desc?'desc':'asc',next=>s.desc=next==='desc'),
      ib('x',L('移除','Remove'),()=>{rules.splice(i,1);draw()},'tiny',15))))
  }
  const save=()=>{dismiss();viewChange(ctx,()=>v.sorts=rules)}
  draw()
  const box=pop(r,[head(L('排序','Sort')),list,btn('plus',L('添加排序','Add sort'),()=>{
    const prop=db.columns.find(c=>!rules.some(s=>s.col===c.id))
    if(prop)rules.push({col:prop.id,desc:false})
    draw();box.reposition()
  },'btn subtle'),line(),div('pad row',btn('trash',L('全部清除','Clear all'),()=>{rules.length=0;save()},'btn subtle small'),grow(),btn(null,L('完成','Done'),save,'btn primary'))],{width:410,align:'right',arrows:false})
}
function groups(ctx,target,callback){
  const r=pos(target),{v,db}=ctx
  const set=id=>{viewChange(ctx,()=>{v.group=id;v.collapsed=[]});callback?.()}
  pop(r,[head(L('分组依据','Group by'),callback),!['board','chart'].includes(v.layout)?item('x',L('不分组','None'),()=>set(''),!v.group?icon('check',15):null):null,
    db.columns.filter(c=>!['file'].includes(c.type)).map(c=>item(typeIcon(c),c.name,()=>set(c.id),c.id===v.group?icon('check',15):null)),
    line(),toggle(L('隐藏空白分组','Hide empty groups'),v.hideEmpty??v.layout!=='board',x=>viewChange(ctx,()=>v.hideEmpty=x))],{align:'right',width:252})
}
function properties(ctx,target,mode='visibility'){
  const r=pos(target),{db,v}=ctx
  const edit=mode==='edit',again=()=>properties(ctx,r,mode)
  function toggleCol(c){
    viewChange(ctx,()=>v.hidden=v.hidden.includes(c.id)?v.hidden.filter(id=>id!==c.id):[...v.hidden,c.id]);again()
  }
  const cols=edit?db.columns:[...visibleCols(db,v),...db.columns.filter(c=>v.hidden.includes(c.id)&&c.type!=='title')]
  const list=div('menu-scroll')
  const search=input('',L('搜索属性…','Find properties…'),draw)
  function draw(){
    list.replaceChildren()
    for(const c of cols.filter(c=>c.name.toLowerCase().includes(search.value.toLowerCase()))){
      const hidden=v.hidden.includes(c.id),fixed=!edit&&c.type==='title'
      const button=item(typeIcon(c),c.name,()=>edit?propertySettings(ctx,c,r):!fixed&&toggleCol(c),
        edit?icon('right',14):fixed?icon('lock',14):icon(hidden?'hidden':'eye',16))
      if(hidden&&!edit)button.classList.add('dim-text')
      list.append(button)
    }
  }
  draw()
  pop(r,[head(edit?L('编辑属性','Edit properties'):L('属性可见性','Property visibility'),()=>settings(ctx,r)),
    div('pad',search),!edit?div('row',btn(null,L('全部显示','Show all'),()=>{viewChange(ctx,()=>v.hidden=[]);again()},'btn small subtle'),grow(),
    btn(null,L('全部隐藏','Hide all'),()=>{viewChange(ctx,()=>v.hidden=db.columns.filter(c=>c.type!=='title').map(c=>c.id));again()},'btn small subtle')):null,
    list,line(),item('plus',L('新建属性','New property'),()=>chooseColumnType(ctx,r))],{width:278,align:'right',focus:search})
}
function layoutOptions(ctx){
  const {db,v,b}=ctx
  const options=[]
  const save=(key,value)=>viewChange(ctx,()=>v[key]=value)
  options.push(field(L('打开页面的方式','Open pages in'),select([['side',L('侧边预览','Side peek')],['center',L('居中预览','Center peek')],['full',L('整页','Full page')]],v.peek||'side',x=>save('peek',x))))
  if(v.layout==='table')options.push(toggle(L('全部列自动换行','Wrap all columns'),v.wrapAll,x=>viewChange(ctx,()=>{v.wrapAll=x;v.wrap={}}),'wrap'),
    toggle(L('垂直分隔线','Vertical lines'),v.lines!==false,x=>save('lines',x),'panel'),
    toggle(L('显示行号','Show row numbers'),v.rowNumbers,x=>save('rowNumbers',x),'hash'),
    toggle(L('紧凑行高','Compact rows'),v.compact,x=>save('compact',x),'list'))
  if(['gallery','board'].includes(v.layout)){
    options.push(field(L('卡片预览','Card preview'),select([['none',L('无','None')],['cover',L('页面封面','Page cover')],['content',L('页面内容','Page content')],...db.columns.filter(c=>c.type==='file').map(c=>[c.id,c.name])],
      v.preview??(v.layout==='gallery'?'content':'none'),x=>save('preview',x))),
      field(L('卡片大小','Card size'),select([['small',L('小','Small')],['medium',L('中','Medium')],['large',L('大','Large')]],v.cardSize||'medium',x=>save('cardSize',x))),
      toggle(L('完整显示图片','Fit image'),v.fit,x=>save('fit',x)))
  }
  if(['calendar','timeline'].includes(v.layout)){
    const props=db.columns.filter(c=>c.type==='date')
    options.push(field(L('日期属性','Show by'),select(props.map(c=>[c.id,c.name]),v.date||props[0]?.id,id=>save('date',id))),
      toggle(L('周日为一周开始','Start week on Sunday'),v.sunday,x=>save('sunday',x)))
  }
  if(v.layout==='chart'){
    options.push(field(L('图表类型','Chart type'),select([['bar',L('柱状图','Bar')],['donut',L('环形图','Donut')],['line',L('折线图','Line')]],v.chart||'bar',x=>save('chart',x))),
      field(L('统计值','Measure'),select([['',L('记录数','Count')],...db.columns.filter(c=>['number','formula','rollup'].includes(c.type)).map(c=>[c.id,L('求和 · ','Sum · ')+c.name])],v.chartValue||'',x=>save('chartValue',x))))
  }
  if(!ctx.p.database&&!ctx.expanded)options.push(toggle(L('显示数据库标题','Show database title'),!b.hideTitle,x=>viewChange(ctx,()=>b.hideTitle=!x)))
  return options
}
function layoutsMenu(ctx,target,adding=false){
  const r=pos(target),{v,b,db}=ctx
  const choose=kind=>{
    if(adding){
      let name=layoutName(kind)
      for(let i=2;b.views.some(v=>v.name===name);i++)name=layoutName(kind)+' '+i
      viewChange(ctx,()=>{
        const next=S.configureView(db,kind,name)
        b.views.push(next);pref.views[b.id]=next.id;preferences()
      })
    }else{
      viewChange(ctx,()=>{
        const config=S.configureView(db,kind)
        if(!v.group&&config.group)v.group=config.group
        if(!v.date&&config.date)v.date=config.date
        v.layout=kind
      })
    }
  }
  pop(r,[head(adding?L('添加视图','New view'):L('布局','Layout'),adding?null:()=>settings(ctx,r)),
    div('layout-choices',Object.keys(layouts).map(k=>btn(k,layoutName(k),()=>{dismiss();choose(k)},'layout-choice '+(!adding&&v.layout===k?'selected':''),'',23))),
    !adding?[line(),layoutOptions(ctx)]:null],{width:309,sheet:true,align:'right'})
}
function copyLink(ctx){
  const {b,v,p}=ctx
  copyText(pageURL(p,{block:b.id,view:v.id}))
}
function viewOptions(ctx,target){
  const r=pos(target),{p,b,v,db}=ctx
  pop(r,[
    item('settings',L('编辑视图','Edit view'),()=>settings(ctx,r)),
    !ctx.configLocked?[item('pen',L('重命名','Rename'),()=>promptText(L('视图名称','View name'),v.name,name=>{if(name.trim())viewChange(ctx,()=>v.name=name.trim())})),
    item('duplicate',L('复制视图','Duplicate view'),()=>{
      viewChange(ctx,()=>{
        const other={...clone(v),id:uid(),name:v.name+L(' 副本',' copy')}
        b.views.splice(b.views.indexOf(v)+1,0,other)
        pref.views[b.id]=other.id;preferences()
      })
    })]:null,
    item('link',L('复制视图链接','Copy link to view'),()=>copyLink(ctx)),
    item('download',L('导出视图为 CSV','Export view as CSV'),()=>S.exportCSV(ctx)),
    !ctx.configLocked&&b.views.length>1?[line(),item('trash',L('删除视图','Delete view'),()=>confirmAction(L('删除视图？','Delete view?'),
      L('记录会保留在其他视图中。','Records will stay available in other views.'),()=>viewChange(ctx,()=>{
        b.views=b.views.filter(x=>x.id!==v.id);pref.views[b.id]=b.views[0].id;preferences()
      }),L('删除','Delete'),true),null,'danger')]:null
  ],{width:220,sheet:true})
}
function subitems(ctx,r){
  const {db,v}=ctx
  const nested=['table','list'].includes(v.layout)
  const options=[...(nested?[['nested',L('折叠嵌套','Nested in toggle')]]:[]),
    ['flat',L('平铺所有项目','Flattened list')],['parents',L('仅父项目','Parent items only')],['children',L('仅子项目','Sub-items only')]]
  const current=v.subitems||'nested'
  pop(r,[head(L('子项目','Sub-items'),()=>settings(ctx,r)),label(L('在此视图中显示','Show in this view')),
    options.map(([id,text])=>item('list',text,()=>viewChange(ctx,()=>{db.subitems=true;v.subitems=id}),
      db.subitems&&id===(!nested&&current==='nested'?'flat':current)?icon('check',15):null)),
    line(),note(L('点击行首六点添加子项目。按住 Alt 拖动记录到父项目也能建立层级。父项目进入回收站时，子项目会一起隐藏。','Use row options or Alt-drag a record onto its parent. Trashing a parent hides its sub-items.'))],
    {width:280,align:'right'})
}
export function settings(ctx,target){
  const r=pos(target),{p,b,v,db}=ctx
  const name=input(v.name,L('视图名称','View name'),null,{readOnly:ctx.configLocked,onkeydown:e=>{if(e.key==='Enter'){stop(e);dismiss()}}})
  const source=sourceBlock(S.doc,db)
  pop(r,[head(L('视图设置','View settings')),
    div('row pad',icon(v.layout,17),name),
    !ctx.configLocked?[
      item('gallery',L('布局','Layout'),()=>layoutsMenu(ctx,r),layoutName(v.layout)),
      item('eye',L('属性可见性','Property visibility'),()=>properties(ctx,r),String(visibleCols(db,v).length)),
      item('filter',L('筛选','Filter'),()=>filters(ctx,r),v.filters.length?String(v.filters.length):icon('right',14)),
      toggle(L('显示筛选和排序栏','Show filter and sort bar'),v.showRules,value=>viewChange(ctx,()=>v.showRules=value),'list'),
      item('sort',L('排序','Sort'),()=>sorts(ctx,r),v.sorts.length?String(v.sorts.length):icon('right',14)),
      item('group',L('分组','Group'),()=>groups(ctx,r),column(db,v.group)?.name||icon('right',14)),
      item('list',L('子项目','Sub-items'),()=>subitems(ctx,r),icon('right',14)),
      item('palette',L('条件颜色','Conditional color'),()=>filters(ctx,r,null,'colors'),v.colors?.length?String(v.colors.length):icon('right',14))]:null,
    item('link',L('复制视图链接','Copy link to view'),()=>copyLink(ctx)),
    line(),label(L('数据源设置','Data source settings')),
    item('table',L('来源','Source'),()=>S.navigate(S.doc.pages[db.page],{block:source?.id}),db.title||title(S.doc.pages[db.page])),
    S.store.private?item('id',L('复制数据库 ID','Copy database ID'),()=>copyText(db.id)):null,
    !ctx.configLocked?item('settings',L('编辑属性','Edit properties'),()=>properties(ctx,r,'edit'),icon('right',14)):null,
    !ctx.locked&&!S.doc.pages[db.page]?.locked?toggle(L('锁定数据库','Lock database'),db.locked,x=>{dismiss();viewChange(ctx,()=>db.locked=x)},'lock'):null,
    line(),!ctx.configLocked?item('upload',L('合并 CSV','Merge with CSV'),()=>S.mergeCSV(ctx)):null,
    item('download',L('导出 CSV','Export CSV'),()=>S.exportCSV(ctx))
  ],{width:293,sheet:true,align:'right',close:reason=>{if(!ctx.configLocked&&reason!=='escape'&&name.value.trim()&&name.value.trim()!==v.name)viewChange(ctx,()=>v.name=name.value.trim())}})
}
export function newOptions(ctx,target){
  const {db}=ctx,r=pos(target)
  const templates=db.templates.map(id=>S.doc.pages[id]).filter(p=>p&&!p.trash)
  const more=(p,t)=>pop(t,[
    item('pen',L('编辑模板','Edit template'),()=>ctx.open(p)),
    item('check',db.default===p.id?L('取消默认','Remove default'):L('设为默认','Set as default'),()=>viewChange(ctx,()=>db.default=db.default===p.id?'':p.id)),
    item('duplicate',L('创建副本','Duplicate'),()=>viewChange(ctx,()=>copyPage(S.doc,p,{title:title(p)+L(' 副本',' copy')}))),
    item('trash',L('删除模板','Delete template'),()=>viewChange(ctx,()=>{trashPage(S.doc,p);if(db.default===p.id)db.default=''}),null,'danger')
  ],{width:200,align:'right'})
  pop(r,[label(L('新建记录','New page')),item('blank',L('空白页面','Empty page'),()=>ctx.add({template:null})),line(),
    label(L('模板','Templates')),templates.map(p=>div('option-line',
      item('page',title(p),()=>ctx.add({template:p}),p.id===db.default?L('默认','Default'):null),
      !ctx.configLocked?ib('more',L('模板选项','Template options'),(e,t)=>more(p,t),'tiny',16):null)),
    !ctx.configLocked?item('plus',L('新建模板','New template'),()=>{
      let p
      viewChange(ctx,()=>p=row(S.doc,db,'',{}, {template:true}))
      ctx.open(p,{focus:true})
    }):null],{width:265,sheet:true,align:'right'})
}
function selectView(ctx,view){
  pref.views[ctx.b.id]=view.id;preferences();S.cell=null;S.rows.delete(ctx.b.id)
  S.render('db:'+ctx.db.id)
}
function mobileViews(ctx,target){
  const {b,v,p}=ctx,r=pos(target)
  pop(r,[
    label(L('切换视图','Switch view')),
    b.views.map(view=>item(view.layout,view.name,()=>{
      if(view.id!==v.id)selectView(ctx,view)
    },view.id===v.id?icon('check',18):null)),
    !ctx.configLocked?item('plus',L('添加视图','Add view'),()=>layoutsMenu(ctx,r,true)):null,
    line(),item('more',L('当前视图选项','Current view options'),()=>viewOptions(ctx,r)),
    !p.database?item(ctx.expanded?'minimize':'maximize',ctx.expanded?L('返回页面','Back to page'):L('展开为整页','Expand as full page'),()=>S.expandDB(p,b)):null
  ],{width:268,sheet:true})
}
export function toolbar(ctx){
  const {p,b,v,db}=ctx
  const tabs=div('db-tabs')
  for(const view of b.views){
    const changeView=()=>selectView(ctx,view)
    const t=btn(view.layout,view.name,(e,t)=>view.id===v.id?viewOptions(ctx,t):changeView(),'view-tab'+(view.id===v.id?' active':''),'',16)
    t.dataset.view=view.id;t.setAttribute('role','tab');t.setAttribute('aria-selected',view.id===v.id)
    t.oncontextmenu=e=>{stop(e);if(view.id!==v.id)changeView();viewOptions({...ctx,v:view},e)}
    if(!ctx.configLocked){
      t.draggable=true
      t.ondragstart=e=>{S.drag={type:'view',id:b.id,view};e.stopPropagation();e.dataTransfer.setData('text/plain',view.name)}
      t.ondragend=()=>S.drag=null
      t.ondragover=e=>{if(S.drag?.type==='view'&&S.drag.id===b.id){stop(e);t.classList.add('drop-over')}}
      t.ondragleave=()=>t.classList.remove('drop-over')
      t.ondrop=e=>{
        const d=S.drag
        if(d?.type!=='view'||d.id!==b.id)return
        stop(e);S.drag=null;t.classList.remove('drop-over')
        viewChange(ctx,()=>moveTo(b.views,d.view,view,e.clientX>pos(t).left+pos(t).width/2))
      }
    }
    tabs.append(t)
  }
  if(!ctx.configLocked)tabs.append(ib('plus',L('添加视图','Add view'),(e,t)=>layoutsMenu(ctx,t,true),'add-view',17))
  const actions=div('db-actions')
  const search=ib('search',L('搜索','Search'),()=>{S.query[b.id]='';S.render('db:'+db.id);queueMicrotask(()=>$('.database[data-block="'+b.id+'"] .db-search input')?.focus())},'search-action')
  if(S.query[b.id]!=null){
    const close=()=>{delete S.query[b.id];S.render('db:'+db.id)}
    const field=input(S.query[b.id],L('搜索…','Search…'),txt=>{
      S.query[b.id]=txt;S.limits[b.id]=100
      S.redrawRows(ctx)
    },{onkeydown:e=>{if(e.key==='Escape'){stop(e);close()}},class:'plain-input'})
    actions.append(div('db-search',icon('search',16),field,ib('x',L('关闭搜索','Close search'),close,'tiny',14)))
  }
  if(!ctx.configLocked){
    append(actions,ib('filter',L('筛选','Filter'),(e,t)=>filters(ctx,t),v.filters.length?'blue':'',17),
      ib('sort',L('排序','Sort'),(e,t)=>sorts(ctx,t),'sort-action'+(v.sorts.length?' blue':''),17))
  }
  if(S.query[b.id]==null)actions.append(search)
  if(!p.database)actions.append(ib(ctx.expanded?'minimize':'maximize',ctx.expanded?L('返回页面','Back to page'):L('展开为整页','Expand as full page'),()=>S.expandDB(p,b),'expand-action',17))
  actions.append(ib(ctx.configLocked?'lock':'settings',L('视图设置','View settings'),(e,t)=>settings(ctx,t),'',18))
  if(!ctx.locked&&v.layout!=='form'){
    actions.append(div('new-split',btn('plus',L('新建','New'),()=>ctx.add(),'new-record'),ib('down',L('更多新建选项','More add options'),(e,t)=>newOptions(ctx,t),'new-arrow',15)))
  }
  const picker=btn(v.layout,v.name,(e,t)=>mobileViews(ctx,t),'mobile-view')
  picker.append(icon('down',15))
  picker.setAttribute('aria-haspopup','dialog')
  picker.setAttribute('aria-label',L('切换视图，当前为','Switch view, current view ')+v.name)
  const row=div('toolbar',tabs,picker,actions)
  const bar=div('db-toolbar',row)
  if(S.showFilters.has(b.id)||v.showRules){
    const chips=div('rule-chips')
    for(const f of v.filters){
      if(f.filters){
        chips.append(btn('filter',filterLeaves(f.filters).length+L(' 个条件',' filters')+' · '+(f.logic==='or'?L('任一','Any'):L('全部','All')),(e,t)=>filters(ctx,t),'pill filter-chip','',14))
        continue
      }
      const c=column(db,f.col)
      let value=f.value??''
      if(c?.type==='relation'&&value)value=title(S.doc.pages[value])
      if(dates.includes(c?.type))value=({today:L('今天','Today'),tomorrow:L('明天','Tomorrow'),yesterday:L('昨天','Yesterday')})[value]||value
      if(c)chips.append(btn('filter',c.name+' '+opText(f.op,c)+' '+value,(e,t)=>filters(ctx,t),'pill filter-chip','',14))
    }
    for(const s of v.sorts)chips.append(btn(s.desc?'desc':'asc',column(db,s.col)?.name,(e,t)=>sorts(ctx,t),'pill filter-chip','',14))
    if(!ctx.configLocked)chips.append(btn('plus',L('筛选','Filter'),(e,t)=>filters(ctx,t),'btn small subtle'))
    if(!ctx.configLocked)chips.append(ib('x',L('收起条件','Hide rules'),()=>{S.showFilters.delete(b.id);viewChange(ctx,()=>v.showRules=false)},'tiny',14))
    bar.append(chips)
  }
  queueMicrotask(()=>{
    const active=$('.active',tabs)
    if(active&&(active.offsetLeft<tabs.scrollLeft||active.offsetLeft+active.offsetWidth>tabs.scrollLeft+tabs.clientWidth))tabs.scrollLeft=Math.max(0,active.offsetLeft-5)
  })
  return bar
}
export function setupViews(){
  Object.assign(S,{filters,sorts,groups,properties,viewSettings:settings,addView:(ctx,t)=>layoutsMenu(ctx,t,true)})
}
