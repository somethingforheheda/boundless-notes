// Auto-generated from web/templates.ts by ops/web-build.ts. Do not edit directly.
import {S, change, title} from './state.js'
import {newPage, block, createDB, col, newView, row, setCell, dayKey, plusDays} from './model.js'
import {div, span, h, btn, icon, input, modal, modalHead, closeModal, toast, L, grow, pref} from './ui.js'
import {animateUI} from './motion.js'
const TEMPLATES = [
  {
    id: "daily",
    category: "\u4E2A\u4EBA",
    categoryEn: "Personal",
    icon: "\u{1F4D4}",
    name: "\u6BCF\u65E5\u590D\u76D8\u4E0E\u8BA1\u5212",
    nameEn: "Daily Plan & Review",
    desc: "\u7528\u4E09\u6BB5\u5F0F\u7ED3\u6784\u5F00\u542F\u9AD8\u6548\u4E00\u5929\uFF1A\u4ECA\u65E5\u805A\u7126\u3001\u5F85\u529E\u6E05\u5355\u4E0E\u665A\u95F4\u590D\u76D8\u3002",
    descEn: "Focus, tasks and evening reflections in one clean daily sheet.",
    hasDb: false,
    preview: ["\u{1F4A1} \u4ECA\u65E5\u6700\u91CD\u8981\u7684\u4E00\u4EF6\u4E8B\uFF08MIT\uFF09", "\u2610 \u5B8C\u6210\u6838\u5FC3\u4EFB\u52A1 1 / 2 / 3", "\u2022 \u5DE5\u4F5C\u8FDB\u5C55\u4E0E\u7075\u611F\u968F\u8BB0", "\u2022 \u4ECA\u65E5\u6536\u83B7\u4E0E\u660E\u65E5\u6539\u8FDB"],
    build(doc, p) {
      p.title = p.title || dayKey() + " " + L("\u6BCF\u65E5\u8BA1\u5212", "Daily Plan");
      p.icon = p.icon || "\u{1F4D4}";
      p.blocks = [
        block("callout", L("\u4ECA\u5929\u6700\u91CD\u8981\u7684\u4E00\u4EF6\u4E8B\uFF1A\u805A\u7126\u6838\u5FC3\u76EE\u6807\uFF0C\u51CF\u5C11\u4E0A\u4E0B\u6587\u5207\u6362\u3002", "Most important task today: stay focused on what matters most."), { emoji: "\u{1F3AF}" }),
        block("h2", L("\u4ECA\u65E5\u5F85\u529E", "Today's Tasks")),
        block("todo", L("\u5B8C\u6210\u4F18\u5148\u7EA7\u6700\u9AD8\u7684\u6838\u5FC3\u4EFB\u52A1", "Complete the top priority task")),
        block("todo", L("\u8DDF\u8FDB\u56E2\u961F\u6D88\u606F\u4E0E\u5173\u952E\u8BC4\u8BBA", "Follow up on key messages")),
        block("todo", L("\u6574\u7406\u5E76\u540C\u6B65\u5F53\u65E5\u8FDB\u5C55", "Document today's progress")),
        block("h2", L("\u5DE5\u4F5C\u65E5\u5FD7\u4E0E\u7B14\u8BB0", "Notes & Highlights")),
        block("bullet", L("\u5173\u952E\u8FDB\u5C55\u4E0E\u6570\u636E\u8BB0\u5F55", "Key progress and takeaways")),
        block("h2", L("\u665A\u95F4\u590D\u76D8", "Evening Reflection")),
        block("bullet", L("\u4ECA\u5929\u505A\u5F97\u6700\u597D\u7684\u4E8B\uFF1A", "What went well:")),
        block("bullet", L("\u660E\u5929\u53EF\u4EE5\u6539\u8FDB\u7684\u5730\u65B9\uFF1A", "What to improve tomorrow:"))
      ];
    }
  },
  {
    id: "meeting",
    category: "\u56E2\u961F\u534F\u4F5C",
    categoryEn: "Team",
    icon: "\u{1F4DD}",
    name: "\u4F1A\u8BAE\u7EAA\u8981",
    nameEn: "Meeting Notes",
    desc: "\u6807\u51C6\u5316\u7684\u4F1A\u8BAE\u80CC\u666F\u3001\u8BAE\u9898\u8BA8\u8BBA\u3001\u51B3\u7B56\u8BB0\u5F55\u4E0E\u5E26\u8D23\u4EFB\u4EBA\u7684\u884C\u52A8\u9879\u6E05\u5355\u3002",
    descEn: "Structured agenda, decisions and owner-assigned action items.",
    hasDb: false,
    preview: ["\u{1F4CB} \u65F6\u95F4 / \u53C2\u4F1A\u4EBA / \u4F1A\u8BAE\u76EE\u6807", "\u2022 \u8BAE\u9898\u6E05\u5355\u4E0E\u80CC\u666F\u6750\u6599", "> \u5173\u952E\u5171\u8BC6\u4E0E\u6700\u7EC8\u51B3\u7B56", "\u2610 \u884C\u52A8\u9879 \xB7 \u8D1F\u8D23\u4EBA \xB7 \u622A\u6B62\u65F6\u95F4"],
    build(doc, p) {
      p.title = p.title || L("\u4F1A\u8BAE\u7EAA\u8981", "Meeting Notes") + " \xB7 " + dayKey();
      p.icon = p.icon || "\u{1F4DD}";
      p.blocks = [
        block("callout", L("\u65E5\u671F\uFF1A" + dayKey() + " \uFF5C \u53C2\u4F1A\u4EBA\uFF1A@\u56E2\u961F\u6210\u5458 \uFF5C \u4F1A\u8BAE\u76EE\u6807\uFF1A\u5BF9\u9F50\u4E0B\u9636\u6BB5\u8BA1\u5212", "Date: " + dayKey() + " | Attendees: @team | Goal: Align next steps"), { emoji: "\u{1F4C5}" }),
        block("h2", L("\u8BAE\u9898\u6E05\u5355", "Agenda")),
        block("bullet", L("\u540C\u6B65\u5F53\u524D\u9879\u76EE\u72B6\u6001\u4E0E\u963B\u585E\u9879", "Review current status and blockers")),
        block("bullet", L("\u8BA8\u8BBA\u91CD\u70B9\u65B9\u6848\u4E0E\u8D44\u6E90\u5206\u914D", "Discuss key options and ownership")),
        block("h2", L("\u8BA8\u8BBA\u8981\u70B9\u4E0E\u51B3\u7B56", "Notes & Decisions")),
        block("quote", L("\u7ED3\u8BBA\u6458\u8981\uFF1A\u5728\u6B64\u8BB0\u5F55\u6700\u7EC8\u62CD\u677F\u7684\u65B9\u6848\u4E0E\u539F\u56E0\u3002", "Decision summary: record final choices and context.")),
        block("h2", L("\u884C\u52A8\u9879", "Action Items")),
        block("todo", L("\u8F93\u51FA\u8BE6\u7EC6\u65B9\u6848\u5E76\u5206\u4EAB\u7ED9\u76F8\u5173\u6210\u5458", "Draft detailed plan and share with team")),
        block("todo", L("\u786E\u8BA4\u4E0A\u7EBF\u6392\u671F\u4E0E\u9A8C\u6536\u6E05\u5355", "Confirm timeline and acceptance checklist"))
      ];
    }
  },
  {
    id: "roadmap",
    category: "\u9879\u76EE\u7BA1\u7406",
    categoryEn: "Projects",
    icon: "\u{1F5FA}\uFE0F",
    name: "\u9879\u76EE\u8DEF\u7EBF\u56FE",
    nameEn: "Project Roadmap",
    desc: "\u5185\u7F6E\u300C\u8868\u683C + \u770B\u677F\u300D\u53CC\u89C6\u56FE\u91CC\u7A0B\u7891\u6570\u636E\u5E93\uFF0C\u9002\u5408\u4EA7\u54C1\u89C4\u5212\u4E0E\u7248\u672C\u6392\u671F\u3002",
    descEn: "Includes an inline milestone database with Table and Kanban Board views.",
    hasDb: true,
    preview: ["\u{1F3AF} \u5B63\u5EA6\u76EE\u6807\u4E0E\u5173\u952E\u91CC\u7A0B\u7891\u6982\u89C8", "\u{1F5C2}\uFE0F \u5185\u8054\u6570\u636E\u5E93\uFF1A\u91CC\u7A0B\u7891\u4E0E\u4EFB\u52A1\uFF08\u8868\u683C / \u72B6\u6001\u770B\u677F\uFF09", "\u2022 \u72B6\u6001\u3001\u4F18\u5148\u7EA7\u3001\u9636\u6BB5\u3001\u622A\u6B62\u65E5\u671F\u5B57\u6BB5\u5F00\u7BB1\u5373\u7528"],
    build(doc, p) {
      p.title = p.title || L("\u9879\u76EE\u8DEF\u7EBF\u56FE", "Project Roadmap");
      p.icon = p.icon || "\u{1F5FA}\uFE0F";
      p.full = true;
      const cTitle = col("title", L("\u91CC\u7A0B\u7891 / \u4E8B\u9879", "Milestone"));
      const cStatus = col("status", L("\u72B6\u6001", "Status"));
      const cPrio = col("select", L("\u4F18\u5148\u7EA7", "Priority"), 120, { options: [{ name: "P0", color: "red" }, { name: "P1", color: "orange" }, { name: "P2", color: "blue" }] });
      const cPhase = col("select", L("\u9636\u6BB5", "Phase"), 130, { options: [{ name: L("\u89C4\u5212", "Planning"), color: "purple" }, { name: L("\u5F00\u53D1", "Build"), color: "blue" }, { name: L("\u53D1\u5E03", "Launch"), color: "green" }] });
      const cDue = col("date", L("\u622A\u6B62\u65E5\u671F", "Target Date"));
      const dbBlock = createDB(doc, p, L("\u91CC\u7A0B\u7891\u4E0E\u4EFB\u52A1", "Milestones"), [cTitle, cStatus, cPrio, cPhase, cDue], [
        newView("table", L("\u5168\u90E8\u91CC\u7A0B\u7891", "All Milestones")),
        newView("board", L("\u6309\u72B6\u6001\u770B\u677F", "Status Board"), { group: cStatus.id })
      ]);
      const db = doc.dbs[dbBlock.db];
      const samples = [
        [L("\u9700\u6C42\u8BC4\u5BA1\u4E0E\u65B9\u6848\u51BB\u7ED3", "Spec review & sign-off"), L("\u5DF2\u5B8C\u6210", "Done"), "P0", L("\u89C4\u5212", "Planning"), dayKey()],
        [L("\u6838\u5FC3\u529F\u80FD\u5F00\u53D1\u4E0E\u8054\u8C03", "Core feature implementation"), L("\u8FDB\u884C\u4E2D", "In progress"), "P0", L("\u5F00\u53D1", "Build"), plusDays(7)],
        [L("\u7070\u5EA6\u9A8C\u8BC1\u4E0E\u5168\u91CF\u53D1\u5E03", "Beta rollout & launch"), L("\u672A\u5F00\u59CB", "Not started"), "P1", L("\u53D1\u5E03", "Launch"), plusDays(14)]
      ];
      for (const [name, st, pr, ph, due] of samples) {
        const r = row(doc, db, name);
        setCell(doc, r, cStatus, st);
        setCell(doc, r, cPrio, pr);
        setCell(doc, r, cPhase, ph);
        setCell(doc, r, cDue, due);
      }
      p.blocks = [
        block("callout", L("\u672C\u9875\u9762\u96C6\u4E2D\u7BA1\u7406\u4EA7\u54C1\u5B63\u5EA6\u8DEF\u7EBF\u56FE\uFF0C\u53EF\u5728\u4E0B\u65B9\u6570\u636E\u5E93\u5207\u6362\u300C\u8868\u683C\u300D\u6216\u300C\u770B\u677F\u300D\u89C6\u56FE\u8DDF\u8FDB\u8FDB\u5EA6\u3002", "Track milestones below and switch between Table and Board views."), { emoji: "\u{1F680}" }),
        dbBlock,
        block("h2", L("\u5173\u952E\u98CE\u9669\u4E0E\u4F9D\u8D56", "Risks & Dependencies")),
        block("bullet", L("\u5217\u51FA\u8DE8\u56E2\u961F\u4F9D\u8D56\u6216\u9700\u63D0\u524D\u51B3\u7B56\u7684\u4E8B\u9879", "List external dependencies or open decisions"))
      ];
    }
  },
  {
    id: "bugs",
    category: "\u5DE5\u7A0B\u7814\u53D1",
    categoryEn: "Engineering",
    icon: "\u{1F41B}",
    name: "Bug \u8FFD\u8E2A\u5E93",
    nameEn: "Bug Tracker",
    desc: "\u5305\u542B\u72B6\u6001\u3001\u4F18\u5148\u7EA7\u3001\u6A21\u5757\u4E0E\u770B\u677F\u89C6\u56FE\u7684\u7F3A\u9677\u7BA1\u7406\u6A21\u677F\uFF0C\u76F4\u63A5\u5F00\u59CB\u63D0\u5355\u4FEE\u590D\u3002",
    descEn: "Ready-to-use issue tracker with status, priority, module tags and board view.",
    hasDb: true,
    preview: ["\u{1F4CC} Bug \u63D0\u4EA4\u89C4\u8303\u4E0E\u6D41\u8F6C\u8BF4\u660E", "\u{1F5C2}\uFE0F \u5185\u8054\u6570\u636E\u5E93\uFF1ABug \u6E05\u5355\uFF08\u8868\u683C / \u72B6\u6001\u770B\u677F\uFF09", "\u2022 \u9884\u7F6E\u300C\u5F85\u5904\u7406 / \u5904\u7406\u4E2D / \u5DF2\u5173\u95ED\u300D\u72B6\u6001\u6D41"],
    build(doc, p) {
      p.title = p.title || L("Bug \u8FFD\u8E2A\u5E93", "Bug Tracker");
      p.icon = p.icon || "\u{1F41B}";
      p.full = true;
      const cTitle = col("title", L("Bug \u6807\u9898", "Bug Title"));
      const cStatus = col("status", L("\u72B6\u6001", "Status"), 130, { options: [
        { name: L("\u5F85\u5904\u7406", "Open"), color: "red" },
        { name: L("\u5904\u7406\u4E2D", "In Progress"), color: "blue" },
        { name: L("\u5DF2\u5173\u95ED", "Closed"), color: "green" }
      ] });
      const cPrio = col("select", L("\u4F18\u5148\u7EA7", "Priority"), 110, { options: [{ name: "P0", color: "red" }, { name: "P1", color: "orange" }, { name: "P2", color: "yellow" }, { name: "P3", color: "gray" }] });
      const cMod = col("select", L("\u6A21\u5757", "Module"), 130, { options: [{ name: L("\u524D\u7AEF\u754C\u9762", "Frontend"), color: "purple" }, { name: L("\u540E\u7AEF\u63A5\u53E3", "Backend"), color: "blue" }, { name: L("\u6570\u636E\u540C\u6B65", "Sync"), color: "green" }] });
      const cNote = col("text", L("\u590D\u73B0\u6B65\u9AA4 / \u5907\u6CE8", "Repro / Notes"), 260);
      const dbBlock = createDB(doc, p, L("Bug \u6E05\u5355", "Issues"), [cTitle, cStatus, cPrio, cMod, cNote], [
        newView("table", L("\u5168\u90E8\u95EE\u9898", "All Issues")),
        newView("board", L("\u72B6\u6001\u770B\u677F", "Board"), { group: cStatus.id })
      ]);
      const db = doc.dbs[dbBlock.db];
      const samples = [
        [L("\u793A\u4F8B\uFF1A\u79FB\u52A8\u7AEF\u5F39\u7A97\u6EDA\u52A8\u7A7F\u900F", "Example: modal scroll bleed on mobile"), L("\u5F85\u5904\u7406", "Open"), "P2", L("\u524D\u7AEF\u754C\u9762", "Frontend"), L("\u5728\u7A84\u5C4F\u6253\u5F00\u5F39\u7A97\u5E76\u62D6\u52A8\u80CC\u666F", "Open modal on mobile and drag background")],
        [L("\u793A\u4F8B\uFF1A\u5BFC\u51FA CSV \u4E2D\u6587\u4E71\u7801\u6821\u9A8C", "Example: verify CSV UTF-8 BOM"), L("\u5DF2\u5173\u95ED", "Closed"), "P3", L("\u6570\u636E\u540C\u6B65", "Sync"), L("\u5DF2\u6DFB\u52A0 UTF-8 BOM \u5E76\u9A8C\u8BC1\u901A\u8FC7", "UTF-8 BOM verified")]
      ];
      for (const [name, st, pr, mod, nt] of samples) {
        const r = row(doc, db, name);
        setCell(doc, r, cStatus, st);
        setCell(doc, r, cPrio, pr);
        setCell(doc, r, cMod, mod);
        setCell(doc, r, cNote, nt);
      }
      p.blocks = [
        block("callout", L("\u8BF7\u6309\u300C\u590D\u73B0\u6B65\u9AA4 + \u9884\u671F\u7ED3\u679C + \u5B9E\u9645\u8868\u73B0\u300D\u63D0\u4EA4\u95EE\u9898\uFF0C\u4FEE\u590D\u9A8C\u8BC1\u540E\u5C06\u72B6\u6001\u6539\u4E3A\u300C\u5DF2\u5173\u95ED\u300D\u3002", "Include repro steps, expected and actual behavior. Close once verified."), { emoji: "\u{1F6E0}\uFE0F" }),
        dbBlock
      ];
    }
  },
  {
    id: "weekly",
    category: "\u56E2\u961F\u534F\u4F5C",
    categoryEn: "Team",
    icon: "\u{1F4CA}",
    name: "\u5468\u62A5\u4E0E\u590D\u76D8",
    nameEn: "Weekly Update",
    desc: "\u6C89\u6DC0\u672C\u5468\u6210\u679C\u3001\u6307\u6807\u53D8\u5316\u3001\u963B\u585E\u98CE\u9669\u4E0E\u4E0B\u5468\u4F18\u5148\u7EA7\uFF0C\u65B9\u4FBF\u56E2\u961F\u5F02\u6B65\u540C\u6B65\u3002",
    descEn: "Summarize wins, metrics, risks and next week's priorities.",
    hasDb: false,
    preview: ["\u{1F3C6} \u672C\u5468\u5173\u952E\u6210\u679C\uFF08\u9644\u7ED3\u679C\u4E0E\u6570\u636E\uFF09", "\u{1F504} \u8FDB\u884C\u4E2D\u7684\u91CD\u70B9\u5DE5\u4F5C", "\u26A0\uFE0F \u98CE\u9669\u4E0E\u9700\u8981\u534F\u52A9\u7684\u4E8B\u9879", "\u2610 \u4E0B\u5468 Top 3 \u76EE\u6807"],
    build(doc, p) {
      p.title = p.title || L("\u5468\u62A5", "Weekly Update") + " \xB7 " + dayKey();
      p.icon = p.icon || "\u{1F4CA}";
      p.blocks = [
        block("h2", L("\u672C\u5468\u6838\u5FC3\u6210\u679C", "Key Wins This Week")),
        block("bullet", L("\u6210\u679C 1\uFF1A\u4EA4\u4ED8\u5185\u5BB9\u4E0E\u5F71\u54CD\u6307\u6807", "Win 1: deliverable and measurable impact")),
        block("bullet", L("\u6210\u679C 2\uFF1A\u89E3\u51B3\u7684\u5173\u952E\u95EE\u9898", "Win 2: major issue resolved")),
        block("h2", L("\u8FDB\u884C\u4E2D\u4E8B\u9879", "In Progress")),
        block("bullet", L("\u5F53\u524D\u8FDB\u5EA6\u4E0E\u9884\u8BA1\u5B8C\u6210\u65F6\u95F4", "Current progress and ETA")),
        block("callout", L("\u98CE\u9669\u4E0E\u534F\u52A9\u9700\u6C42\uFF1A\u76EE\u524D\u65E0\u91CD\u5927\u963B\u585E / \u9700\u8981\u67D0\u540C\u5B66\u914D\u5408\u786E\u8BA4\u3002", "Risks & asks: list blockers or help needed."), { emoji: "\u26A0\uFE0F" }),
        block("h2", L("\u4E0B\u5468\u8BA1\u5212", "Next Week's Plan")),
        block("todo", L("\u63A8\u8FDB\u6838\u5FC3\u76EE\u6807 A", "Advance priority A")),
        block("todo", L("\u5B8C\u6210\u9636\u6BB5\u6027\u8BC4\u5BA1\u4E0E\u4E0A\u7EBF", "Complete review and launch"))
      ];
    }
  },
  {
    id: "reading",
    category: "\u77E5\u8BC6\u7BA1\u7406",
    categoryEn: "Knowledge",
    icon: "\u{1F4D6}",
    name: "\u6DF1\u5EA6\u9605\u8BFB\u7B14\u8BB0",
    nameEn: "Reading Notes",
    desc: "\u8BB0\u5F55\u4E66\u7C4D\u6216\u957F\u6587\u7684\u5143\u4FE1\u606F\u3001\u6838\u5FC3\u6458\u5F55\u3001\u7ED3\u6784\u5316\u63D0\u70BC\u4EE5\u53CA\u53EF\u843D\u5730\u7684\u884C\u52A8\u542F\u53D1\u3002",
    descEn: "Capture metadata, quotes, distilled insights and practical takeaways.",
    hasDb: false,
    preview: ["\u{1F4CA} \u4F5C\u8005 / \u6765\u6E90 / \u8BC4\u5206\u7B80\u8868", "> \u6700\u6253\u52A8\u4EBA\u7684\u4E00\u6BB5\u539F\u6587\u6458\u5F55", "\u2022 \u6838\u5FC3\u89C2\u70B9\u4E0E\u903B\u8F91\u6846\u67B6", "\u2610 \u8BFB\u5B8C\u540E\u7684\u5B9E\u8DF5\u884C\u52A8"],
    build(doc, p) {
      p.title = p.title || L("\u6DF1\u5EA6\u9605\u8BFB\u7B14\u8BB0", "Reading Notes");
      p.icon = p.icon || "\u{1F4D6}";
      p.blocks = [
        block("table", "", { header: true, cells: [[L("\u4E66\u540D / \u6587\u7AE0", "Title"), L("\u4F5C\u8005 / \u6765\u6E90", "Author / Source"), L("\u9605\u8BFB\u65E5\u671F", "Date")], [L("\u586B\u5199\u540D\u79F0", "Enter title"), L("\u586B\u5199\u4F5C\u8005", "Enter author"), dayKey()]] }),
        block("h2", L("\u6838\u5FC3\u91D1\u53E5", "Key Quote")),
        block("quote", L("\u6458\u5F55\u6700\u542F\u53D1\u4F60\u7684\u4E00\u53E5\u8BDD\u6216\u6838\u5FC3\u8BBA\u70B9\u3002", "Capture the most resonant quote or thesis.")),
        block("h2", L("\u7ED3\u6784\u5316\u6458\u8981", "Structured Summary")),
        block("bullet", L("\u6838\u5FC3\u95EE\u9898\uFF1A\u4F5C\u8005\u8BD5\u56FE\u89E3\u51B3\u4EC0\u4E48\uFF1F", "Core question: what problem is addressed?")),
        block("bullet", L("\u5173\u952E\u8BBA\u636E\u4E0E\u65B9\u6CD5\u8BBA\uFF1A", "Key arguments and framework:")),
        block("h2", L("\u4E2A\u4EBA\u601D\u8003\u4E0E\u884C\u52A8", "Reflections & Actions")),
        block("todo", L("\u5C06\u5176\u4E2D\u4E00\u4E2A\u65B9\u6CD5\u5E94\u7528\u5230\u672C\u5468\u5DE5\u4F5C\u6216\u751F\u6D3B\u4E2D", "Apply one concrete insight this week"))
      ];
    }
  },
  {
    id: "content",
    category: "\u5185\u5BB9\u8FD0\u8425",
    categoryEn: "Content",
    icon: "\u{1F5D3}\uFE0F",
    name: "\u5185\u5BB9\u521B\u4F5C\u65E5\u5386",
    nameEn: "Content Calendar",
    desc: "\u7BA1\u7406\u6587\u7AE0\u3001\u89C6\u9891\u3001\u793E\u5A92\u9009\u9898\u4E0E\u591A\u6E20\u9053\u53D1\u5E03\u6392\u671F\uFF0C\u5185\u7F6E\u8868\u683C\u4E0E\u6D41\u7A0B\u770B\u677F\u3002",
    descEn: "Plan articles, videos and posts across channels with Table + Board views.",
    hasDb: true,
    preview: ["\u2728 \u9009\u9898\u65B9\u5411\u4E0E\u5185\u5BB9\u5B9A\u4F4D", "\u{1F5C2}\uFE0F \u5185\u8054\u6570\u636E\u5E93\uFF1A\u5185\u5BB9\u6392\u671F\uFF08\u8868\u683C / \u5236\u4F5C\u770B\u677F\uFF09", "\u2022 \u72B6\u6001\u3001\u6E20\u9053\u3001\u8BA1\u5212\u53D1\u5E03\u65E5\u671F"],
    build(doc, p) {
      p.title = p.title || L("\u5185\u5BB9\u521B\u4F5C\u65E5\u5386", "Content Calendar");
      p.icon = p.icon || "\u{1F5D3}\uFE0F";
      p.full = true;
      const cTitle = col("title", L("\u5185\u5BB9\u6807\u9898", "Content Title"));
      const cStatus = col("status", L("\u8FDB\u5EA6", "Stage"), 130, { options: [
        { name: L("\u9009\u9898", "Idea"), color: "gray" },
        { name: L("\u64B0\u5199\u4E2D", "Drafting"), color: "blue" },
        { name: L("\u5DF2\u53D1\u5E03", "Published"), color: "green" }
      ] });
      const cChannel = col("select", L("\u53D1\u5E03\u6E20\u9053", "Channel"), 130, { options: [
        { name: L("\u516C\u4F17\u53F7", "WeChat"), color: "green" },
        { name: L("\u5C0F\u7EA2\u4E66", "Xiaohongshu"), color: "red" },
        { name: L("\u4E2A\u4EBA\u535A\u5BA2", "Blog"), color: "purple" }
      ] });
      const cDate = col("date", L("\u8BA1\u5212\u53D1\u5E03", "Publish Date"));
      const dbBlock = createDB(doc, p, L("\u5185\u5BB9\u6392\u671F", "Content Schedule"), [cTitle, cStatus, cChannel, cDate], [
        newView("table", L("\u6392\u671F\u603B\u8868", "Schedule Table")),
        newView("board", L("\u5236\u4F5C\u770B\u677F", "Workflow Board"), { group: cStatus.id })
      ]);
      const db = doc.dbs[dbBlock.db];
      const samples = [
        [L("\u6548\u7387\u5DE5\u5177\u6DF1\u5EA6\u8BC4\u6D4B\u4E0E\u5DE5\u4F5C\u6D41\u5206\u4EAB", "Productivity workflow deep dive"), L("\u64B0\u5199\u4E2D", "Drafting"), L("\u5C0F\u7EA2\u4E66", "Xiaohongshu"), plusDays(3)],
        [L("\u5B63\u5EA6\u590D\u76D8\uFF1A\u4E2A\u4EBA\u77E5\u8BC6\u5E93\u642D\u5EFA\u6307\u5357", "Building a personal knowledge base"), L("\u9009\u9898", "Idea"), L("\u516C\u4F17\u53F7", "WeChat"), plusDays(10)]
      ];
      for (const [name, st, ch, dt] of samples) {
        const r = row(doc, db, name);
        setCell(doc, r, cStatus, st);
        setCell(doc, r, cChannel, ch);
        setCell(doc, r, cDate, dt);
      }
      p.blocks = [
        block("callout", L("\u5148\u5728\u300C\u9009\u9898\u300D\u5217\u6536\u96C6\u7075\u611F\uFF0C\u786E\u5B9A\u6392\u671F\u540E\u63A8\u8FDB\u5230\u300C\u64B0\u5199\u4E2D\u300D\uFF0C\u53D1\u5E03\u540E\u5F52\u6863\u6570\u636E\u590D\u76D8\u3002", "Collect ideas, draft on schedule, and track published pieces below."), { emoji: "\u270D\uFE0F" }),
        dbBlock
      ];
    }
  }
];
function applyTemplate(doc, targetPage, tplId) {
  const tpl = TEMPLATES.find((t) => t.id === tplId) || TEMPLATES[0];
  const page = targetPage || newPage("");
  if (!targetPage) {
    if (pref.defaultFull) page.full = true;
    if (pref.defaultSmall) page.small = true;
    doc.pages[page.id] = page;
  }
  tpl.build(doc, page);
  page.updated = Date.now();
  return page;
}
function templateGallery(targetPage = null) {
  const categories = ["\u5168\u90E8", ...new Set(TEMPLATES.map((t) => t.category))];
  const catEn = Object.fromEntries(TEMPLATES.map((t) => [t.category, t.categoryEn]));
  const canCreateNew = !S.team || !!S.team.info?.canCreate;
  const canEditTarget = !targetPage || !S.team || S.team.canEdit(targetPage);
  let activeCat = "\u5168\u90E8";
  let activeId = TEMPLATES[0].id;
  let renderedId = "";
  let queryTerm = "";
  const catBar = div("tpl-cats");
  const listEl = div("tpl-list");
  const previewEl = div("tpl-preview");
  const searchBox = input("", L("\u641C\u7D22\u6A21\u677F\u2026", "Search templates\u2026"), (v) => {
    queryTerm = v.trim().toLowerCase();
    draw();
  });
  function useTemplate(inPlace) {
    const tpl = TEMPLATES.find((t) => t.id === activeId);
    if (!tpl) return;
    if (inPlace && targetPage) {
      if (!canEditTarget) {
        toast(L("\u5F53\u524D\u8D26\u53F7\u65E0\u7F16\u8F91\u6B64\u9875\u9762\u7684\u6743\u9650", "No permission to edit this page"));
        return;
      }
      closeModal();
      change(L("\u5E94\u7528\u6A21\u677F \xB7 ", "Apply template \xB7 ") + L(tpl.name, tpl.nameEn), () => {
        applyTemplate(S.doc, targetPage, tpl.id);
      }, true, targetPage);
      toast(L("\u5DF2\u5E94\u7528\u6A21\u677F\u300C" + tpl.name + "\u300D", 'Applied template "' + tpl.nameEn + '"'));
    } else {
      if (!canCreateNew) {
        toast(L("\u5F53\u524D\u8D26\u53F7\u65E0\u65B0\u5EFA\u9875\u9762\u7684\u6743\u9650", "No permission to create new pages"));
        return;
      }
      closeModal();
      let created;
      change(L("\u4ECE\u6A21\u677F\u65B0\u5EFA \xB7 ", "New from template \xB7 ") + L(tpl.name, tpl.nameEn), () => {
        created = applyTemplate(S.doc, null, tpl.id);
      }, false, null);
      if (created) {
        S.navigate(created);
        toast(L("\u5DF2\u4ECE\u6A21\u677F\u521B\u5EFA\u300C" + title(created) + "\u300D", 'Created "' + title(created) + '" from template'));
      }
    }
  }
  function drawPreview(tpl) {
    if (!tpl) {
      previewEl.replaceChildren(div("empty-state", icon("book", 32), L("\u8BF7\u9009\u62E9\u4E00\u4E2A\u6A21\u677F\u67E5\u770B\u9884\u89C8", "Select a template to preview")));
      return;
    }
    const items = tpl.preview.map((line) => div("tpl-preview-line", line));
    const actions = [];
    if (targetPage) {
      if (canCreateNew) actions.push(btn("plus", L("\u521B\u5EFA\u4E3A\u65B0\u9875\u9762", "Create as new page"), () => useTemplate(false), "btn border"));
      const applyBtn = btn("sparkles", L("\u5E94\u7528\u5230\u5F53\u524D\u9875\u9762", "Apply to current page"), () => useTemplate(true), "btn primary");
      if (!canEditTarget) applyBtn.disabled = true;
      actions.push(applyBtn);
    } else {
      const useBtn = btn("sparkles", L("\u4F7F\u7528\u6B64\u6A21\u677F", "Use template"), () => useTemplate(false), "btn primary", canCreateNew ? "" : L("\u5F53\u524D\u8D26\u53F7\u65E0\u65B0\u5EFA\u9875\u9762\u6743\u9650", "No permission to create pages"));
      if (!canCreateNew) useBtn.disabled = true;
      actions.push(useBtn);
    }
    previewEl.replaceChildren(
      div(
        "tpl-preview-head",
        span("tpl-preview-icon", tpl.icon),
        div(
          "stack",
          h("h3", "", L(tpl.name, tpl.nameEn)),
          div(
            "row",
            span("tag", L(tpl.category, tpl.categoryEn)),
            tpl.hasDb ? span("tag", L("\u542B\u5185\u8054\u6570\u636E\u5E93", "Includes database")) : null
          )
        )
      ),
      div("tpl-preview-desc", L(tpl.desc, tpl.descEn)),
      div(
        "tpl-preview-card",
        div("tpl-preview-card-head", icon("page", 15), span("", L("\u6A21\u677F\u7ED3\u6784\u9884\u89C8", "Template structure preview"))),
        div("tpl-preview-body", items)
      ),
      grow(),
      div("tpl-preview-foot", actions)
    );
    if (renderedId && renderedId !== tpl.id) {
      animateUI(previewEl, [{ opacity: 0.48, translate: "0 5px" }, { opacity: 1, translate: "0 0" }], 170);
    }
    renderedId = tpl.id;
  }
  function draw() {
    catBar.replaceChildren(...categories.map((cat) => {
      const labelTxt = cat === "\u5168\u90E8" ? L("\u5168\u90E8", "All") : L(cat, catEn[cat] || cat);
      return btn(null, labelTxt, () => {
        activeCat = cat;
        draw();
      }, "btn small tpl-cat" + (activeCat === cat ? " active" : ""));
    }));
    const filtered = TEMPLATES.filter((t) => {
      if (activeCat !== "\u5168\u90E8" && t.category !== activeCat) return false;
      if (!queryTerm) return true;
      return [t.name, t.nameEn, t.category, t.categoryEn, t.desc, t.descEn].join(" ").toLowerCase().includes(queryTerm);
    });
    if (filtered.length && !filtered.some((t) => t.id === activeId)) activeId = filtered[0].id;
    if (!filtered.length) {
      listEl.replaceChildren(div("empty-state", icon("search", 26), L("\u6CA1\u6709\u5339\u914D\u7684\u6A21\u677F", "No matching templates")));
      drawPreview(null);
      return;
    }
    listEl.replaceChildren(...filtered.map((t) => {
      const card = h(
        "button",
        {
          type: "button",
          class: "tpl-item" + (t.id === activeId ? " active" : ""),
          onclick: () => {
            activeId = t.id;
            draw();
          }
        },
        span("tpl-item-icon", t.icon),
        div(
          "grow",
          div("tpl-item-title", span("truncate", L(t.name, t.nameEn)), t.hasDb ? span("tpl-db-pill", "DB") : null),
          div("meta truncate", L(t.category, t.categoryEn))
        )
      );
      return card;
    }));
    drawPreview(filtered.find((t) => t.id === activeId) || filtered[0]);
  }
  draw();
  modal([
    modalHead(L("\u6A21\u677F\u4E2D\u5FC3", "Templates")),
    div(
      "tpl-shell",
      div("tpl-nav", searchBox, catBar, listEl),
      previewEl
    )
  ], { width: 820, cls: "tpl-modal" });
}
export {TEMPLATES, applyTemplate, templateGallery}
