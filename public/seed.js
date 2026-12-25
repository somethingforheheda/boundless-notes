// Auto-generated from web/seed.ts by ops/web-build.ts. Do not edit directly.
import {workspace, newPage, block, col, createDB, newView, row, plusDays} from './model.js'
function exampleWorkspace() {
  const doc = workspace();
  function page(title, icon, parent, fields = {}) {
    const p = newPage(title, parent?.id ?? null, { icon, ...fields });
    doc.pages[p.id] = p;
    return p;
  }
  function child(p) {
    return block("page", "", { page: p.id });
  }
  const hub = page("\u4E2A\u4EBA\u5DE5\u4F5C\u53F0", "\u{1F9ED}", null, { id: "desk" });
  const library = page("\u6536\u85CF\u7684\u6587\u7AE0\u4E0E\u8D44\u6599", "\u{1F4DA}", hub, { id: "library" });
  const projects = page("\u9879\u76EE\u4E0E\u4EFB\u52A1", "\u{1F5C2}\uFE0F", hub, { id: "tasks", full: true });
  const notes = page("\u968F\u624B\u8BB0", "\u270D\uFE0F", hub, { id: "jot" });
  const planning = page("\u4E00\u5468\u8BA1\u5212", "\u{1F5D3}\uFE0F", hub, { id: "weekly" });
  const guide = page("\u4F7F\u7528\u6307\u5357", "\u{1F4D6}", null, { id: "guide" });
  const media = page("\u56FE\u7247\u548C\u89C6\u9891", "\u{1F39E}\uFE0F", guide, { id: "media" });
  const info = page("\u6570\u636E\u5E93\u4E0E\u516C\u5F0F", "\u{1F9EE}", guide, { id: "howtable" });
  const journal = page("\u8BFB\u4E66\u7B14\u8BB0", "\u{1F4D2}", null, { id: "journal" });
  doc.home = library.id;
  doc.favorites = [hub.id, projects.id];
  const tags = (str) => str.split("|").map((pair) => {
    const [name, color] = pair.split(":");
    return { name, color };
  });
  const cols = [
    col("title", "\u6536\u85CF\u5185\u5BB9", 280),
    col("select", "\u4E3B\u9898", 125, { id: "topic", options: tags("\u4EA7\u54C1\u8BBE\u8BA1:green|\u5185\u5BB9\u521B\u4F5C:orange|\u5F00\u53D1\u6280\u672F:blue|\u77E5\u8BC6\u7BA1\u7406:pink|\u6444\u5F71:purple|\u5DE5\u4F5C\u65B9\u6CD5:brown") }),
    col("select", "\u5F62\u5F0F", 100, { id: "format", options: tags("\u6587\u7AE0:blue|\u6559\u7A0B:purple|\u5F00\u6E90\u9879\u76EE:green|\u8D44\u6E90:gray|\u6848\u4F8B:yellow|\u6587\u6863:orange") }),
    col("select", "\u9605\u8BFB\u72B6\u6001", 115, { id: "state", options: tags("\u5F85\u8BFB:yellow|\u9605\u8BFB\u4E2D:blue|\u5DF2\u8BFB:green|\u7A0D\u540E\u518D\u770B:gray") }),
    col("url", "\u539F\u59CB\u5165\u53E3", 245, { id: "source" }),
    col("date", "\u6536\u85CF\u65E5\u671F", 155, { id: "date" }),
    col("file", "\u9644\u4EF6", 200, { id: "files" }),
    col("multi", "\u6807\u7B7E", 170, { id: "tags", options: tags("\u5165\u95E8:green|\u5B9E\u7528:purple|\u7075\u611F:yellow") }),
    col("text", "\u6458\u8981", 300, { id: "summary" })
  ];
  const hidden = ["date", "files", "tags", "summary"];
  const table = createDB(doc, library, "\u9605\u8BFB\u6536\u85CF\u6E05\u5355", cols, [
    newView("table", "\u5168\u90E8\u6536\u85CF", { id: "reading", hidden: [...hidden] }),
    newView("table", "\u5F85\u8BFB", { id: "unread", hidden: [...hidden], filters: [{ col: "state", op: "eq", value: "\u5F85\u8BFB" }] })
  ]);
  table.id = "collection";
  const db = doc.dbs[table.db];
  library.blocks = [block("text", "\u6309\u4E3B\u9898\u6216\u9605\u8BFB\u72B6\u6001\u7B5B\u9009\u3002\u70B9\u51FB\u300C\u539F\u59CB\u5165\u53E3\u300D\u67E5\u770B\u539F\u6587\u3002"), table, block()];
  const reading = [
    ["\u754C\u9762\u8BBE\u8BA1\u6307\u5357\uFF5C\u8BA9\u4FE1\u606F\u5C42\u7EA7\u66F4\u6E05\u6670", "\u4EA7\u54C1\u8BBE\u8BA1", "\u6587\u7AE0", "\u5F85\u8BFB", "https://developer.apple.com/design/human-interface-guidelines/", "\u5148\u786E\u5B9A\u9875\u9762\u4E2D\u6700\u91CD\u8981\u7684\u4FE1\u606F\uFF0C\u518D\u51B3\u5B9A\u5B57\u53F7\u3001\u7559\u767D\u548C\u5F3A\u8C03\u8272\u3002"],
    ["\u5982\u4F55\u7528\u7F51\u683C\u4E0E\u95F4\u8DDD\u5EFA\u7ACB\u89C6\u89C9\u79E9\u5E8F", "\u4EA7\u54C1\u8BBE\u8BA1", "\u6559\u7A0B", "\u5F85\u8BFB", "https://m3.material.io/foundations/layout/understanding-layout/overview", "\u68B3\u7406\u5185\u5BB9\u533A\u7684\u5BF9\u9F50\u70B9\u3002\u68C0\u67E5\u7A84\u5C4F\u4E0B\u7684\u9605\u8BFB\u987A\u5E8F\u3002"],
    ["Blender\uFF5C\u4E09\u7EF4\u521B\u4F5C\u4E0E\u52A8\u753B\u5DE5\u5177", "\u5185\u5BB9\u521B\u4F5C", "\u5F00\u6E90\u9879\u76EE", "\u5F85\u8BFB", "https://www.blender.org/", "\u6574\u7406\u5E38\u7528\u7684\u5EFA\u6A21\u3001\u706F\u5149\u548C\u955C\u5934\u5DE5\u5177\u3002"],
    ["\u62CD\u6444\u524D\u7684\u51C6\u5907\u4E0E\u753B\u9762\u6784\u56FE", "\u6444\u5F71", "\u6559\u7A0B", "\u9605\u8BFB\u4E2D", "https://www.adobe.com/creativecloud/photography/discover/photo-composition.html", "\u62CD\u540C\u4E00\u4E2A\u573A\u666F\u65F6\uFF0C\u8BD5\u8BD5\u6539\u53D8\u89C6\u70B9\u548C\u4E3B\u4F53\u4F4D\u7F6E\u3002"],
    ["\u5199\u4F5C\u7D20\u6750\u5E93\u4E0E\u7075\u611F\u6536\u96C6", "\u5185\u5BB9\u521B\u4F5C", "\u8D44\u6E90", "\u5F85\u8BFB", "https://www.gutenberg.org/", "\u6309\u4F5C\u8005\u548C\u4E3B\u9898\u6574\u7406\u516C\u7248\u4F5C\u54C1\u3002"],
    ["\u5728\u7F51\u9875\u4E0A\u4F7F\u7528\u53EF\u53D8\u5B57\u4F53", "\u4EA7\u54C1\u8BBE\u8BA1", "\u6587\u7AE0", "\u5F85\u8BFB", "https://web.dev/articles/variable-fonts", "\u8BB0\u5F55\u4E2D\u82F1\u6DF7\u6392\u65F6\u4E0D\u540C\u5B57\u91CD\u7684\u89C6\u89C9\u5DEE\u5F02\u3002"],
    ["\u628A\u65E5\u5E38\u4EFB\u52A1\u505A\u6210\u53EF\u5207\u6362\u7684\u770B\u677F", "\u77E5\u8BC6\u7BA1\u7406", "\u6559\u7A0B", "\u5DF2\u8BFB", "https://www.notion.com/help/boards", "\u4EFB\u52A1\u72B6\u6001\u53EF\u4EE5\u4F5C\u4E3A\u5206\u7EC4\u4F9D\u636E\uFF0C\u540C\u4E00\u7EC4\u4EFB\u52A1\u4E5F\u53EF\u4EE5\u7528\u8868\u683C\u67E5\u770B\u3002"],
    ["\u5728\u6D4F\u89C8\u5668\u91CC\u64AD\u653E\u97F3\u9891\u548C\u89C6\u9891", "\u5F00\u53D1\u6280\u672F", "\u6587\u6863", "\u5F85\u8BFB", "https://developer.mozilla.org/zh-CN/docs/Web/Media", "\u6BD4\u8F83\u4E0D\u540C\u6D4F\u89C8\u5668\u652F\u6301\u7684\u5C01\u88C5\u683C\u5F0F\u3002"],
    ["\u5982\u4F55\u8BBE\u8BA1\u4E00\u5F20\u597D\u7528\u7684\u8D44\u6599\u8868", "\u77E5\u8BC6\u7BA1\u7406", "\u6587\u7AE0", "\u5F85\u8BFB", "https://www.notion.com/help/tables", "\u53EA\u628A\u9700\u8981\u7B5B\u9009\u548C\u6BD4\u8F83\u7684\u4FE1\u606F\u653E\u5728\u5217\u4E0A\uFF0C\u957F\u7BC7\u7B14\u8BB0\u7559\u5728\u8BE6\u60C5\u9875\u3002"],
    ["\u5B57\u4F53\u4E0E\u914D\u8272\u53C2\u8003", "\u4EA7\u54C1\u8BBE\u8BA1", "\u8D44\u6E90", "\u7A0D\u540E\u518D\u770B", "https://fonts.google.com/", "\u4E3A\u957F\u6587\u9009\u62E9\u6E05\u6670\u7684\u6B63\u6587\u5B57\u4F53\u3002"],
    ["\u5F00\u653E\u7684\u4EA4\u4E92\u5F0F\u56FE\u5F62\u6848\u4F8B\u96C6", "\u5F00\u53D1\u6280\u672F", "\u6848\u4F8B", "\u5F85\u8BFB", "https://observablehq.com/@d3/gallery", "\u770B\u770B\u5982\u4F55\u5C55\u793A\u4E00\u7EC4\u6570\u636E\u5728\u65F6\u95F4\u4E0A\u7684\u53D8\u5316\u3002"],
    ["\u4ECE\u96F6\u6574\u7406\u81EA\u5DF1\u7684\u77E5\u8BC6\u5E93", "\u5DE5\u4F5C\u65B9\u6CD5", "\u6559\u7A0B", "\u5F85\u8BFB", "https://www.notion.com/help/guides", "\u4ECE\u4E00\u4E2A\u5E38\u7528\u7684\u7D22\u5F15\u9875\u5F00\u59CB\u3002"],
    ["\u4EE3\u7801\u7248\u672C\u7BA1\u7406\u4E0E\u534F\u4F5C\u624B\u518C", "\u5F00\u53D1\u6280\u672F", "\u5F00\u6E90\u9879\u76EE", "\u5DF2\u8BFB", "https://git-scm.com/book/zh/v2", "\u68B3\u7406\u63D0\u4EA4\u3001\u5206\u652F\u548C\u5408\u5E76\u7684\u4F7F\u7528\u573A\u666F\u3002"],
    ["\u4E00\u4EFD\u53EF\u4EE5\u590D\u7528\u7684\u9879\u76EE\u6A21\u677F", "\u5DE5\u4F5C\u65B9\u6CD5", "\u6848\u4F8B", "\u5F85\u8BFB", "https://www.notion.com/help/database-templates", "\u6536\u96C6\u6BCF\u4E2A\u9879\u76EE\u90FD\u8981\u56DE\u7B54\u7684\u95EE\u9898\u3002"],
    ["\u5173\u7CFB\u4E0E\u6C47\u603B\u5982\u4F55\u8FDE\u63A5\u4E24\u5F20\u8868", "\u77E5\u8BC6\u7BA1\u7406", "\u6587\u6863", "\u9605\u8BFB\u4E2D", "https://www.notion.com/help/relations-and-rollups", "\u7528\u5173\u8054\u8FDE\u63A5\u9879\u76EE\u4E0E\u4EFB\u52A1\uFF0C\u7528\u6C47\u603B\u7EDF\u8BA1\u5B8C\u6210\u5EA6\u3002"]
  ];
  reading.forEach(([title, topic, format, state, source, summary], i) => {
    row(
      doc,
      db,
      title,
      { topic, format, state, source, date: plusDays(-i), summary, tags: [["\u5B9E\u7528", "\u7075\u611F", "\u5165\u95E8"][i % 3]] },
      { blocks: [block("h2", "\u9605\u8BFB\u7B14\u8BB0"), block("text", summary), block("h3", "\u53EF\u4EE5\u8BD5\u4E00\u8BD5"), block("todo", "\u8BB0\u4E0B\u4E00\u4E2A\u53EF\u4EE5\u5E94\u7528\u5230\u81EA\u5DF1\u9879\u76EE\u7684\u505A\u6CD5\u3002"), block()] }
    );
  });
  row(doc, db, "\u9605\u8BFB\u7B14\u8BB0", { state: "\u5F85\u8BFB" }, { template: true, blocks: [block("h2", "\u4E3B\u8981\u89C2\u70B9"), block(), block("h2", "\u6211\u7684\u60F3\u6CD5"), block(), block("todo", "\u6574\u7406\u53EF\u5B9E\u8DF5\u7684\u6B65\u9AA4")] });
  const taskBlock = createDB(
    doc,
    projects,
    "\u9879\u76EE\u4E0E\u4EFB\u52A1",
    [
      col("title", "\u4EFB\u52A1", 300),
      col("status", "\u72B6\u6001", 152, { id: "status" }),
      col("select", "\u4F18\u5148\u7EA7", 112, { id: "priority", options: tags("\u9AD8:red|\u4E2D:yellow|\u4F4E:blue") }),
      col("date", "\u8BA1\u5212\u65E5\u671F", 220, { id: "when" }),
      col("number", "\u9884\u8BA1\u5C0F\u65F6", 110, { id: "estimate" }),
      col("check", "\u5DF2\u590D\u76D8", 100, { id: "done" }),
      col("relation", "\u53C2\u8003\u8D44\u6599", 250, { id: "reading", target: db.id }),
      col("formula", "\u5269\u4F59\u5C0F\u65F6", 130, { id: "remaining", formula: 'if(prop("\u72B6\u6001") == "\u5DF2\u5B8C\u6210", 0, prop("\u9884\u8BA1\u5C0F\u65F6"))' })
    ],
    [
      newView("board", "\u770B\u677F", { group: "status", hidden: ["reading", "remaining", "estimate", "done", "status"] }),
      newView("table", "\u4EFB\u52A1\u6E05\u5355", { calc: { estimate: "sum", remaining: "sum" } }),
      newView("calendar", "\u65E5\u5386", { date: "when" }),
      newView("timeline", "\u65F6\u95F4\u7EBF", { date: "when" }),
      newView("chart", "\u4EFB\u52A1\u5206\u5E03", { group: "status", chart: "donut" })
    ]
  );
  projects.blocks = [taskBlock];
  projects.database = true;
  const tasks = doc.dbs[taskBlock.db];
  ["\u9009\u5B9A\u672C\u5468\u9009\u9898", "\u6574\u7406\u63D2\u56FE\u7D20\u6750", "\u62CD\u6444\u5206\u955C\u8349\u7A3F", "\u6574\u7406\u9605\u8BFB\u8D44\u6599\u5E93", "\u526A\u8F91\u7B2C\u4E00\u7248\u89C6\u9891", "\u7F16\u8F91\u6587\u7AE0\u5927\u7EB2", "\u590D\u76D8\u4E0A\u6B21\u53D1\u5E03", "\u5236\u4F5C\u5C01\u9762\u521D\u7A3F", "\u8BB0\u5F55\u8BFB\u8005\u53CD\u9988"].forEach((name, i) => {
    row(
      doc,
      tasks,
      name,
      {
        status: ["\u672A\u5F00\u59CB", "\u8FDB\u884C\u4E2D", "\u5DF2\u5B8C\u6210"][Math.floor(i / 3)],
        priority: ["\u4E2D", "\u9AD8", "\u4F4E"][i % 3],
        when: { start: plusDays(4 - i), end: plusDays(6 - i) },
        estimate: i % 4 + 1,
        done: i > 6,
        reading: [db.order[i]]
      },
      { blocks: [block("h2", "\u4EFB\u52A1\u8BB0\u5F55"), block("todo", "\u51C6\u5907\u7D20\u6750"), block("todo", "\u6574\u7406\u7ED3\u679C"), block()] }
    );
  });
  const linked = block("database", "", { linked: true, db: tasks.id, views: [newView("list", "\u8FDB\u884C\u4E2D", { filters: [{ col: "status", op: "eq", value: "\u8FDB\u884C\u4E2D" }], hidden: ["status", "reading", "done", "estimate", "remaining"] })] });
  hub.blocks = [block("h2", "\u5E38\u7528\u9875\u9762"), child(library), child(projects), child(notes), child(planning), block("divider"), linked, block()];
  notes.blocks = [block("quote", "\u5148\u8BB0\u4E0B\u6765\uFF0C\u7A0D\u540E\u518D\u6574\u7406\u3002"), block("h2", "\u7075\u611F"), block("bullet", "\u6536\u96C6\u4E00\u8DEF\u4E0A\u62CD\u5230\u7684\u5E97\u94FA\u62DB\u724C\uFF0C\u505A\u4E00\u7EC4\u57CE\u5E02\u5B57\u5F62\u56FE\u9274\u3002"), block("bullet", "\u6BCF\u5468\u9009\u4E00\u7BC7\u8BFB\u8FC7\u7684\u6587\u7AE0\uFF0C\u8BD5\u7740\u7528\u4E09\u53E5\u8BDD\u8BF4\u6E05\u5B83\u7684\u89C2\u70B9\u3002"), block("h2", "\u4ECA\u5929"), block("todo", "\u628A\u7075\u611F\u5F52\u5230\u4E0D\u540C\u7684\u4E3B\u9898\u3002"), block()];
  planning.blocks = [
    block("h2", "\u672C\u5468\u60F3\u5B8C\u6210\u7684\u4E8B"),
    block("todo", "\u6574\u7406\u6536\u85CF\u5939"),
    block("todo", "\u8BFB\u5B8C\u4E00\u7BC7\u957F\u6587"),
    block("todo", "\u5B8C\u6210\u4E00\u6B21\u6237\u5916\u62CD\u6444"),
    block("h2", "\u65F6\u95F4\u5B89\u6392"),
    block("table", "", { cells: [["\u65F6\u95F4", "\u5468\u4E00\u81F3\u5468\u4E09", "\u5468\u56DB\u81F3\u5468\u4E94", "\u5468\u672B"], ["\u4E0A\u5348", "\u4E13\u6CE8\u5199\u4F5C", "\u9879\u76EE\u6536\u5C3E", "\u6237\u5916\u62CD\u6444"], ["\u4E0B\u5348", "\u8D44\u6599\u6574\u7406", "\u526A\u8F91", "\u590D\u76D8"]], header: true, first: true, widths: [110, 190, 190, 190] }),
    block()
  ];
  journal.blocks = [block("h2", "\u8BFB\u5B8C\u4E4B\u540E"), block("text", "\u6709\u54EA\u4E9B\u60F3\u6CD5\u503C\u5F97\u7559\u4E0B\uFF1F"), block("number", "\u5370\u8C61\u6700\u6DF1\u7684\u4E00\u53E5\u8BDD"), block("number", "\u4E0E\u5176\u4ED6\u4E66\u7684\u8054\u7CFB"), block("number", "\u63A5\u4E0B\u6765\u60F3\u5C1D\u8BD5\u7684\u4E8B"), block()];
  guide.blocks = [
    block("callout", "\u6240\u6709\u793A\u4F8B\u90FD\u53EF\u4EE5\u76F4\u63A5\u4FEE\u6539\u3002\u7F16\u8F91\u540E\u4F1A\u81EA\u52A8\u4FDD\u5B58\uFF0C\u5DE5\u4F5C\u533A\u83DC\u5355\u91CC\u53EF\u4EE5\u5BFC\u51FA\u5B8C\u6574\u5907\u4EFD\u3002", { emoji: "\u{1F4A1}" }),
    block("h2", "\u5FEB\u901F\u5F00\u59CB"),
    block("number", "\u70B9\u51FB\u5DE6\u4FA7\u300C\u65B0\u5EFA\u9875\u9762\u300D\u3002\u5728\u7A7A\u884C\u8F93\u5165 /\uFF0C\u9009\u62E9\u6807\u9898\u3001\u5F85\u529E\u3001\u56FE\u7247\u6216\u6570\u636E\u5E93\u3002"),
    block("number", "\u9009\u4E2D\u4E00\u6BB5\u6587\u5B57\u53EF\u4EE5\u52A0\u7C97\u3001\u6807\u6CE8\u989C\u8272\u6216\u63D2\u5165\u94FE\u63A5\u3002\u62D6\u52A8\u5DE6\u4FA7\u516D\u4E2A\u70B9\u8C03\u6574\u6BB5\u843D\u987A\u5E8F\u3002"),
    block("number", "\u6309 \u2318 K \u6216 Ctrl K \u641C\u7D22\u6574\u4E2A\u5DE5\u4F5C\u533A\u3002\u7528 @ \u63D0\u53CA\u5176\u4ED6\u9875\u9762\u3002"),
    block("h2", "\u8FDB\u9636\u4F7F\u7528"),
    child(media),
    child(info),
    block("h2", "\u6570\u636E\u4FDD\u5B58"),
    block("text", "\u6D4F\u89C8\u5668\u7248\u5B58\u50A8\u5728\u5F53\u524D\u8BBE\u5907\u7684\u5F53\u524D\u6D4F\u89C8\u5668\u4E2D\u3002\u6E05\u9664\u7F51\u7AD9\u6570\u636E\u6216\u7ED3\u675F\u65E0\u75D5\u4F1A\u8BDD\u524D\uFF0C\u8BF7\u5148\u5BFC\u51FA\u5907\u4EFD\u3002"),
    block("text", "\u79C1\u6709\u7248\u901A\u8FC7 SSH \u8FDE\u63A5\u670D\u52A1\u5668\u3002\u4E24\u4E2A\u5165\u53E3\u4E92\u76F8\u72EC\u7ACB\uFF0C\u53EF\u4EE5\u7528\u5B8C\u6574\u5907\u4EFD\u8FC1\u79FB\u9875\u9762\u548C\u9644\u4EF6\u3002"),
    block("divider"),
    block("link", "", { page: library.id }),
    block()
  ];
  media.blocks = [
    block("text", "\u628A\u56FE\u7247\u6216\u89C6\u9891\u62D6\u8FDB\u6B63\u6587\uFF0C\u6216\u8F93\u5165 /\u56FE\u7247\u3001/\u89C6\u9891 \u9009\u62E9\u672C\u673A\u6587\u4EF6\u3002\u622A\u56FE\u53EF\u4EE5\u76F4\u63A5\u7C98\u8D34\u3002"),
    block("h2", "\u6574\u7406\u7D20\u6750"),
    block("bullet", "\u70B9\u51FB\u56FE\u7247\u67E5\u770B\u539F\u56FE\u3002\u62D6\u52A8\u8FB9\u7F18\u6539\u53D8\u5BBD\u5EA6\uFF0C\u5728\u4E0B\u65B9\u6DFB\u52A0\u8BF4\u660E\u3002"),
    block("bullet", "\u89C6\u9891\u53EF\u4EE5\u5728\u6B63\u6587\u4E2D\u64AD\u653E\u3002\u6D4F\u89C8\u5668\u65E0\u6CD5\u89E3\u7801\u7684\u6587\u4EF6\u4ECD\u80FD\u4E0B\u8F7D\u3002"),
    block("bullet", "\u5728\u6570\u636E\u5E93\u4E2D\u6DFB\u52A0\u300C\u6587\u4EF6\u548C\u5A92\u4F53\u300D\u5C5E\u6027\uFF0C\u6216\u5728\u753B\u5ECA\u5361\u7247\u4E2D\u653E\u7F6E\u56FE\u7247\u3002"),
    block()
  ];
  info.blocks = [
    block("h2", "\u540C\u4E00\u4EFD\u5185\u5BB9\uFF0C\u591A\u79CD\u89C6\u56FE"),
    block("text", "\u6253\u5F00\u300C\u9879\u76EE\u4E0E\u4EFB\u52A1\u300D\uFF0C\u5728\u770B\u677F\u91CC\u62D6\u52A8\u4EFB\u52A1\uFF0C\u518D\u5207\u56DE\u8868\u683C\u67E5\u770B\u72B6\u6001\u3002\u6BCF\u4E2A\u89C6\u56FE\u53EF\u4EE5\u5206\u522B\u8BBE\u7F6E\u7B5B\u9009\u3001\u6392\u5E8F\u548C\u5206\u7EC4\u3002"),
    block("link", "", { page: projects.id }),
    block("h2", "\u7528\u516C\u5F0F\u8BA1\u7B97\u5269\u4F59\u5DE5\u65F6"),
    block("code", 'if(prop("\u72B6\u6001") == "\u5DF2\u5B8C\u6210", 0, prop("\u9884\u8BA1\u5C0F\u65F6"))', { language: "Formula" }),
    block("text", '\u8F93\u5165 prop("\u5C5E\u6027\u540D") \u5F15\u7528\u4E00\u5217\u3002\u53EF\u4EE5\u4F7F\u7528\u52A0\u51CF\u4E58\u9664\u3001if\u3001round\u3001sum\u3001length\u3001contains\u3001dateBetween \u7B49\u51FD\u6570\u3002'),
    block("h2", "\u8FDE\u63A5\u4E0D\u540C\u6570\u636E\u5E93"),
    block("text", "\u5148\u5EFA\u300C\u5173\u8054\u300D\u5C5E\u6027\u5E76\u9009\u62E9\u76EE\u6807\u6570\u636E\u5E93\uFF0C\u518D\u6DFB\u52A0\u300C\u6C47\u603B\u300D\u5C5E\u6027\u3002\u9009\u62E9\u8981\u7EDF\u8BA1\u7684\u5B57\u6BB5\u548C\u8BA1\u7B97\u65B9\u5F0F\u3002"),
    block()
  ];
  return doc;
}
export {exampleWorkspace}
