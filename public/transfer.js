import {S,title,change,replaceWorkspace,exportAll,flush,pageURL} from './state.js'
import {workspaceName,clone,workspace,uid,col,createDB,block,newPage,row,types,readOnly,display,dayKey,visibleCols,parseDelimited,delimited,inferType,parseCell,setCell,query,trashed,safeURL,pages} from './model.js'
import {plain,cleanHTML,parseMarkdown} from './rich.js'
import {$,h,div,span,append,btn,ib,item,field,label,line,note,input,select,modal,modalHead,closeModal,confirmAction,promptText,pickFiles,toast,L,download,fail,grow,copyText,sizeText} from './ui.js'
import {uniqueName,typeName} from './properties.js'
import {readZip,writeZip,directoryFiles} from './archive.js'
import {prepareMigration,saveMigration,exportEntries} from './migration.js'

function saveText(name,text,type='text/plain'){download(new Blob([text],{type:type+';charset=utf-8'}),name)}
function md(html,options){
  const root=div('')
  root.innerHTML=cleanHTML(html)
  function render(el){
    if(el.nodeType===3)return el.data
    const content=Array.from(el.childNodes).map(render).join('')
    switch(el.nodeName){
      case 'B':case 'STRONG':return '**'+content+'**'
      case 'I':case 'EM':return '*'+content+'*'
      case 'S':case 'STRIKE':case 'DEL':return '~~'+content+'~~'
      case 'A':{
        if(el.dataset.ref&&options?.relativePage){
          const ref=options.doc.pages[el.dataset.ref]
          const path=ref&&options.relativePage(ref)
          return path?'['+content+']('+path+')':content
        }
        return '['+content+']('+el.getAttribute('href')+')'
      }
      case 'BR':return '\n'
      case 'CODE':return '`'+content+'`'
      default:return content
    }
  }
  return render(root)
}
function mdTable(rows){
  if(!rows.length)return ''
  const line=r=>'| '+r.map(v=>String(v||'').replace(/\|/g,'\\|').replaceAll('\n','<br>')).join(' | ')+' |'
  return [line(rows[0]),line(rows[0].map(()=>'---')),...rows.slice(1).map(line)].join('\n')
}
function matrix(ctx){
  return [ctx.cols.map(c=>c.name),...ctx.rows.map(p=>ctx.cols.map(c=>display(S.doc,p,c)))]
}
function contextFor(b){
  const db=S.doc.dbs[b.db],v=b.views[0]
  return {db,v,b,cols:visibleCols(db,v),rows:query(S.doc,db,v)}
}
export function toMarkdown(p,options={}){
  const out=['# '+title(p),'']
  const doc=options.doc||S.doc
  if(p.db&&!options.relativePage)for(const c of doc.dbs[p.db]?.columns.slice(1)||[])out.push('- **'+c.name+'** '+display(doc,p,c))
  let n=0
  for(const b of p.blocks){
    const txt=md(b.html||'',options),pad='  '.repeat(b.depth||0)
    if(b.type!=='number')n=0
    let raw=txt
    switch(b.type){
      case 'h1':case 'h2':case 'h3':raw='#'.repeat(+b.type.slice(1))+' '+txt;break
      case 'todo':raw='- ['+(b.checked?'x':' ')+'] '+txt;break
      case 'bullet':raw='- '+txt;break
      case 'number':raw=(++n)+'. '+txt;break
      case 'quote':case 'callout':raw='> '+(b.emoji?b.emoji+' ':'')+txt;break
      case 'divider':raw='---';break
      case 'code':raw='```'+(b.language||'')+'\n'+plain(b.html)+'\n```';break
      case 'page':case 'link':{
        const dest=doc.pages[b.page]
        const href=dest&&!trashed(doc,dest)?(options.relativePage?options.relativePage(dest):pageURL(dest)):''
        raw=href?'['+title(dest)+']('+href+')':'';break
      }
      case 'bookmark':raw='['+b.name+']('+b.url+')';break
      case 'image':case 'video':case 'audio':case 'file':{
        const m=b.media
        if(m)raw=(b.type==='image'?'!':'')+'['+(b.caption||m.name)+']('+(options.media?options.media(m):m.url||(S.store.private?location.origin+'/api/assets/'+m.asset:'attachment:'+m.asset))+')'
        break
      }
      case 'database':{
        const db=doc.dbs[b.db]
        if(!db||db.trash||trashed(doc,doc.pages[db.page]))break
        if(options.database)raw='['+(db.title||'Database')+']('+options.database(db)+')'
        else{const ctx=S.context(b.id)||contextFor(b);raw='## '+ctx.db.title+'\n\n'+mdTable(matrix(ctx))}
        break
      }
      case 'table':raw=mdTable(b.cells.map(r=>r.map(v=>md(v,options))));break
      case 'toggle':raw='- '+txt;break
    }
    out.push(pad+raw)
  }
  return out.join('\n')
}
function exportCSV(ctx){
  saveText((ctx.db.title||'Database')+' - '+ctx.v.name+'.csv','\ufeff'+delimited(matrix(ctx),',',true),'text/csv')
}
function exportMenu(p){
  const dbs=p.blocks.filter(b=>b.type==='database'&&S.doc.dbs[b.db])
  const done=fn=>()=>{closeModal();fn()}
  modal([modalHead(L('导出','Export')),div('modal-body',
    item('page','Markdown · '+title(p),done(()=>saveText(title(p)+'.md',toMarkdown(p),'text/markdown'))),
    note(L('包含页面正文和可见表格。附件在 Markdown 里显示为链接。','Includes text and visible tables. Media is linked.')),
    dbs.map(b=>item('table','CSV · '+(S.doc.dbs[b.db].title||title(p)),done(()=>exportCSV(S.context(b.id)||contextFor(b))))),
    line(),item('archive',L('工作区 Markdown、CSV 和附件 (.zip)','Workspace Markdown, CSV & media (.zip)'),done(exportReadable)),
    note(L('可在其他笔记软件里打开。仅导出当前页面和数据库，不含回收站与历史。','For use in other apps. Includes active pages and databases. Excludes trash and history.')),
    item('download',L('完整工作区备份 (.ink)','Workspace backup (.ink)'),done(()=>exportAll().catch(fail))),
    note(L('包含全部页面、数据源、视图和上传的附件。','Includes all pages, databases, views and uploaded files.'))
  )],{width:450})
}
async function importBackup(file){
  try{
    if(S.team&&!S.team.info.canCreate)throw Error('需要成员权限才能导入工作区')
    await flush()
    const doc=await S.store.importBackup(file,(i,n)=>toast(L('导入附件 ','Importing files ')+(i+1)+' / '+n))
    const count=Object.values(doc.pages).filter(x=>!x.db&&!x.trash).length
    if(S.team)return confirmAction('将备份导入个人空间？',
      '将新增 '+count+' 个页面和 '+Object.keys(doc.dbs).length+' 个数据库。原有笔记保持不变。人员和共享权限需在导入后重新指定。',
      ()=>S.team.importCopy(doc).catch(fail),'导入副本')
    confirmAction(L('用备份替换此工作区？','Replace this workspace?'),
      div('stack',span('',L('备份包含 ','Backup contains ')+count+L(' 个页面，',' pages, ')+Object.keys(doc.dbs).length+L(' 个数据库。',' databases.')),
        note(L('当前内容会保留在工作区历史版本中。也可以先下载一份备份。','The current workspace is kept in version history. You may also download it first.')),
        btn('download',L('下载当前备份','Download current backup'),()=>exportAll().catch(fail),'btn border')),
      ()=>{replaceWorkspace(doc,L('导入备份','Imported backup'));S.navigate(S.doc.pages[doc.home]||Object.values(doc.pages).find(p=>!p.trash&&!p.db))},L('替换','Replace'),true)
  }catch(e){fail(e)}
}
function parseCSV(text,file){
  const first=text.split(/\r?\n/)[0]
  const sep=/\.tsv$/i.test(file.name)||first.includes('\t')?'\t':first.includes(';')&&!first.includes(',')?';':','
  const rows=parseDelimited(text,sep)
  if(!rows.length||!rows[0].length)throw Error(L('表格为空','Empty table'))
  const top=rows.shift().map((v,i)=>v.trim()||L('列 ','Column ')+(i+1))
  return {top,rows:rows.filter(r=>r.some(Boolean))}
}
function csvDialog(file,text,ctx){
  const {top,rows}=parseCSV(text,file)
  const db=ctx?.db
  const fields=top.map((name,i)=>{
    const known=db?.columns.find(c=>c.name===name&&!readOnly.includes(c.type)&&!['relation','file'].includes(c.type))
    const type=known?.type||(i?inferType(rows.slice(0,100).map(a=>a[i])):'title')
    return {name,type,target:known?.id||(!i&&db?'title':'')}
  })
  const typesList=Object.keys(types).filter(t=>!readOnly.includes(t)&&!['relation','file','title'].includes(t))
  const controls=div('csv-fields')
  function draw(){
    controls.replaceChildren(...fields.map((f,i)=>{
      const name=input(f.name,L('名称','Name'),v=>f.name=v)
      const kind=select((!db&&!i?['title']:typesList).map(k=>[k,typeName(k),{icon:types[k]?.[2]}]),f.type,next=>f.type=next,'input',{label:L('列类型','Column type')+' · '+f.name})
      const mapping=db?select([['',L('新建列','New property')],['skip',L('跳过','Skip')],...db.columns.filter(c=>!readOnly.includes(c.type)&&!['file','relation'].includes(c.type)).map(c=>[c.id,c.name,{icon:types[c.type]?.[2]}])],f.target,id=>{f.target=id;draw()},'input',{label:L('导入到','Import into')+' · '+f.name}):null
      return div('row',name,mapping,!f.target?kind:null)
    }))
  }
  function run(){
    closeModal()
    let target
    change(L('导入 CSV','Import CSV'),()=>{
      let table=db
      if(!table){
        target=newPage(file.name.replace(/\.[^.]*$/,''),null,{database:true,full:true})
        S.doc.pages[target.id]=target
        const block=createDB(S.doc,target,target.title,[])
        target.blocks=[block];table=S.doc.dbs[block.db]
      }
      const mapping=fields.map((f,i)=>{
        if(f.target==='skip')return null
        if(f.target)return table.columns.find(c=>c.id===f.target)
        const newCol=col(!db&&!i?'title':f.type==='title'?'text':f.type,uniqueName(table,f.name||top[i]))
        table.columns.push(newCol);return newCol
      })
      for(const cells of rows){
        const p=row(S.doc,table)
        cells.forEach((v,i)=>{if(mapping[i])setCell(S.doc,p,mapping[i],parseCell(S.doc,mapping[i],v))})
      }
    },!!ctx,ctx?.p||null)
    if(target)S.navigate(target)
    toast(L('导入了 ','Imported ')+rows.length+L(' 条记录',' pages'))
  }
  draw()
  modal([modalHead((db?L('合并 CSV','Merge CSV'):L('导入数据库','Import database'))+' · '+rows.length+L(' 行',' rows')),
    div('modal-body stack',note(L('第一行用作列名。检查列类型后导入。','First row is used for headers. Check each type before importing.')),controls),
    div('modal-foot',btn(null,L('取消','Cancel'),closeModal,'btn border'),btn(null,L('导入','Import'),run,'btn primary'))],{width:540})
}
async function chooseCSV(ctx){
  const [file]=await pickFiles('.csv,.tsv')
  if(!file)return
  try{csvDialog(file,await file.text(),ctx)}catch(e){fail(e)}
}
async function filesToNotes(files){
  const data=await Promise.all(files.map(async file=>[file,await file.text()]))
  let next
  change(L('导入笔记','Import notes'),()=>{
    for(const [file,text] of data){
      const head=text.match(/^# (.+)\r?\n/)
      const title=head?.[1]?.trim()||file.name.replace(/\.[^.]+$/,'')
      const p=newPage(title)
      p.blocks=parseMarkdown(head?text.slice(head[0].length).trimStart():text)
      S.doc.pages[p.id]=p
      next??=p
    }
  },false,null)
  if(next)S.navigate(next)
}
async function transferTask(caption,run){
  const controller=new AbortController(),progress=h('progress',{class:'transfer-meter',max:1,value:0})
  const count=span('meta',''),current=span('truncate grow','')
  const cancel=btn(null,L('取消','Cancel'),()=>{controller.abort();cancel.disabled=true},'btn border')
  const dlg=modal([div('modal-head',h('h2','',caption)),div('modal-body stack',div('row',current,count),progress),
    div('modal-foot',cancel)],{width:440,title:caption,strict:true,cls:'strict',focus:false})
  const update=(i,total,name,ratio=0)=>{
    progress.value=(i+ratio)/Math.max(total,1);count.textContent=(i+1)+' / '+total
    current.textContent=name
  }
  S.uploads=(S.uploads||0)+1
  try{return await run(controller.signal,update)}
  finally{S.uploads--;if(dlg.isConnected)closeModal()}
}
async function exportReadable(){
  try{
    const doc=clone(S.doc)
    const entries=exportEntries(doc,pages(doc),toMarkdown,display,delimited,id=>S.store.blob(id))
    if(!entries.length)return toast(L('没有可导出的页面','No pages to export'))
    const zip=await transferTask(L('正在打包 Markdown 和附件','Exporting Markdown & attachments'),
      (signal,update)=>writeZip(entries,update,signal))
    download(zip,workspaceName(doc)+'-'+new Date().toISOString().slice(0,10)+'.zip')
    toast(L('已打包 ','Packed ')+entries.length+L(' 个文件',' files'))
  }catch(e){fail(e)}
}
async function importExported(folder=false){
  closeModal()
  try{
    const chosen=await pickFiles(folder?'':'.zip',folder,folder)
    if(!chosen.length)return
    const label=folder?chosen[0].webkitRelativePath.split('/')[0]:chosen[0].name.replace(/\.zip$/i,'')
    const plan=await transferTask(L('正在读取笔记和表格','Reading notes and tables'),async(signal,update)=>{
      const src=folder?directoryFiles(chosen):await readZip(chosen[0])
      return prepareMigration(src,label,parseMarkdown,signal,(i,total,name)=>update(i-1,total,name,1))
    })
    const name=input(plan.root.title,L('导入页面名称','Import page title'))
    const max=S.store.config.maxDocument
    if(max&&new Blob([JSON.stringify(S.doc),JSON.stringify(plan.doc)]).size>max-1024){
      throw Error(L('文字和表格超过当前工作区容量，请拆成几次导入或调整元数据上限。','The combined notes exceed the workspace metadata limit. Adjust the limit or reduce the selection.'))
    }
    const save=async()=>{
      closeModal()
      try{
        plan.root.title=name.value.trim()||plan.root.title
        if(plan.media.length)await transferTask(L('导入引用的附件','Importing referenced files'),
          (signal,update)=>saveMigration(plan,S.store,signal,update))
        if(S.status==='conflict')throw Error(L('请先处理保存冲突','Resolve save conflicts first'))
        change(L('导入工作区','Import pages'),()=>{
          Object.assign(S.doc.pages,plan.doc.pages);Object.assign(S.doc.dbs,plan.doc.dbs)
          if(!S.doc.home)S.doc.home=plan.root.id
        },false,null)
        S.navigate(plan.root);await flush()
        toast(L('已添加到新页面，可撤销本次导入','Added as a new page. You can undo this import.'))
      }catch(e){fail(e)}
    }
    const rows=[[L('Markdown 文件','Markdown files'),plan.notes],[L('数据库','Databases'),plan.tables],
      [L('记录','Records'),plan.rows],[L('引用的附件','Referenced files'),plan.media.length+' · '+sizeText(plan.mediaBytes)]]
    modal([modalHead(L('导入为新页面','Import as new page')),div('modal-body stack',
      field(L('页面名称','Page title'),name),line(),
      rows.map(([key,n])=>div('row',span('',key),grow(),span('meta',n))),
      plan.root.columnLayout?note(L('已读取分栏布局、页面图标和数据库视图。','Column layout, icons and database views loaded.')):
        plan.notes>1?note(L('按目录还原页面层级。普通 Markdown 导出不包含原始封面、分栏和视图设置。','Folders restore the page hierarchy. Plain Markdown omits cover, column and view settings.')):null,
      plan.unresolved?note(plan.unresolved+L(' 个本地链接找不到文件，将保留原文。',' unresolved local links will remain as text.')):null,
      line(),note(S.store.private?L('点击「导入」后，页面和引用的文件会保存到私有服务器。','Import saves the pages and referenced files on your private server.'):
        L('页面和引用的文件会保存在当前浏览器中。','Pages and referenced files will be saved in this browser.'))),
      div('modal-foot',btn(null,L('取消','Cancel'),closeModal,'btn border'),btn(null,L('导入','Import'),save,'btn primary'))],{width:460,focus:name})
  }catch(e){fail(e)}
}
function importMenu(){
  const choose=async(type,many,fn)=>{
    closeModal()
    try{const files=await pickFiles(type,many);if(files.length)await fn(files)}catch(e){fail(e)}
  }
  modal([modalHead(L('导入','Import')),div('modal-body',
    item('archive',L('Notion 导出包 (.zip)','Notion export (.zip)'),()=>importExported()),
    item('upload',L('导入已解压的文件夹','Import an extracted folder'),()=>importExported(true)),
    note(L('请选择 Markdown & CSV 格式。会在新页面中还原层级、表格和引用的附件。导入前可查看数量。','Use Markdown & CSV. Preview the pages, tables and linked files before adding them under a new page.')),line(),
    item('page',L('Markdown 或纯文本','Markdown or plain text'),()=>choose('.md,.markdown,.txt',true,filesToNotes)),note(L('每个文件创建一个独立页面。','Each file becomes its own page.')),line(),
    item('table','CSV / TSV',()=>{closeModal();chooseCSV()}),note(L('导入为新的数据库。','Import as a new database.')),line(),
    item('archive',L('恢复 .ink 工作区备份','Restore .ink backup'),()=>choose('.ink',false,([file])=>importBackup(file))),
    note(L('恢复备份会替换整个工作区，导入前会再次确认。','Restore replaces the workspace after confirmation.')))],{width:440})
}
export function setupTransfer(){
  Object.assign(S,{export:exportMenu,exportCSV,exportReadable,importFiles:importMenu,mergeCSV:chooseCSV,copyMarkdown:p=>copyText(toMarkdown(p)),aiTools})
}

function aiTools(p){
  const hasServer=S.store.private
  const cli='python3 boundless.py'+(location.port&&location.port!=='18644'?' --port '+location.port:'')
  const example=(cmd,hint)=>div('tool-example',span('meta',hint),div('row',h('code','grow',cmd),ib('duplicate',L('复制','Copy'),()=>copyText(cmd),'tiny',16)))
  const db=p?.db||p?.blocks.find(b=>b.type==='database')?.db
  modal([modalHead(L('AI 工具与 Markdown','AI tools & Markdown')),div('modal-body stack',
    p?[item('duplicate',L('复制本页为 Markdown','Copy page as Markdown'),()=>S.copyMarkdown(p)),
      !p.database&&!p.locked?item('plus',L('将 Markdown 追加到本页','Append Markdown to page'),()=>{
        promptText(L('追加 Markdown','Append Markdown'),'',v=>{
          if(!v.trim())return
          const blocks=parseMarkdown(v)
          change(title(p),()=>{
            const last=p.blocks.at(-1)
            if(last?.type==='text'&&!last.html&&!last.columns)p.blocks.pop()
            p.blocks.push(...blocks)
          },true,p)
          S.jumpTo(p,blocks[0].id)
        },L('粘贴 AI 整理好的 Markdown 内容','Paste Markdown here'),true)
      }):null]:null,
    item('upload',L('从文件导入笔记','Import notes from files'),importMenu),
    line(),label(L('连接外部 AI 助手','Connect an external AI assistant')),
    hasServer?[
      note(L('在源代码目录运行。AI 可通过 MCP 搜索、读取和编辑笔记。只读命令仅提供查询工具。','Run in the source directory. MCP provides note tools to AI clients. Read-only mode exposes queries only.')),
      example(cli+' --read-only mcp',L('只读 MCP','Read-only MCP')),
      example(cli+' mcp',L('可编辑 MCP','Read and write MCP')),
      p?example(cli+' get '+p.id,L('读取当前页面和块 ID','Read this page and its block IDs')):null,
      db?example(cli+' query '+db,L('读取数据库','Query database')):null,
      example(cli+' openapi',L('导出接口定义','Export API schema')),
      note(L('编辑已有内容时请传入最新版本号。删除的页面会进入回收站。','Use the current revision to edit existing content. Deleted pages go to Trash.'))
    ]:note(L('此入口的数据留在浏览器中。可复制 Markdown 给 AI，或导出完整备份并在私有入口导入后使用 MCP。','Notes stay in this browser. Copy Markdown into your AI client, or transfer a backup to the private server to use MCP.'))
  )],{width:560})
}
