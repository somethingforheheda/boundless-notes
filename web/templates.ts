import {S,change,title} from './state.js'
import {newPage,block,createDB,col,newView,row,setCell,dayKey,plusDays} from './model.js'
import {div,span,h,btn,ib,icon,input,modal,modalHead,closeModal,toast,L,grow,pref} from './ui.js'
import {animateUI} from './motion.js'

export const TEMPLATES=[
  {
    id:'daily',
    category:'个人',
    categoryEn:'Personal',
    icon:'📔',
    name:'每日复盘与计划',
    nameEn:'Daily Plan & Review',
    desc:'用三段式结构开启高效一天：今日聚焦、待办清单与晚间复盘。',
    descEn:'Focus, tasks and evening reflections in one clean daily sheet.',
    hasDb:false,
    preview:['💡 今日最重要的一件事（MIT）','☐ 完成核心任务 1 / 2 / 3','• 工作进展与灵感随记','• 今日收获与明日改进'],
    build(doc,p){
      p.title=p.title||dayKey()+' '+L('每日计划','Daily Plan')
      p.icon=p.icon||'📔'
      p.blocks=[
        block('callout',L('今天最重要的一件事：聚焦核心目标，减少上下文切换。','Most important task today: stay focused on what matters most.'),{emoji:'🎯'}),
        block('h2',L('今日待办','Today\'s Tasks')),
        block('todo',L('完成优先级最高的核心任务','Complete the top priority task')),
        block('todo',L('跟进团队消息与关键评论','Follow up on key messages')),
        block('todo',L('整理并同步当日进展','Document today\'s progress')),
        block('h2',L('工作日志与笔记','Notes & Highlights')),
        block('bullet',L('关键进展与数据记录','Key progress and takeaways')),
        block('h2',L('晚间复盘','Evening Reflection')),
        block('bullet',L('今天做得最好的事：','What went well:')),
        block('bullet',L('明天可以改进的地方：','What to improve tomorrow:')),
      ]
    },
  },
  {
    id:'meeting',
    category:'团队协作',
    categoryEn:'Team',
    icon:'📝',
    name:'会议纪要',
    nameEn:'Meeting Notes',
    desc:'标准化的会议背景、议题讨论、决策记录与带责任人的行动项清单。',
    descEn:'Structured agenda, decisions and owner-assigned action items.',
    hasDb:false,
    preview:['📋 时间 / 参会人 / 会议目标','• 议题清单与背景材料','> 关键共识与最终决策','☐ 行动项 · 负责人 · 截止时间'],
    build(doc,p){
      p.title=p.title||L('会议纪要','Meeting Notes')+' · '+dayKey()
      p.icon=p.icon||'📝'
      p.blocks=[
        block('callout',L('日期：'+dayKey()+' ｜ 参会人：@团队成员 ｜ 会议目标：对齐下阶段计划','Date: '+dayKey()+' | Attendees: @team | Goal: Align next steps'),{emoji:'📅'}),
        block('h2',L('议题清单','Agenda')),
        block('bullet',L('同步当前项目状态与阻塞项','Review current status and blockers')),
        block('bullet',L('讨论重点方案与资源分配','Discuss key options and ownership')),
        block('h2',L('讨论要点与决策','Notes & Decisions')),
        block('quote',L('结论摘要：在此记录最终拍板的方案与原因。','Decision summary: record final choices and context.')),
        block('h2',L('行动项','Action Items')),
        block('todo',L('输出详细方案并分享给相关成员','Draft detailed plan and share with team')),
        block('todo',L('确认上线排期与验收清单','Confirm timeline and acceptance checklist')),
      ]
    },
  },
  {
    id:'roadmap',
    category:'项目管理',
    categoryEn:'Projects',
    icon:'🗺️',
    name:'项目路线图',
    nameEn:'Project Roadmap',
    desc:'内置「表格 + 看板」双视图里程碑数据库，适合产品规划与版本排期。',
    descEn:'Includes an inline milestone database with Table and Kanban Board views.',
    hasDb:true,
    preview:['🎯 季度目标与关键里程碑概览','🗂️ 内联数据库：里程碑与任务（表格 / 状态看板）','• 状态、优先级、阶段、截止日期字段开箱即用'],
    build(doc,p){
      p.title=p.title||L('项目路线图','Project Roadmap')
      p.icon=p.icon||'🗺️'
      p.full=true
      const cTitle=col('title',L('里程碑 / 事项','Milestone'))
      const cStatus=col('status',L('状态','Status'))
      const cPrio=col('select',L('优先级','Priority'),120,{options:[{name:'P0',color:'red'},{name:'P1',color:'orange'},{name:'P2',color:'blue'}]})
      const cPhase=col('select',L('阶段','Phase'),130,{options:[{name:L('规划','Planning'),color:'purple'},{name:L('开发','Build'),color:'blue'},{name:L('发布','Launch'),color:'green'}]})
      const cDue=col('date',L('截止日期','Target Date'))
      const dbBlock=createDB(doc,p,L('里程碑与任务','Milestones'),[cTitle,cStatus,cPrio,cPhase,cDue],[
        newView('table',L('全部里程碑','All Milestones')),
        newView('board',L('按状态看板','Status Board'),{group:cStatus.id}),
      ])
      const db=doc.dbs[dbBlock.db]
      const samples=[
        [L('需求评审与方案冻结','Spec review & sign-off'),L('已完成','Done'),'P0',L('规划','Planning'),dayKey()],
        [L('核心功能开发与联调','Core feature implementation'),L('进行中','In progress'),'P0',L('开发','Build'),plusDays(7)],
        [L('灰度验证与全量发布','Beta rollout & launch'),L('未开始','Not started'),'P1',L('发布','Launch'),plusDays(14)],
      ]
      for(const [name,st,pr,ph,due] of samples){
        const r=row(doc,db,name)
        setCell(doc,r,cStatus,st)
        setCell(doc,r,cPrio,pr)
        setCell(doc,r,cPhase,ph)
        setCell(doc,r,cDue,due)
      }
      p.blocks=[
        block('callout',L('本页面集中管理产品季度路线图，可在下方数据库切换「表格」或「看板」视图跟进进度。','Track milestones below and switch between Table and Board views.'),{emoji:'🚀'}),
        dbBlock,
        block('h2',L('关键风险与依赖','Risks & Dependencies')),
        block('bullet',L('列出跨团队依赖或需提前决策的事项','List external dependencies or open decisions')),
      ]
    },
  },
  {
    id:'bugs',
    category:'工程研发',
    categoryEn:'Engineering',
    icon:'🐛',
    name:'Bug 追踪库',
    nameEn:'Bug Tracker',
    desc:'包含状态、优先级、模块与看板视图的缺陷管理模板，直接开始提单修复。',
    descEn:'Ready-to-use issue tracker with status, priority, module tags and board view.',
    hasDb:true,
    preview:['📌 Bug 提交规范与流转说明','🗂️ 内联数据库：Bug 清单（表格 / 状态看板）','• 预置「待处理 / 处理中 / 已关闭」状态流'],
    build(doc,p){
      p.title=p.title||L('Bug 追踪库','Bug Tracker')
      p.icon=p.icon||'🐛'
      p.full=true
      const cTitle=col('title',L('Bug 标题','Bug Title'))
      const cStatus=col('status',L('状态','Status'),130,{options:[
        {name:L('待处理','Open'),color:'red'},
        {name:L('处理中','In Progress'),color:'blue'},
        {name:L('已关闭','Closed'),color:'green'},
      ]})
      const cPrio=col('select',L('优先级','Priority'),110,{options:[{name:'P0',color:'red'},{name:'P1',color:'orange'},{name:'P2',color:'yellow'},{name:'P3',color:'gray'}]})
      const cMod=col('select',L('模块','Module'),130,{options:[{name:L('前端界面','Frontend'),color:'purple'},{name:L('后端接口','Backend'),color:'blue'},{name:L('数据同步','Sync'),color:'green'}]})
      const cNote=col('text',L('复现步骤 / 备注','Repro / Notes'),260)
      const dbBlock=createDB(doc,p,L('Bug 清单','Issues'),[cTitle,cStatus,cPrio,cMod,cNote],[
        newView('table',L('全部问题','All Issues')),
        newView('board',L('状态看板','Board'),{group:cStatus.id}),
      ])
      const db=doc.dbs[dbBlock.db]
      const samples=[
        [L('示例：移动端弹窗滚动穿透','Example: modal scroll bleed on mobile'),L('待处理','Open'),'P2',L('前端界面','Frontend'),L('在窄屏打开弹窗并拖动背景','Open modal on mobile and drag background')],
        [L('示例：导出 CSV 中文乱码校验','Example: verify CSV UTF-8 BOM'),L('已关闭','Closed'),'P3',L('数据同步','Sync'),L('已添加 UTF-8 BOM 并验证通过','UTF-8 BOM verified')],
      ]
      for(const [name,st,pr,mod,nt] of samples){
        const r=row(doc,db,name)
        setCell(doc,r,cStatus,st)
        setCell(doc,r,cPrio,pr)
        setCell(doc,r,cMod,mod)
        setCell(doc,r,cNote,nt)
      }
      p.blocks=[
        block('callout',L('请按「复现步骤 + 预期结果 + 实际表现」提交问题，修复验证后将状态改为「已关闭」。','Include repro steps, expected and actual behavior. Close once verified.'),{emoji:'🛠️'}),
        dbBlock,
      ]
    },
  },
  {
    id:'weekly',
    category:'团队协作',
    categoryEn:'Team',
    icon:'📊',
    name:'周报与复盘',
    nameEn:'Weekly Update',
    desc:'沉淀本周成果、指标变化、阻塞风险与下周优先级，方便团队异步同步。',
    descEn:'Summarize wins, metrics, risks and next week\'s priorities.',
    hasDb:false,
    preview:['🏆 本周关键成果（附结果与数据）','🔄 进行中的重点工作','⚠️ 风险与需要协助的事项','☐ 下周 Top 3 目标'],
    build(doc,p){
      p.title=p.title||L('周报','Weekly Update')+' · '+dayKey()
      p.icon=p.icon||'📊'
      p.blocks=[
        block('h2',L('本周核心成果','Key Wins This Week')),
        block('bullet',L('成果 1：交付内容与影响指标','Win 1: deliverable and measurable impact')),
        block('bullet',L('成果 2：解决的关键问题','Win 2: major issue resolved')),
        block('h2',L('进行中事项','In Progress')),
        block('bullet',L('当前进度与预计完成时间','Current progress and ETA')),
        block('callout',L('风险与协助需求：目前无重大阻塞 / 需要某同学配合确认。','Risks & asks: list blockers or help needed.'),{emoji:'⚠️'}),
        block('h2',L('下周计划','Next Week\'s Plan')),
        block('todo',L('推进核心目标 A','Advance priority A')),
        block('todo',L('完成阶段性评审与上线','Complete review and launch')),
      ]
    },
  },
  {
    id:'reading',
    category:'知识管理',
    categoryEn:'Knowledge',
    icon:'📖',
    name:'深度阅读笔记',
    nameEn:'Reading Notes',
    desc:'记录书籍或长文的元信息、核心摘录、结构化提炼以及可落地的行动启发。',
    descEn:'Capture metadata, quotes, distilled insights and practical takeaways.',
    hasDb:false,
    preview:['📊 作者 / 来源 / 评分简表','> 最打动人的一段原文摘录','• 核心观点与逻辑框架','☐ 读完后的实践行动'],
    build(doc,p){
      p.title=p.title||L('深度阅读笔记','Reading Notes')
      p.icon=p.icon||'📖'
      p.blocks=[
        block('table','',{header:true,cells:[[L('书名 / 文章','Title'),L('作者 / 来源','Author / Source'),L('阅读日期','Date')],[L('填写名称','Enter title'),L('填写作者','Enter author'),dayKey()]]}),
        block('h2',L('核心金句','Key Quote')),
        block('quote',L('摘录最启发你的一句话或核心论点。','Capture the most resonant quote or thesis.')),
        block('h2',L('结构化摘要','Structured Summary')),
        block('bullet',L('核心问题：作者试图解决什么？','Core question: what problem is addressed?')),
        block('bullet',L('关键论据与方法论：','Key arguments and framework:')),
        block('h2',L('个人思考与行动','Reflections & Actions')),
        block('todo',L('将其中一个方法应用到本周工作或生活中','Apply one concrete insight this week')),
      ]
    },
  },
  {
    id:'content',
    category:'内容运营',
    categoryEn:'Content',
    icon:'🗓️',
    name:'内容创作日历',
    nameEn:'Content Calendar',
    desc:'管理文章、视频、社媒选题与多渠道发布排期，内置表格与流程看板。',
    descEn:'Plan articles, videos and posts across channels with Table + Board views.',
    hasDb:true,
    preview:['✨ 选题方向与内容定位','🗂️ 内联数据库：内容排期（表格 / 制作看板）','• 状态、渠道、计划发布日期'],
    build(doc,p){
      p.title=p.title||L('内容创作日历','Content Calendar')
      p.icon=p.icon||'🗓️'
      p.full=true
      const cTitle=col('title',L('内容标题','Content Title'))
      const cStatus=col('status',L('进度','Stage'),130,{options:[
        {name:L('选题','Idea'),color:'gray'},
        {name:L('撰写中','Drafting'),color:'blue'},
        {name:L('已发布','Published'),color:'green'},
      ]})
      const cChannel=col('select',L('发布渠道','Channel'),130,{options:[
        {name:L('公众号','WeChat'),color:'green'},
        {name:L('小红书','Xiaohongshu'),color:'red'},
        {name:L('个人博客','Blog'),color:'purple'},
      ]})
      const cDate=col('date',L('计划发布','Publish Date'))
      const dbBlock=createDB(doc,p,L('内容排期','Content Schedule'),[cTitle,cStatus,cChannel,cDate],[
        newView('table',L('排期总表','Schedule Table')),
        newView('board',L('制作看板','Workflow Board'),{group:cStatus.id}),
      ])
      const db=doc.dbs[dbBlock.db]
      const samples=[
        [L('效率工具深度评测与工作流分享','Productivity workflow deep dive'),L('撰写中','Drafting'),L('小红书','Xiaohongshu'),plusDays(3)],
        [L('季度复盘：个人知识库搭建指南','Building a personal knowledge base'),L('选题','Idea'),L('公众号','WeChat'),plusDays(10)],
      ]
      for(const [name,st,ch,dt] of samples){
        const r=row(doc,db,name)
        setCell(doc,r,cStatus,st)
        setCell(doc,r,cChannel,ch)
        setCell(doc,r,cDate,dt)
      }
      p.blocks=[
        block('callout',L('先在「选题」列收集灵感，确定排期后推进到「撰写中」，发布后归档数据复盘。','Collect ideas, draft on schedule, and track published pieces below.'),{emoji:'✍️'}),
        dbBlock,
      ]
    },
  },
]

