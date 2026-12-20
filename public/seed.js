import {workspace,newPage,block,col,createDB,newView,row,plusDays} from './model.js'

export function exampleWorkspace(){
  const doc=workspace()
  function page(title,icon,parent,fields={}){
    const p=newPage(title,parent?.id??null,{icon,...fields})
    doc.pages[p.id]=p
    return p
  }
  function child(p){return block('page','',{page:p.id})}
  const hub=page('个人工作台','🧭',null,{id:'desk'})
  const library=page('收藏的文章与资料','📚',hub,{id:'library'})
  const projects=page('项目与任务','🗂️',hub,{id:'tasks',full:true})
  const notes=page('随手记','✍️',hub,{id:'jot'})
  const planning=page('一周计划','🗓️',hub,{id:'weekly'})
  const guide=page('使用指南','📖',null,{id:'guide'})
  const media=page('图片和视频','🎞️',guide,{id:'media'})
  const info=page('数据库与公式','🧮',guide,{id:'howtable'})
  const journal=page('读书笔记','📒',null,{id:'journal'})
  doc.home=library.id
  doc.favorites=[hub.id,projects.id]
  const tags=(str)=>str.split('|').map(pair=>{const [name,color]=pair.split(':');return {name,color}})
  const cols=[
    col('title','收藏内容',280),
    col('select','主题',125,{id:'topic',options:tags('产品设计:green|内容创作:orange|开发技术:blue|知识管理:pink|摄影:purple|工作方法:brown')}),
    col('select','形式',100,{id:'format',options:tags('文章:blue|教程:purple|开源项目:green|资源:gray|案例:yellow|文档:orange')}),
    col('select','阅读状态',115,{id:'state',options:tags('待读:yellow|阅读中:blue|已读:green|稍后再看:gray')}),
    col('url','原始入口',245,{id:'source'}),
    col('date','收藏日期',155,{id:'date'}),
    col('file','附件',200,{id:'files'}),
    col('multi','标签',170,{id:'tags',options:tags('入门:green|实用:purple|灵感:yellow')}),
    col('text','摘要',300,{id:'summary'})
  ]
  const hidden=['date','files','tags','summary']
  const table=createDB(doc,library,'阅读收藏清单',cols,[
    newView('table','全部收藏',{id:'reading',hidden:[...hidden]}),
    newView('table','待读',{id:'unread',hidden:[...hidden],filters:[{col:'state',op:'eq',value:'待读'}]})
  ])
  table.id='collection'
  const db=doc.dbs[table.db]
  library.blocks=[block('text','按主题或阅读状态筛选。点击「原始入口」查看原文。'),table,block()]
  const reading=[
    ['界面设计指南｜让信息层级更清晰','产品设计','文章','待读','https://developer.apple.com/design/human-interface-guidelines/','先确定页面中最重要的信息，再决定字号、留白和强调色。'],
    ['如何用网格与间距建立视觉秩序','产品设计','教程','待读','https://m3.material.io/foundations/layout/understanding-layout/overview','梳理内容区的对齐点。检查窄屏下的阅读顺序。'],
    ['Blender｜三维创作与动画工具','内容创作','开源项目','待读','https://www.blender.org/','整理常用的建模、灯光和镜头工具。'],
    ['拍摄前的准备与画面构图','摄影','教程','阅读中','https://www.adobe.com/creativecloud/photography/discover/photo-composition.html','拍同一个场景时，试试改变视点和主体位置。'],
    ['写作素材库与灵感收集','内容创作','资源','待读','https://www.gutenberg.org/','按作者和主题整理公版作品。'],
    ['在网页上使用可变字体','产品设计','文章','待读','https://web.dev/articles/variable-fonts','记录中英混排时不同字重的视觉差异。'],
    ['把日常任务做成可切换的看板','知识管理','教程','已读','https://www.notion.com/help/boards','任务状态可以作为分组依据，同一组任务也可以用表格查看。'],
    ['在浏览器里播放音频和视频','开发技术','文档','待读','https://developer.mozilla.org/zh-CN/docs/Web/Media','比较不同浏览器支持的封装格式。'],
    ['如何设计一张好用的资料表','知识管理','文章','待读','https://www.notion.com/help/tables','只把需要筛选和比较的信息放在列上，长篇笔记留在详情页。'],
    ['字体与配色参考','产品设计','资源','稍后再看','https://fonts.google.com/','为长文选择清晰的正文字体。'],
    ['开放的交互式图形案例集','开发技术','案例','待读','https://observablehq.com/@d3/gallery','看看如何展示一组数据在时间上的变化。'],
    ['从零整理自己的知识库','工作方法','教程','待读','https://www.notion.com/help/guides','从一个常用的索引页开始。'],
    ['代码版本管理与协作手册','开发技术','开源项目','已读','https://git-scm.com/book/zh/v2','梳理提交、分支和合并的使用场景。'],
    ['一份可以复用的项目模板','工作方法','案例','待读','https://www.notion.com/help/database-templates','收集每个项目都要回答的问题。'],
    ['关系与汇总如何连接两张表','知识管理','文档','阅读中','https://www.notion.com/help/relations-and-rollups','用关联连接项目与任务，用汇总统计完成度。']
  ]
  reading.forEach(([title,topic,format,state,source,summary],i)=>{
    row(doc,db,title,{topic,format,state,source,date:plusDays(-i),summary,tags:[['实用','灵感','入门'][i%3]]},
      {blocks:[block('h2','阅读笔记'),block('text',summary),block('h3','可以试一试'),block('todo','记下一个可以应用到自己项目的做法。'),block()]})
  })
  row(doc,db,'阅读笔记',{state:'待读'},{template:true,blocks:[block('h2','主要观点'),block(),block('h2','我的想法'),block(),block('todo','整理可实践的步骤')]})
  const taskBlock=createDB(doc,projects,'项目与任务',[
    col('title','任务',300),col('status','状态',152,{id:'status'}),
    col('select','优先级',112,{id:'priority',options:tags('高:red|中:yellow|低:blue')}),
    col('date','计划日期',220,{id:'when'}),col('number','预计小时',110,{id:'estimate'}),
    col('check','已复盘',100,{id:'done'}),col('relation','参考资料',250,{id:'reading',target:db.id}),
    col('formula','剩余小时',130,{id:'remaining',formula:'if(prop("状态") == "已完成", 0, prop("预计小时"))'})],
    [newView('board','看板',{group:'status',hidden:['reading','remaining','estimate','done','status']}),
      newView('table','任务清单',{calc:{estimate:'sum',remaining:'sum'}}),newView('calendar','日历',{date:'when'}),
      newView('timeline','时间线',{date:'when'}),newView('chart','任务分布',{group:'status',chart:'donut'})])
  projects.blocks=[taskBlock];projects.database=true
  const tasks=doc.dbs[taskBlock.db]
  ;['选定本周选题','整理插图素材','拍摄分镜草稿','整理阅读资料库','剪辑第一版视频','编辑文章大纲','复盘上次发布','制作封面初稿','记录读者反馈'].forEach((name,i)=>{
    row(doc,tasks,name,{status:['未开始','进行中','已完成'][Math.floor(i/3)],priority:['中','高','低'][i%3],
      when:{start:plusDays(4-i),end:plusDays(6-i)},estimate:i%4+1,done:i>6,reading:[db.order[i]]},
      {blocks:[block('h2','任务记录'),block('todo','准备素材'),block('todo','整理结果'),block()]})
  })
  const linked=block('database','',{linked:true,db:tasks.id,views:[newView('list','进行中',{filters:[{col:'status',op:'eq',value:'进行中'}],hidden:['status','reading','done','estimate','remaining']})]})
  hub.blocks=[block('h2','常用页面'),child(library),child(projects),child(notes),child(planning),block('divider'),linked,block()]
  notes.blocks=[block('quote','先记下来，稍后再整理。'),block('h2','灵感'),block('bullet','收集一路上拍到的店铺招牌，做一组城市字形图鉴。'),block('bullet','每周选一篇读过的文章，试着用三句话说清它的观点。'),block('h2','今天'),block('todo','把灵感归到不同的主题。'),block()]
  planning.blocks=[block('h2','本周想完成的事'),block('todo','整理收藏夹'),block('todo','读完一篇长文'),block('todo','完成一次户外拍摄'),block('h2','时间安排'),
    block('table','',{cells:[['时间','周一至周三','周四至周五','周末'],['上午','专注写作','项目收尾','户外拍摄'],['下午','资料整理','剪辑','复盘']],header:true,first:true,widths:[110,190,190,190]}),block()]
  journal.blocks=[block('h2','读完之后'),block('text','有哪些想法值得留下？'),block('number','印象最深的一句话'),block('number','与其他书的联系'),block('number','接下来想尝试的事'),block()]
  guide.blocks=[block('callout','所有示例都可以直接修改。编辑后会自动保存，工作区菜单里可以导出完整备份。',{emoji:'💡'}),block('h2','快速开始'),
    block('number','点击左侧「新建页面」。在空行输入 /，选择标题、待办、图片或数据库。'),
    block('number','选中一段文字可以加粗、标注颜色或插入链接。拖动左侧六个点调整段落顺序。'),
    block('number','按 ⌘ K 或 Ctrl K 搜索整个工作区。用 @ 提及其他页面。'),
    block('h2','进阶使用'),child(media),child(info),block('h2','数据保存'),
    block('text','浏览器版存储在当前设备的当前浏览器中。清除网站数据或结束无痕会话前，请先导出备份。'),
    block('text','私有版通过 SSH 连接服务器。两个入口互相独立，可以用完整备份迁移页面和附件。'),
    block('divider'),block('link','',{page:library.id}),block()]
  media.blocks=[block('text','把图片或视频拖进正文，或输入 /图片、/视频 选择本机文件。截图可以直接粘贴。'),block('h2','整理素材'),
    block('bullet','点击图片查看原图。拖动边缘改变宽度，在下方添加说明。'),
    block('bullet','视频可以在正文中播放。浏览器无法解码的文件仍能下载。'),
    block('bullet','在数据库中添加「文件和媒体」属性，或在画廊卡片中放置图片。'),block()]
  info.blocks=[block('h2','同一份内容，多种视图'),block('text','打开「项目与任务」，在看板里拖动任务，再切回表格查看状态。每个视图可以分别设置筛选、排序和分组。'),
    block('link','',{page:projects.id}),block('h2','用公式计算剩余工时'),block('code','if(prop("状态") == "已完成", 0, prop("预计小时"))',{language:'Formula'}),
    block('text','输入 prop("属性名") 引用一列。可以使用加减乘除、if、round、sum、length、contains、dateBetween 等函数。'),
    block('h2','连接不同数据库'),block('text','先建「关联」属性并选择目标数据库，再添加「汇总」属性。选择要统计的字段和计算方式。'),block()]
  return doc
}