export function applyTemplate(doc,targetPage,tplId){
  const tpl=TEMPLATES.find(t=>t.id===tplId)||TEMPLATES[0]
  const page=targetPage||newPage('')
  if(!targetPage){
    if(pref.defaultFull)page.full=true
    if(pref.defaultSmall)page.small=true
    doc.pages[page.id]=page
  }
  tpl.build(doc,page)
  page.updated=Date.now()
  return page
}

export function templateGallery(targetPage: any = null){
  const categories=['全部',...new Set(TEMPLATES.map(t=>t.category))]
  const catEn: Record<string, string> = Object.fromEntries(TEMPLATES.map(t=>[t.category,t.categoryEn]))
  const canCreateNew = !S.team || !!S.team.info?.canCreate
  const canEditTarget = !targetPage || !S.team || S.team.canEdit(targetPage)
  let activeCat='全部'
  let activeId=TEMPLATES[0].id
  let renderedId=''
  let queryTerm=''
  const catBar=div('tpl-cats')
  const listEl=div('tpl-list')
  const previewEl=div('tpl-preview')
  const searchBox=input('',L('搜索模板…','Search templates…'),v=>{queryTerm=v.trim().toLowerCase();draw()})

  function useTemplate(inPlace: boolean){
    const tpl=TEMPLATES.find(t=>t.id===activeId)
    if(!tpl)return
    if(inPlace&&targetPage){
      if(!canEditTarget){toast(L('当前账号无编辑此页面的权限','No permission to edit this page'));return}
      closeModal()
      change(L('应用模板 · ','Apply template · ')+L(tpl.name,tpl.nameEn),()=>{
        applyTemplate(S.doc,targetPage,tpl.id)
      },true,targetPage)
      toast(L('已应用模板「'+tpl.name+'」','Applied template "'+tpl.nameEn+'"'))
    }else{
      if(!canCreateNew){toast(L('当前账号无新建页面的权限','No permission to create new pages'));return}
      closeModal()
      let created
      change(L('从模板新建 · ','New from template · ')+L(tpl.name,tpl.nameEn),()=>{
        created=applyTemplate(S.doc,null,tpl.id)
      },false,null)
      if(created){
        S.navigate(created)
        toast(L('已从模板创建「'+title(created)+'」','Created "'+title(created)+'" from template'))
      }
    }
  }

  function drawPreview(tpl){
    if(!tpl){
      previewEl.replaceChildren(div('empty-state',icon('book',32),L('请选择一个模板查看预览','Select a template to preview')))
      return
    }
    const items=tpl.preview.map(line=>div('tpl-preview-line',line))
    const actions: any[]=[]
    if(targetPage){
      if(canCreateNew)actions.push(btn('plus',L('创建为新页面','Create as new page'),()=>useTemplate(false),'btn border'))
      const applyBtn=btn('sparkles',L('应用到当前页面','Apply to current page'),()=>useTemplate(true),'btn primary')
      if(!canEditTarget)applyBtn.disabled=true
      actions.push(applyBtn)
    }else{
      const useBtn=btn('sparkles',L('使用此模板','Use template'),()=>useTemplate(false),'btn primary',canCreateNew?'':L('当前账号无新建页面权限','No permission to create pages'))
      if(!canCreateNew)useBtn.disabled=true
      actions.push(useBtn)
    }
    previewEl.replaceChildren(
      div('tpl-preview-head',
        span('tpl-preview-icon',tpl.icon),
        div('stack',
          h('h3','',L(tpl.name,tpl.nameEn)),
          div('row',
            span('tag',L(tpl.category,tpl.categoryEn)),
            tpl.hasDb?span('tag',L('含内联数据库','Includes database')):null,
          ),
        ),
      ),
      div('tpl-preview-desc',L(tpl.desc,tpl.descEn)),
      div('tpl-preview-card',
        div('tpl-preview-card-head',icon('page',15),span('',L('模板结构预览','Template structure preview'))),
        div('tpl-preview-body',items),
      ),
      grow(),
      div('tpl-preview-foot',actions),
    )
    if(renderedId&&renderedId!==tpl.id){
      animateUI(previewEl,[{opacity:.48,translate:'0 5px'},{opacity:1,translate:'0 0'}],170)
    }
    renderedId=tpl.id
  }

  function draw(){
    catBar.replaceChildren(...categories.map(cat=>{
      const labelTxt=cat==='全部'?L('全部','All'):L(cat,catEn[cat]||cat)
      return btn(null,labelTxt,()=>{activeCat=cat;draw()},'btn small tpl-cat'+(activeCat===cat?' active':''))
    }))
    const filtered=TEMPLATES.filter(t=>{
      if(activeCat!=='全部'&&t.category!==activeCat)return false
      if(!queryTerm)return true
      return [t.name,t.nameEn,t.category,t.categoryEn,t.desc,t.descEn].join(' ').toLowerCase().includes(queryTerm)
    })
    if(filtered.length&&!filtered.some(t=>t.id===activeId))activeId=filtered[0].id
    if(!filtered.length){
      listEl.replaceChildren(div('empty-state',icon('search',26),L('没有匹配的模板','No matching templates')))
      drawPreview(null)
      return
    }
    listEl.replaceChildren(...filtered.map(t=>{
      const card=h('button',{
        type:'button',
        class:'tpl-item'+(t.id===activeId?' active':''),
        onclick:()=>{activeId=t.id;draw()},
      },
        span('tpl-item-icon',t.icon),
        div('grow',
          div('tpl-item-title',span('truncate',L(t.name,t.nameEn)),t.hasDb?span('tpl-db-pill','DB'):null),
          div('meta truncate',L(t.category,t.categoryEn)),
        ),
      )
      return card
    }))
    drawPreview(filtered.find(t=>t.id===activeId)||filtered[0])
  }

  draw()
  modal([
    modalHead(L('模板中心','Templates')),
    div('tpl-shell',
      div('tpl-nav',searchBox,catBar,listEl),
      previewEl,
    ),
  ],{width:820,cls:'tpl-modal'})
}
