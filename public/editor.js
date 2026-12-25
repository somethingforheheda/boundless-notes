// Auto-generated from web/editor.ts by ops/web-build.ts. Do not edit directly.
import {S, change, typing, title, editing, locationFor, pageURL} from './state.js'
import {workspaceName, newPage, block, blockTrees, canMergeBlocks, normalizeColumnGroups, shiftBlockSubtree, splicePastedBlocks, pages, ancestors, trashed, copyPage, newView, createDB, col, layouts, sourceBlock, dayKey, uid, clone, clamp, safeURL, colors} from './model.js'
import {$, $$, h, div, span, grow, append, btn, ib, icon, input, toggle, label, item, line, note, checkbox, pageIcon, pop, submenu, closeFlyout, hasPop, dismiss, pos, modal, modalHead, closeModal, promptText, copyText, toast, tip, L, pref, preferences, stop, prettyTime} from './ui.js'
import {cleanHTML, fillRich, plain, textHTML, saveRange, restoreRange, insertRich, wrapRange, splitAt, caret, offsetOf, parseMarkdown, colorList, linkPrompt, setupRich} from './rich.js'
import {simpleTable, simpleData} from './simple.js'
import {parseDelimited} from './model.js'
import {setupSelection, removeBlocks} from './blocks.js'
import {importedCaption} from './model.js'
import {mediaBlock, mediaPicker, pickBlockMedia, previewNode, insertMedia, mediaKind, linkMedia, embedURL} from './media.js'
import {touchMove, moving, markEdge, animateUI, flashCopied} from './motion.js'
import {templateGallery} from './templates.js'
const blockTypes = {
  text: ["paragraph", "\u6587\u672C", "Text", "\u666E\u901A\u6BB5\u843D", "plain paragraph"],
  h1: ["h1", "\u4E00\u7EA7\u6807\u9898", "Heading 1", "\u5927\u6807\u9898", "h1 #"],
  h2: ["h2", "\u4E8C\u7EA7\u6807\u9898", "Heading 2", "\u4E2D\u6807\u9898", "h2 ##"],
  h3: ["h3", "\u4E09\u7EA7\u6807\u9898", "Heading 3", "\u5C0F\u6807\u9898", "h3 ###"],
  page: ["addPage", "\u5B50\u9875\u9762", "Page", "\u521B\u5EFA\u4E00\u4E2A\u5D4C\u5957\u9875\u9762", "subpage"],
  todo: ["checkSquare", "\u5F85\u529E\u5217\u8868", "To-do list", "\u8BB0\u5F55\u5E76\u52FE\u9009\u4EFB\u52A1", "check checklist []"],
  bullet: ["list", "\u65E0\u5E8F\u5217\u8868", "Bulleted list", "\u7528\u5706\u70B9\u5206\u9694\u6761\u76EE", "bullet -"],
  number: ["number", "\u6709\u5E8F\u5217\u8868", "Numbered list", "\u81EA\u52A8\u7F16\u53F7", "number 1."],
  toggle: ["right", "\u6298\u53E0\u5217\u8868", "Toggle list", "\u5C55\u5F00\u6216\u6536\u8D77\u5B50\u5185\u5BB9", "toggle >"],
  quote: ["quote", "\u5F15\u7528", "Quote", "\u7A81\u51FA\u4E00\u6BB5\u8BDD", "quote"],
  callout: ["bulb", "\u6807\u6CE8", "Callout", "\u5E26\u56FE\u6807\u7684\u63D0\u793A\u6846", "callout"],
  divider: ["divider", "\u5206\u5272\u7EBF", "Divider", "\u5206\u9694\u5185\u5BB9", "line ---"],
  table: ["table", "\u7B80\u5355\u8868\u683C", "Simple table", "\u81EA\u7531\u7F16\u8F91\u884C\u548C\u5217", "table \u8868\u683C"],
  database: ["table", "\u8868\u683C\u89C6\u56FE \xB7 \u6570\u636E\u5E93", "Table view \xB7 Database", "\u7528\u5C5E\u6027\u3001\u89C6\u56FE\u548C\u7B5B\u9009\u7BA1\u7406\u8BB0\u5F55", "database table view inline \u5185\u5D4C \u8868\u683C"],
  board: ["board", "\u770B\u677F\u89C6\u56FE", "Board view", "\u6309\u72B6\u6001\u5206\u7EC4\u5E76\u62D6\u52A8\u5361\u7247", "board kanban"],
  gallery: ["gallery", "\u753B\u5ECA\u89C6\u56FE", "Gallery view", "\u5C55\u793A\u56FE\u7247\u4E0E\u5361\u7247", "gallery"],
  list: ["list", "\u5217\u8868\u89C6\u56FE", "List view", "\u7D27\u51D1\u7684\u6570\u636E\u5E93\u5217\u8868", "list view"],
  calendar: ["calendar", "\u65E5\u5386\u89C6\u56FE", "Calendar view", "\u6309\u65E5\u671F\u6392\u5217\u8BB0\u5F55", "calendar"],
  timeline: ["timeline", "\u65F6\u95F4\u7EBF\u89C6\u56FE", "Timeline view", "\u5C55\u793A\u8DE8\u5929\u8BA1\u5212", "timeline"],
  chart: ["chart", "\u56FE\u8868\u89C6\u56FE", "Chart view", "\u67F1\u72B6\u56FE\u3001\u6761\u5F62\u56FE\u3001\u6298\u7EBF\u56FE\u6216\u73AF\u5F62\u56FE", "chart \u56FE\u8868 \u67F1\u72B6\u56FE \u6761\u5F62\u56FE \u6298\u7EBF\u56FE \u73AF\u5F62\u56FE \u997C\u56FE bar column line donut pie"],
  form: ["form", "\u8868\u5355\u89C6\u56FE", "Form view", "\u901A\u8FC7\u8868\u5355\u5F55\u5165\u6570\u636E\u5E93", "form"],
  linked: ["arrowUpRight", "\u5173\u8054\u6570\u636E\u5E93\u89C6\u56FE", "Linked view of database", "\u5728\u8FD9\u91CC\u663E\u793A\u53E6\u4E00\u4E2A\u6570\u636E\u5E93", "linked database"],
  image: ["image", "\u56FE\u7247", "Image", "\u4E0A\u4F20\u6216\u5D4C\u5165\u56FE\u7247", "photo image"],
  video: ["video", "\u89C6\u9891", "Video", "\u4E0A\u4F20\u6216\u5D4C\u5165\u89C6\u9891", "movie mp4 video"],
  audio: ["audio", "\u97F3\u9891", "Audio", "\u63D2\u5165\u97F3\u9891\u64AD\u653E\u5668", "music mp3"],
  file: ["clip", "\u6587\u4EF6", "File", "\u4E0A\u4F20\u4E00\u4E2A\u9644\u4EF6", "attachment file"],
  bookmark: ["link", "\u7F51\u9875\u4E66\u7B7E", "Web bookmark", "\u4FDD\u5B58\u7F51\u9875\u5165\u53E3", "url bookmark"],
  code: ["code", "\u4EE3\u7801", "Code", "\u63D2\u5165\u7B49\u5BBD\u4EE3\u7801\u5757", "code"],
  link: ["arrowUpRight", "\u94FE\u63A5\u5230\u9875\u9762", "Link to page", "\u5F15\u7528\u5DE5\u4F5C\u533A\u4E2D\u7684\u9875\u9762", "link to page"],
  toc: ["list", "\u76EE\u5F55", "Table of contents", "\u81EA\u52A8\u6536\u96C6\u5F53\u524D\u9875\u6807\u9898", "toc"],
  columns: ["panel", "\u4E24\u680F", "2 columns", "\u5E76\u6392\u6392\u7248", "columns 2col \u4E24\u680F \u5206\u680F"],
  columns3: ["panel", "\u4E09\u680F", "3 columns", "\u4E09\u5217\u5E76\u6392\u6392\u7248", "columns3 3col \u4E09\u680F \u5206\u680F"],
  date: ["calendar", "\u4ECA\u5929\u7684\u65E5\u671F", "Today", "\u63D2\u5165\u4ECA\u5929\u7684\u65E5\u671F", "today \u4ECA\u5929"]
};
const richTypes = ["text", "h1", "h2", "h3", "todo", "bullet", "number", "toggle", "quote", "callout", "code"];
const lists = ["bullet", "number", "todo"];
const mediaTypes = ["image", "video", "audio", "file"];
const placeholders = { h1: ["\u4E00\u7EA7\u6807\u9898", "Heading 1"], h2: ["\u4E8C\u7EA7\u6807\u9898", "Heading 2"], h3: ["\u4E09\u7EA7\u6807\u9898", "Heading 3"], todo: ["\u5F85\u529E", "To-do"], bullet: ["\u5217\u8868", "List"], number: ["\u5217\u8868", "List"], toggle: ["\u6298\u53E0\u5217\u8868", "Toggle"], quote: ["\u5F15\u7528", "Quote"], callout: ["\u5199\u70B9\u4EC0\u4E48\u2026", "Callout"], code: ["\u8F93\u5165\u4EE3\u7801\u2026", "Type code\u2026"] };
const byId = (p, id) => p.blocks.find((b) => b.id === id);
const element = (p, b) => $('[data-doc="' + p.id + '"] .block[data-bid="' + (b?.id || b) + '"]');
let slash = null;
function subtree(p, b) {
  const i = p.blocks.indexOf(b);
  let end = i + 1;
  while (end < p.blocks.length && (p.blocks[end].depth || 0) > (b.depth || 0)) end++;
  return p.blocks.slice(i, end);
}
function focusBlock(p, b, at = "end") {
  queueMicrotask(() => {
    const target = element(p, b);
    if (!target) return;
    const field2 = $(".rich,.simple-edit,.db-title", target);
    if (!field2) {
      target.scrollIntoView({ block: "nearest" });
      return;
    }
    caret(field2, at);
    if (!field2.textContent) field2.scrollIntoView({ block: "nearest" });
  });
}
function addText(p, idx, depth = 0) {
  const next = block("text", "", { depth });
  change(title(p), () => p.blocks.splice(idx, 0, next), true, p);
  focusBlock(p, next);
}
function removeBlock(p, b) {
  removeBlocks(p, [b], true);
}
const blockEditable = (p, b) => S.doc.pages[p.id] === p && p.blocks.includes(b) && !p.locked && !p.database && (!S.team || S.team.canEdit(p));
function cloneBlocks(p, run) {
  const groups = /* @__PURE__ */ new Map();
  return run.map((x) => {
    const other = { ...clone(x), id: uid() };
    if (x.columns) {
      if (!groups.has(x.columns)) groups.set(x.columns, uid());
      other.columns = groups.get(x.columns);
    }
    if (x.type === "page" && S.doc.pages[x.page]) other.page = copyPage(S.doc, S.doc.pages[x.page], { parent: p.id }).id;
    if (x.type === "database") {
      const db = S.doc.dbs[x.db];
      other.views.forEach((v) => v.id = uid());
      if (!x.linked && db) {
        const dest = { ...clone(db), id: uid(), order: [], templates: [], seq: 0, title: db.title + L(" \u526F\u672C", " copy") };
        S.doc.dbs[dest.id] = dest;
        other.db = dest.id;
        for (const id of [...db.order, ...db.templates]) {
          const src = S.doc.pages[id];
          if (src && !src.trash) copyPage(S.doc, src, { db: dest.id, parent: p.id });
        }
      }
    }
    return other;
  });
}
function duplicateBlock(p, b) {
  if (!blockEditable(p, b)) return;
  let copy;
  change(title(p), () => {
    const run = subtree(p, b), copies = cloneBlocks(p, run);
    copy = copies[0];
    p.blocks.splice(p.blocks.indexOf(b) + run.length, 0, ...copies);
  }, true, p);
  focusBlock(p, copy);
}
function moveBlocks(p, roots) {
  const list = roots.filter((b) => blockEditable(p, b));
  if (!list.length) return;
  const run = blockTrees(p.blocks, list);
  const canMoveTo = (dest) => dest && S.doc.pages[dest.id] === dest && !dest.locked && !dest.database && dest.id !== p.id && (!S.team || S.team.canEdit(dest)) && !ancestors(S.doc, dest.id).some((x) => run.some((y) => y.type === "page" && y.page === x.id || y.type === "database" && !y.linked && y.db === x.db));
  S.pickPage(L("\u79FB\u52A8\u5230", "Move to"), (dest) => {
    const liveRoots = roots.filter((b) => blockEditable(p, b));
    if (!liveRoots.length || !canMoveTo(dest)) return;
    const liveRun = blockTrees(p.blocks, liveRoots), picked = new Set(liveRun);
    S.releaseBlocks?.();
    change(title(dest), () => {
      p.blocks = p.blocks.filter((x) => !picked.has(x));
      if (!p.blocks.length) p.blocks.push(block());
      for (const x of liveRun) {
        delete x.columns;
        delete x.side;
        if (x.type === "page" && S.doc.pages[x.page]) S.doc.pages[x.page].parent = dest.id;
        if (x.type === "database" && !x.linked) {
          const db = S.doc.dbs[x.db];
          if (db) {
            for (const id of [...db.order, ...db.templates]) if (S.doc.pages[id]?.parent === db.page) S.doc.pages[id].parent = dest.id;
            db.page = dest.id;
          }
        }
      }
      dest.blocks.push(...liveRun);
      p.updated = Date.now();
    }, true, dest);
    toast(L("\u5DF2\u79FB\u52A8\u5230\u300C", "Moved to \u201C") + title(dest) + L("\u300D", "\u201D"), L("\u6253\u5F00", "Open"), () => S.navigate(dest));
  }, canMoveTo);
}
function moveBlock(p, b) {
  moveBlocks(p, [b]);
}
function turnIntoPage(p, b) {
  if (!blockEditable(p, b) || !richTypes.includes(b.type)) return;
  if (S.team && !S.team.canNew(p)) return;
  const run = subtree(p, b);
  const baseDepth = b.depth || 0;
  const child = newPage(plain(b.html).trim(), p.id);
  if (pref.defaultFull) child.full = true;
  if (pref.defaultSmall) child.small = true;
  const nested = run.slice(1);
  change(L("\u8F6C\u6362\u4E3A\u5B50\u9875\u9762", "Turn into page"), () => {
    S.doc.pages[child.id] = child;
    if (nested.length) {
      child.blocks = nested.map((x) => {
        const copy = { ...x, depth: Math.max(0, (x.depth || 0) - baseDepth - 1) };
        delete copy.columns;
        delete copy.side;
        if (copy.type === "page" && S.doc.pages[copy.page]) S.doc.pages[copy.page].parent = child.id;
        if (copy.type === "database" && !copy.linked && S.doc.dbs[copy.db]) {
          const db = S.doc.dbs[copy.db];
          for (const id of [...db.order, ...db.templates]) if (S.doc.pages[id]?.parent === db.page) S.doc.pages[id].parent = child.id;
          db.page = child.id;
        }
        return copy;
      });
    }
    const linkBlock = block("page", "", { page: child.id, depth: baseDepth, ...b.columns ? { columns: b.columns, side: b.side } : {} });
    p.blocks.splice(p.blocks.indexOf(b), run.length, linkBlock);
    if (!pref.open.includes(p.id)) {
      pref.open.push(p.id);
      preferences();
    }
  }, true, p);
  toast(L("\u5DF2\u8F6C\u6362\u4E3A\u5B50\u9875\u9762", "Turned into page"), L("\u6253\u5F00", "Open"), () => S.navigate(child, { focus: true }));
}
function asType(p, b, type) {
  if (!richTypes.includes(type) || b.type === type || !blockEditable(p, b)) return;
  change(title(p), () => {
    b.type = type;
    if (type === "todo") b.checked = false;
    if (type === "callout") b.emoji = b.emoji || "\u{1F4A1}";
  }, true, p);
  focusBlock(p, b);
}
function turnBlocksType(p, items, type) {
  if (!richTypes.includes(type)) return;
  const targets = items.filter((b) => blockEditable(p, b) && richTypes.includes(b.type) && b.type !== type);
  if (!targets.length) return;
  change(title(p), () => {
    for (const b of targets) {
      b.type = type;
      if (type === "todo") b.checked = false;
      if (type === "callout") b.emoji = b.emoji || "\u{1F4A1}";
    }
  }, true, p);
}
function typeActions(p, b) {
  return [
    ...richTypes.map((type) => {
      const [ic, zh, en] = blockTypes[type];
      return item(ic, L(zh, en), () => asType(p, b, type), b.type === type ? icon("check", 16) : null);
    }),
    ...!S.team || !S.team.public ? [line(), item("addPage", L("\u5B50\u9875\u9762", "Page"), () => turnIntoPage(p, b), "\u2318 \u2325 9")] : []
  ];
}
function convert(p, b, target) {
  pop(target, [label(L("\u8F6C\u6362\u4E3A", "Turn into")), typeActions(p, b)], { width: 228 });
}
function convertBlocks(p, items, target) {
  const rich = items.filter((b) => richTypes.includes(b.type));
  if (!rich.length) return;
  const uniform = rich.every((b) => b.type === rich[0].type) ? rich[0].type : "";
  pop(target, [label(L("\u6279\u91CF\u8F6C\u6362\u4E3A", "Turn into")), ...richTypes.map((type) => {
    const [ic, zh, en] = blockTypes[type];
    return item(ic, L(zh, en), () => turnBlocksType(p, items, type), uniform === type ? icon("check", 16) : null);
  })], { width: 218, above: true, sheet: true });
}
function blockMenu(p, b, target, options = {}) {
  const editable2 = blockEditable(p, b);
  const text = plain(b.html || "") || (b.cells || []).flat().map(plain).join(" ");
  const quoted = options.selection;
  const team = S.team?.blockItems(p, b, quoted);
  const kind = blockTypes[b.type];
  const presentation = editable2 && richTypes.includes(b.type) ? [
    submenu("refresh", L("\u8F6C\u6362\u4E3A", "Turn into"), () => typeActions(p, b)),
    submenu("palette", L("\u533A\u5757\u989C\u8272", "Block color"), () => colorList((c, bg) => {
      if (!blockEditable(p, b)) return false;
      change(title(p), () => {
        b.color = c;
        b.bg = !!c && bg;
      }, true, p);
    }, { fg: b.bg ? "" : b.color || "", bg: b.bg ? b.color || "" : "" }), { mobileSheet: true })
  ] : [];
  const editingActions = [
    item("link", L("\u590D\u5236\u533A\u5757\u94FE\u63A5", "Copy block link"), () => copyText(pageURL(p, { block: b.id }))),
    editable2 ? item("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => duplicateBlock(p, b)) : null,
    editable2 ? item("corner", L("\u79FB\u52A8\u5230", "Move to"), () => moveBlock(p, b)) : null,
    editable2 ? item("trash", L("\u5220\u9664\u533A\u5757", "Delete block"), () => {
      if (blockEditable(p, b)) removeBlock(p, b);
    }, null, "danger") : null
  ].filter(Boolean);
  const collaboration = team?.collaboration ?? [item("comment", L("\u6DFB\u52A0\u8BC4\u8BBA", "Comment"), () => comments(p, b, quoted?.text))];
  const ai = team?.ai ?? [];
  const extra = [
    ...options.format ?? [],
    !p.database ? item("checkSquare", L("\u9009\u62E9\u5185\u5BB9\u5757", "Select block"), () => S.selectBlocks(p, b)) : null,
    S.store.private ? item("id", L("\u590D\u5236\u5185\u5BB9\u5757 ID", "Copy block ID"), () => copyText(b.id)) : null,
    editable2 && b.columns ? item("text", L("\u53D6\u6D88\u5206\u680F", "Remove columns"), () => {
      if (blockEditable(p, b)) change(title(p), () => {
        for (const x of p.blocks) if (x.columns === b.columns) {
          delete x.columns;
          delete x.side;
        }
      }, true, p);
    }) : null
  ].filter(Boolean);
  const groups = [presentation, editingActions, collaboration, ai].filter((items) => items.length);
  const actions = [...groups.flat(), ...extra];
  const body = div("block-menu-actions");
  const searchBox = input("", L("\u641C\u7D22\u533A\u5757\u64CD\u4F5C\u2026", "Search block actions\u2026"), draw, { autocomplete: "off" });
  const meta = div("block-menu-meta");
  const activity = span("block-menu-date");
  const locale = L("zh-CN", "en-US");
  const chars = [...text.replace(/\s/g, "")].length;
  const words = Intl.Segmenter ? [...new Intl.Segmenter(locale, { granularity: "word" }).segment(text)].filter((x) => x.isWordLike).length : text.trim().split(/\s+/).filter(Boolean).length;
  if (chars) meta.append(span("", L(words + " \u4E2A\u8BCD \xB7 " + chars + " \u4E2A\u5B57\u7B26", words + " words \xB7 " + chars + " characters")));
  if (S.team?.blockLastEdit && S.team.role(p) === 5 && !S.team.public) {
    const edit = div("block-menu-edit", span("", L("\u533A\u5757\u4E0A\u6B21\u7F16\u8F91", "Block last edited")), activity);
    edit.hidden = true;
    meta.prepend(edit);
    void S.team.blockLastEdit(p, b).then((info) => {
      if (!info || !activity.closest("#pop")) return;
      activity.textContent = [info.name, prettyTime(info.stamp, true)].filter(Boolean).join(" \xB7 ");
      edit.hidden = false;
      menu?.reposition();
    });
  }
  let menu;
  function draw() {
    closeFlyout(false, true);
    body.replaceChildren();
    actions.forEach((node) => node.classList.remove("current"));
    const q = searchBox.value.trim().toLocaleLowerCase(locale);
    if (q) {
      const matches = actions.filter((node) => node.textContent.toLocaleLowerCase(locale).includes(q));
      append(body, matches.length ? matches : note(L("\u6CA1\u6709\u627E\u5230\u64CD\u4F5C", "No matching actions")));
      matches[0]?.classList.add("current");
    } else {
      groups.forEach((items, i) => append(body, i ? line() : null, items));
      if (extra.length) append(body, line(), submenu("more", L("\u66F4\u591A\u533A\u5757\u9009\u9879", "More block options"), () => extra));
    }
    menu?.reposition();
  }
  draw();
  menu = pop(target, [
    div("block-menu-head", kind ? icon(kind[0], 15) : icon("paragraph", 15), span("", kind ? L(kind[1], kind[2]) : L("\u533A\u5757\u64CD\u4F5C", "Block actions"))),
    div("page-menu-search", icon("search", 15), searchBox),
    body,
    meta
  ], { width: 278, align: "right", sheet: true, cls: "block-menu", focus: innerWidth > 680 ? searchBox : null, close: options.close });
  menu.setAttribute("aria-label", L("\u533A\u5757\u64CD\u4F5C", "Block actions"));
}
function putBlock(p, b, next, opts = {}) {
  const replace = opts.replace || b.type === "text" && !plain(b.html) && !opts.below;
  change(title(p), () => {
    const index = p.blocks.indexOf(b);
    if (replace) {
      next.id = b.id;
      p.blocks.splice(index, 1, next);
    } else p.blocks.splice(index + 1, 0, next);
    next.depth = b.depth || 0;
    if (b.columns) {
      next.columns = b.columns;
      next.side = b.side;
    }
    if (!richTypes.includes(next.type) && !["divider", "toc"].includes(next.type) && p.blocks.at(-1) === next) p.blocks.push(block());
  }, true, p);
  focusBlock(p, next, opts.select ? "all" : "end");
  return next;
}
const chartTypeNames = { bar: ["\u6761\u5F62\u56FE", "Horizontal bar"], column: ["\u67F1\u72B6\u56FE", "Vertical bar"], line: ["\u6298\u7EBF\u56FE", "Line chart"], donut: ["\u73AF\u5F62\u56FE", "Donut chart"] };
function chartTypeForQuery(q = "") {
  const s = String(q || "").toLowerCase().trim();
  if (s.includes("\u6298\u7EBF") || s.includes("\u66F2\u7EBF") || /\bline\b/.test(s)) return "line";
  if (s.includes("\u73AF\u5F62") || s.includes("\u997C") || /\b(donut|pie)\b/.test(s)) return "donut";
  if (s.includes("\u6761\u5F62") || s.includes("\u6A2A") || /\bbar\b/.test(s)) return "bar";
  return "column";
}
function chartCategoryColumn() {
  return col("select", L("\u5206\u7C7B", "Category"), void 0, { options: [
    { name: L("\u5206\u7C7B A", "Category A"), color: "blue" },
    { name: L("\u5206\u7C7B B", "Category B"), color: "green" },
    { name: L("\u5206\u7C7B C", "Category C"), color: "orange" }
  ] });
}
function configureView(db, layout, name, opts = {}) {
  const v = newView(layout, name || L(...layouts[layout]));
  if (["board", "chart"].includes(layout)) {
    let group = db.columns.find((c) => c.type === "status") || db.columns.find((c) => ["select", "multi", "check", "relation"].includes(c.type));
    if (!group) {
      group = layout === "chart" ? chartCategoryColumn() : col("status", L("\u72B6\u6001", "Status"));
      db.columns.push(group);
    }
    v.group = group.id;
    if (layout === "board") v.hidden = [group.id];
  }
  if (layout === "chart") {
    v.chart = ["bar", "column", "line", "donut"].includes(opts?.chart) ? opts.chart : "column";
    const measure = db.columns.find((c) => ["number", "formula", "rollup"].includes(c.type));
    if (measure) v.chartValue = measure.id;
  }
  if (["calendar", "timeline"].includes(layout)) {
    let date = db.columns.find((c) => c.type === "date");
    if (!date) {
      date = col("date", L("\u65E5\u671F", "Date"));
      db.columns.push(date);
    }
    v.date = date.id;
  }
  return v;
}
function newDatabase(p, b, type, opts = {}) {
  const layout = type === "database" ? "table" : type;
  let next;
  change(title(p), () => {
    const columns = layout === "chart" ? [col("title", L("\u540D\u79F0", "Name")), chartCategoryColumn(), col("number", L("\u6570\u503C", "Value"))] : [col("title", L("\u540D\u79F0", "Name")), col("multi", L("\u6807\u7B7E", "Tags"))];
    if (layout === "board") columns.splice(1, 0, col("status", L("\u72B6\u6001", "Status")));
    next = createDB(S.doc, p, "", columns);
    const db = S.doc.dbs[next.db];
    if (layout === "chart") {
      const kind = ["bar", "column", "line", "donut"].includes(opts.chart) ? opts.chart : "column";
      next.views = [configureView(db, "chart", L(...chartTypeNames[kind]), { chart: kind }), newView("table", L("\u6570\u636E\u8868", "Table"))];
    } else {
      next.views = [configureView(db, layout)];
    }
    const i = p.blocks.indexOf(b);
    const replace = opts.replace || b.type === "text" && !plain(b.html) && !opts.below;
    if (replace) {
      next.id = b.id;
      p.blocks.splice(i, 1, next);
    } else p.blocks.splice(i + 1, 0, next);
    if (p.blocks.at(-1) === next) p.blocks.push(block());
  }, true, p);
  focusBlock(p, next);
}
function linkDatabase(p, b, opts = {}) {
  const dbs = Object.values(S.doc.dbs).filter((db) => !db.trash && !trashed(S.doc, S.doc.pages[db.page]));
  modal([modalHead(L("\u9009\u62E9\u6570\u636E\u6E90", "Select a data source")), div("modal-body", dbs.length ? dbs.map((db) => item("table", db.title || title(S.doc.pages[db.page]), () => {
    closeModal();
    const view = clone(sourceBlock(S.doc, db)?.views[0] || newView());
    view.id = uid();
    putBlock(p, b, block("database", "", { db: db.id, linked: true, views: [view] }), opts);
  }, title(S.doc.pages[db.page]))) : note(L("\u8BF7\u5148\u65B0\u5EFA\u4E00\u4E2A\u6570\u636E\u5E93\u3002", "Create a database first.")))], { width: 470 });
}
function insertKind(p, b, type, opts = {}) {
  dismiss();
  if (p.locked) return;
  if (type === "database" || Object.hasOwn(layouts, type) && type !== "table") return newDatabase(p, b, type, opts);
  if (type === "linked") return linkDatabase(p, b, opts);
  if (type === "link") return S.pickPage(L("\u94FE\u63A5\u5230\u9875\u9762", "Link to page"), (target) => putBlock(p, b, block("link", "", { page: target.id }), opts), (dest) => dest.id !== p.id);
  if (type === "page") {
    if (S.team && !S.team.canNew(p)) return;
    const child = newPage("", p.id);
    if (pref.defaultFull) child.full = true;
    if (pref.defaultSmall) child.small = true;
    change(title(p), () => {
      S.doc.pages[child.id] = child;
      const i = p.blocks.indexOf(b), replace = opts.replace || !opts.below && b.type === "text" && !plain(b.html);
      p.blocks.splice(i + Number(!replace), Number(replace), block("page", "", { page: child.id }));
      if (!pref.open.includes(p.id)) {
        pref.open.push(p.id);
        preferences();
      }
    }, false, p);
    S.navigate(child, { focus: true });
    return;
  }
  if (type === "columns" || type === "columns3") {
    const count = type === "columns3" ? 3 : 2;
    const group = uid(), created = Array.from({ length: count }, (_, side) => block("text", "", { columns: group, side }));
    change(title(p), () => {
      const replace = opts.replace || !b.html && b.type === "text" && !opts.below;
      p.blocks.splice(p.blocks.indexOf(b) + Number(!replace), Number(replace), ...created);
    }, true, p);
    focusBlock(p, created[0]);
    return;
  }
  if (type === "bookmark" && !opts.url) {
    return promptText(L("\u6DFB\u52A0\u7F51\u9875\u4E66\u7B7E", "Add web bookmark"), "", (value) => {
      const url = safeURL(value);
      if (url) putBlock(p, b, block("bookmark", "", { url, name: new URL(url).hostname }), opts);
    }, "https://");
  }
  const next = type === "date" ? block("text", dayKey()) : block(type, "", type === "table" ? simpleData() : type === "callout" ? { emoji: "\u{1F4A1}" } : type === "bookmark" ? { url: opts.url, name: new URL(opts.url).hostname } : opts.media ? { media: opts.media } : {});
  putBlock(p, b, next, opts);
  if (mediaTypes.includes(type) && !opts.media) {
    queueMicrotask(() => {
      const el = element(p, next);
      if (!el) return;
      pickBlockMedia(el, p, next);
    });
  }
  if (["divider", "toc"].includes(type)) addText(p, p.blocks.indexOf(next) + 1);
}
function slashMenu(p, b, target, filter = "", fromTyping = false) {
  const q = filter.toLowerCase().trim();
  const r = pos(target);
  const matches = Object.entries(blockTypes).filter(([id, meta]) => (id + " " + meta.join(" ")).toLowerCase().includes(q));
  matches.sort((a, b2) => Number(b2[0] === q || b2[1][1] === q) - Number(a[0] === q || a[1][1] === q));
  if (!matches.length && fromTyping && !S.team?.matchSlash(q)) {
    dismiss();
    return;
  }
  const nodes = [];
  const lookup = fromTyping ? null : input("", L("\u67E5\u627E\u5185\u5BB9\u5757\u2026", "Find a block\u2026"));
  const list = div("slash-items");
  const run = (type) => {
    const opts = { replace: fromTyping, below: !fromTyping && !!plain(b.html) };
    if (type === "chart") opts.chart = chartTypeForQuery(lookup?.value ?? q);
    insertKind(p, b, type, opts);
  };
  function populate(rows) {
    list.replaceChildren();
    S.team?.slash(list, p, b, lookup?.value ?? q, fromTyping);
    for (const [type, [ic, zh, en, hint]] of rows) {
      if (!q && ["text", "database", "image", "toc"].includes(type)) {
        const sections = { text: L("\u57FA\u7840\u5757", "Basic blocks"), database: L("\u6570\u636E\u5E93", "Database"), image: L("\u5A92\u4F53", "Media"), toc: L("\u9AD8\u7EA7\u5757", "Advanced") };
        list.append(label(sections[type]));
      }
      const choice = item(div("block-type-icon", icon(ic, 20)), div("slash-copy", span("", L(zh, en)), pref.lang === "zh" ? span("sub", hint) : null), () => run(type), null, "slash-item");
      choice.onpointermove = () => {
        $$(".item.current", list).forEach((n) => n.classList.remove("current"));
        choice.classList.add("current");
      };
      list.append(choice);
    }
    $(".item", list)?.classList.add("current");
  }
  populate(matches);
  if (lookup) {
    nodes.push(div("pad", lookup));
    lookup.oninput = () => populate(matches.filter(([id, m]) => (id + " " + m.join(" ")).toLowerCase().includes(lookup.value.toLowerCase())));
  }
  nodes.push(list);
  const box = pop(r, nodes, { sheet: !fromTyping, cls: "slash-menu", width: 294, focus: lookup, arrows: !fromTyping, close: () => {
    slash = null;
  } });
  if (fromTyping) slash = { el: target, box };
}
function mention(p, b, el, match) {
  const q = match[1].toLowerCase();
  const targets = pages(S.doc).filter((t) => t.id !== p.id && title(t).toLowerCase().includes(q)).slice(0, 16);
  const extra = S.team?.mentionItems(p, q, (who) => {
    if (!el.isConnected || !range.startContainer.isConnected) return;
    el.focus();
    if (who.id) {
      wrapRange(el, range, "span", { "data-person": who.id, class: "bl-user-mention", contenteditable: "false" }, "@" + who.name);
      document.execCommand("insertText", false, " ");
    } else {
      restoreRange(range);
      document.execCommand("delete");
      who.run();
    }
  }) || [];
  if (!targets.length && !extra.length) {
    dismiss();
    return;
  }
  const range = saveRange();
  if (!range || range.startContainer.nodeType !== 3 || range.startOffset < match[0].length) return;
  range.setStart(range.startContainer, range.startOffset - match[0].length);
  const list = targets.map((dest) => item(pageIcon(dest), title(dest), () => {
    el.focus();
    wrapRange(el, range, "a", { href: locationFor(dest), "data-ref": dest.id, class: "mention" }, title(dest));
    document.execCommand("insertText", false, " ");
  }));
  const box = pop(pos(range), [extra, targets.length ? label(L("\u63D0\u53CA\u9875\u9762", "Mention a page")) : null, list], { width: 310, close: () => {
    slash = null;
  }, arrows: false });
  $(".item", box)?.classList.add("current");
  slash = { el, box };
}
function commandKeys(e, el) {
  if (!slash || slash.el !== el || !hasPop()) return false;
  const items = $$(".item", slash.box), chosen = $(".current", slash.box) || items[0];
  if (["ArrowDown", "ArrowUp"].includes(e.key)) {
    stop(e);
    const i = items.indexOf(chosen);
    chosen?.classList.remove("current");
    const next = items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
    next?.classList.add("current");
    next?.scrollIntoView({ block: "nearest" });
  } else if (["Enter", "Tab"].includes(e.key) && chosen) {
    stop(e);
    chosen.click();
  } else if (e.key === "Escape") {
    stop(e);
    dismiss("escape");
  } else return false;
  return true;
}
function editInput(e, p, b, el) {
  const html = cleanHTML(el.innerHTML);
  typing(p, b.id, () => {
    if (p.notionLayout && b.type === "text" && !b.mediaCaption) {
      const prior = p.blocks[p.blocks.indexOf(b) - 1];
      if (importedCaption(prior, b) === "paragraph") {
        prior.caption = "";
        b.mediaCaption = true;
      }
    }
    b.html = html;
  });
  if (e.isComposing || b.type === "code") return;
  if (S.team?.onText(p, b, el)) return;
  const text = el.textContent || "", at = offsetOf(el);
  if (at === text.length && /^[/／][^/／\n]{0,25}$/.test(text)) {
    slashMenu(p, b, el, text.slice(1), true);
    return;
  }
  const match = text.slice(0, at).match(/[@＠]([^@＠\s]{0,36})$/);
  if (match) {
    mention(p, b, el, match);
    return;
  }
  if (slash) dismiss();
  if (at === text.length && b.type === "text" && ["---", "```"].includes(text)) {
    e?.preventDefault?.();
    insertKind(p, b, text === "---" ? "divider" : "code", { replace: true });
    return;
  }
  if (at === text.length && e.inputType === "insertText" && /[*~`]$/.test(text) && getSelection()?.anchorNode?.nodeType === 3) {
    const token = text.match(/(\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|`([^`\n]+)`|(?<!\*)\*([^*\s](?:[^*\n]*[^*\s])?)\*)$/);
    if (token) {
      const r = saveRange();
      if (r && r.startOffset >= token[0].length) {
        const tag = token[2] ? "strong" : token[3] ? "s" : token[4] ? "code" : "em";
        r.setStart(r.startContainer, r.startOffset - token[0].length);
        wrapRange(el, r, tag, {}, token[2] || token[3] || token[4] || token[5]);
      }
    }
  }
}
function indentBlocks(p, b, direction) {
  const run = subtree(p, b);
  const current = b.depth || 0, prev = p.blocks[p.blocks.indexOf(b) - 1];
  const target = clamp(current + direction, 0, Math.min(8, prev ? (prev.depth || 0) + 1 : 0));
  change(title(p), () => {
    for (const sub of run) sub.depth = clamp((sub.depth || 0) + target - current, 0, 8);
  }, true, p);
  focusBlock(p, b);
}
function neighbor(p, b, direction) {
  let i = p.blocks.indexOf(b) + direction;
  while (i >= 0 && i < p.blocks.length) {
    const next = p.blocks[i];
    if (element(p, next) && richTypes.includes(next.type)) return next;
    i += direction;
  }
}
function blockKey(e, p, b, el) {
  if (S.team?.onKey(e, p, b, el)) return;
  if (e.isComposing || e.keyCode === 229 || p.locked || commandKeys(e, el)) return;
  const key = e.key, mod = e.metaKey || e.ctrlKey, selection = getSelection();
  const index = p.blocks.indexOf(b), offset = offsetOf(el), text = el.textContent || "";
  const collapsed = selection.isCollapsed;
  if (mod && !e.altKey) {
    const lower = key.toLowerCase();
    if (lower === "a" && !collapsed && selection.toString() === text && text) {
      stop(e);
      S.selectBlocks(p, p.blocks[0], p.blocks.at(-1));
      return;
    }
    if (lower === "d") {
      stop(e);
      duplicateBlock(p, b);
      return;
    }
    if (lower === "k" && !collapsed) {
      stop(e);
      linkPrompt(el, saveRange());
      return;
    }
    if (lower === "e" && !collapsed) {
      stop(e);
      wrapRange(el, saveRange(), "code");
      return;
    }
    if (lower === "s" && e.shiftKey) {
      stop(e);
      document.execCommand("strikeThrough");
      return;
    }
    if (key === "Enter" && ["todo", "toggle"].includes(b.type)) {
      stop(e);
      change(title(p), () => {
        if (b.type === "todo") b.checked = !b.checked;
        else b.closed = !b.closed;
      }, true, p);
      focusBlock(p, b, offset);
      return;
    }
    if (e.shiftKey && ["ArrowUp", "ArrowDown"].includes(key)) {
      stop(e);
      let moved = false;
      change(title(p), () => {
        moved = shiftBlockSubtree(p.blocks, index, key === "ArrowUp" ? -1 : 1);
      }, true, p);
      if (moved) focusBlock(p, b, offset);
      return;
    }
  }
  if (mod && e.altKey && /^Digit[0-9]$/.test(e.code)) {
    const type = ["text", "h1", "h2", "h3", "todo", "bullet", "number", "toggle", "code", "page"][Number(e.code.at(-1))];
    stop(e);
    if (type === "page") turnIntoPage(p, b);
    else asType(p, b, type);
    return;
  }
  if (key === " " && b.type === "text" && collapsed && offset === text.length) {
    const kind = { "#": "h1", "##": "h2", "###": "h3", "-": "bullet", "*": "bullet", "+": "bullet", "1.": "number", "1)": "number", "[]": "todo", "[ ]": "todo", "[x]": "todo", "[X]": "todo", ">": "toggle", '"': "quote", "|": "quote", "\uFF01": "callout", "!": "callout" }[text];
    if (typeof kind === "string") {
      stop(e);
      change(title(p), () => {
        b.type = kind;
        b.html = "";
        if (kind === "todo") b.checked = text === "[x]" || text === "[X]";
        if (kind === "callout" && !b.emoji) b.emoji = "\u{1F4A1}";
      }, true, p);
      focusBlock(p, b);
      return;
    }
  }
  if (key === "Tab") {
    stop(e);
    if (b.type === "code") document.execCommand("insertText", false, "  ");
    else indentBlocks(p, b, e.shiftKey ? -1 : 1);
    return;
  }
  if (key === "Enter") {
    stop(e);
    if (e.shiftKey || b.type === "code" && !mod) {
      document.execCommand("insertLineBreak");
      return;
    }
    if (!text && ((b.depth || 0) > 0 || [...lists, "quote", "toggle", "callout"].includes(b.type))) {
      if (b.depth) indentBlocks(p, b, -1);
      else asType(p, b, "text");
      return;
    }
    const [before, after] = splitAt(el);
    const nested = b.type === "toggle" && !b.closed;
    const next = block(lists.includes(b.type) ? b.type : "text", "", { html: after, depth: (b.depth || 0) + Number(nested) });
    if (b.columns) {
      next.columns = b.columns;
      next.side = b.side;
    }
    const at = b.type === "toggle" && b.closed ? index + subtree(p, b).length : index + 1;
    change(title(p), () => {
      b.html = before;
      if (!before && after && /^h[123]$/.test(b.type)) {
        next.type = b.type;
        b.type = "text";
      }
      p.blocks.splice(at, 0, next);
    }, true, p);
    focusBlock(p, next, 0);
    return;
  }
  if (key === "Backspace" && collapsed && offset === 0 && !mod && !e.altKey) {
    if (el.innerHTML.includes("<br>") && text.length && selection.anchorNode !== el.firstChild && selection.anchorNode !== el) return;
    stop(e);
    if (b.type !== "text") {
      asType(p, b, "text");
      return;
    }
    if (b.depth) {
      indentBlocks(p, b, -1);
      return;
    }
    const prev = p.blocks[index - 1];
    if (prev && canMergeBlocks(prev, b, richTypes) && element(p, prev)) {
      const old = plain(prev.html).length;
      change(title(p), () => {
        prev.html += b.html;
        p.blocks.splice(index, 1);
        normalizeColumnGroups(p.blocks);
      }, true, p);
      focusBlock(p, prev, old);
    } else if (prev && !text && (!b.columns || p.blocks.some((x) => x !== b && x.columns === b.columns && (x.side || 0) === (b.side || 0)))) {
      removeBlock(p, b);
    } else if (!prev) caret($('[data-doc="' + p.id + '"] .page-title'));
    return;
  }
  if (key === "Delete" && collapsed && offset === text.length && !mod) {
    const next = p.blocks[index + 1];
    if (next && canMergeBlocks(b, next, richTypes) && element(p, next)) {
      stop(e);
      change(title(p), () => {
        if (next.type === "toggle" && next.closed) {
          for (const child of subtree(p, next).slice(1)) child.depth = Math.max(0, (child.depth || 0) - 1);
        }
        b.html += next.html;
        p.blocks.splice(index + 1, 1);
        normalizeColumnGroups(p.blocks);
      }, true, p);
      focusBlock(p, b, offset);
    }
    return;
  }
  if (!mod && !e.shiftKey && !e.altKey && collapsed && ["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(key)) {
    const down = key === "ArrowDown" || key === "ArrowRight", side = key === "ArrowLeft" || key === "ArrowRight";
    const range = saveRange(), rect = range && pos(range), outer = pos(el);
    if (side && (down ? offset < text.length : offset > 0)) return;
    if (!side && rect?.height && (down ? outer.bottom - rect.bottom : rect.top - outer.top) > parseFloat(getComputedStyle(el).lineHeight) * 0.82) return;
    const next = neighbor(p, b, down ? 1 : -1);
    if (next) {
      stop(e);
      focusBlock(p, next, side ? down ? 0 : "end" : Math.min(offset, plain(next.html).length));
    } else if (!down && !index) {
      stop(e);
      caret($('[data-doc="' + p.id + '"] .page-title'), "end");
    }
    return;
  }
  if (key === "Escape") {
    stop(e);
    S.selectBlocks(p, b);
  }
}
function pasteBlock(e, p, b, el) {
  if (p.locked) return;
  stop(e);
  const clip = e.clipboardData;
  if (clip.files?.length) {
    insertMedia(p, p.blocks.indexOf(b), [...clip.files]);
    return;
  }
  const text = clip.getData("text/plain") || "", html = clip.getData("text/html");
  if (b.type === "code") {
    document.execCommand("insertText", false, text);
    return;
  }
  if (!el.textContent && text.includes("	") && (text.includes("\n") || /<table[\s>]/i.test(html))) {
    try {
      const cells = parseDelimited(text, "	").map((r) => r.map(textHTML));
      const n = Math.max(...cells.map((r) => r.length));
      if (n > 1 && cells.length) {
        for (const r of cells) while (r.length < n) r.push("");
        putBlock(p, b, block("table", "", { cells, widths: Array(n).fill(clamp(Math.floor(690 / n), 120, 260)), header: true }), { replace: true });
        return;
      }
    } catch {
    }
  }
  const url = /^https?:\/\/[^\s]+$/i.test(text) && safeURL(text);
  if (url) {
    const sel = saveRange();
    if (!sel) return;
    if (!sel.collapsed) {
      wrapRange(el, sel, "a", { href: url, target: "_blank", rel: "noopener noreferrer" });
      return;
    }
    const startEmpty = !el.textContent;
    wrapRange(el, sel, "a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text);
    if (startEmpty) {
      const kind = embedURL(url) ? "video" : mediaKind({ url });
      pop(el, [
        label(L("\u7C98\u8D34\u4E3A", "Paste as")),
        item("link", L("\u7F51\u5740", "URL"), () => {
        }),
        item("book", L("\u521B\u5EFA\u4E66\u7B7E", "Create bookmark"), () => insertKind(p, b, "bookmark", { replace: true, url })),
        kind !== "file" && url.startsWith("https:") ? item(kind, L("\u5D4C\u5165\u5A92\u4F53", "Embed media"), () => insertKind(p, b, kind, { replace: true, media: linkMedia(url, kind) })) : null
      ]);
    }
    return;
  }
  if (!text.includes("\n") && !text.includes("\r")) {
    if (html) insertRich(html);
    else if (!el.textContent && /^(#{1,3} |[-*] |>\s|```)/.test(text)) {
      const entries = parseMarkdown(text);
      if (entries[0]) putBlock(p, b, entries[0], { replace: true });
    } else document.execCommand("insertText", false, text);
    return;
  }
  const [before, after] = splitAt(el);
  const parsed = parseMarkdown(text);
  if (!parsed.length) return;
  const blocks = splicePastedBlocks(b, before, after, parsed, richTypes);
  change(title(p), () => p.blocks.splice(p.blocks.indexOf(b), 1, ...blocks), true, p);
  const last = blocks.at(-1);
  focusBlock(p, last, richTypes.includes(last.type) ? Math.max(0, plain(last.html).length - plain(after).length) : 0);
}
function editable(p, b, first = false) {
  const placeholder = placeholders[b.type] ? L(...placeholders[b.type]) : L("\u8F93\u5165\u300C/\u300D\u4F7F\u7528\u547D\u4EE4", "Type \u2018/\u2019 for commands");
  const el = fillRich(h("div", {
    class: "rich" + (first ? " first" : "") + (b.checked && b.type === "todo" ? " done" : ""),
    contenteditable: !p.locked,
    role: "textbox",
    "aria-multiline": "true",
    "aria-label": placeholder,
    "data-placeholder": p.locked ? "" : placeholder,
    spellcheck: b.type !== "code",
    dir: "auto",
    oninput: (e) => editInput(e, p, b, el),
    oncompositionend: () => {
      if (el.isConnected) editInput({}, p, b, el);
    },
    onkeydown: (e) => blockKey(e, p, b, el),
    onpaste: (e) => pasteBlock(e, p, b, el),
    onblur: () => {
      if (!el.textContent && el.innerHTML === "<br>") el.replaceChildren();
    }
  }), b.html);
  return el;
}
function markClosed(p, b) {
  const opened = !!b.closed;
  change(title(p), () => b.closed = !b.closed, true, p);
  const svg = document.querySelector('.block[data-bid="' + CSS.escape(b.id) + '"] .toggle-marker svg');
  if (svg) animateUI(svg, [{ rotate: opened ? "-90deg" : "90deg" }, { rotate: "0deg" }], 170);
}
function renderRich(p, b, i, num) {
  const el = editable(p, b, !i && p.blocks.length === 1);
  if (b.type === "todo") {
    const box = checkbox(b.checked, (yes) => {
      if (p.locked) return;
      change(title(p), () => {
        b.checked = yes;
        el.classList.toggle("done", yes);
      }, false, p);
    }, L("\u5B8C\u6210\u5F85\u529E", "Complete to-do"));
    box.disabled = !!p.locked;
    return div("rich-wrap", span("marker", box), el);
  }
  if (b.type === "bullet") return div("rich-wrap", span("marker bullet-marker", icon(["bullet", "bulletRing", "bulletSquare"][(b.depth || 0) % 3], 16)), el);
  if (b.type === "number") return div("rich-wrap", span("marker number-marker", num + "."), el);
  if (b.type === "toggle") return div("rich-wrap", btn(b.closed ? "right" : "down", null, () => markClosed(p, b), "marker toggle-marker", L("\u6298\u53E0\u6216\u5C55\u5F00", "Toggle"), 15), el);
  if (b.type === "callout") return div("callout-wrap", btn(null, b.emoji === "\u2726" && (b.aiSpec || b.agentId) ? icon("sparkles", 18) : b.emoji || icon("bulb", 18), (e, t) => {
    if (!p.locked) emojiPicker(t, (x) => change(title(p), () => b.emoji = x, true, p));
  }, "callout-icon"), el);
  if (b.type === "code") {
    const lang = btn(null, [span("truncate", b.language || "Plain text"), icon("down", 12)], (e, t) => !p.locked && pop(t, ["Plain text", "JavaScript", "TypeScript", "Python", "SQL", "Shell", "JSON", "HTML", "CSS", "Go", "Java", "C", "C++", "Rust", "Markdown", "Formula"].map((name) => item("code", name, () => change(title(p), () => b.language = name, true, p)))), "btn small subtle code-lang");
    const wrapBtn = btn("wrap", L("\u6362\u884C", "Wrap"), () => {
      if (!p.locked) change(title(p), () => b.noWrap = !b.noWrap, true, p);
    }, "btn small subtle" + (b.noWrap ? "" : " active"));
    wrapBtn.setAttribute("aria-pressed", String(!b.noWrap));
    const copyBtn = btn("duplicate", L("\u590D\u5236", "Copy"), (_e, t) => {
      copyText(plain(b.html));
      flashCopied(t);
    }, "btn small subtle code-copy");
    return div("code-block", div("code-head", lang, grow(), wrapBtn, copyBtn), div(b.noWrap ? "raw-code" : "", el));
  }
  return el;
}
function dragBlock(p, b, el, grip) {
  if (grip) {
    grip.draggable = true;
    touchMove(grip, el, "block", () => {
      dismiss();
      S.drag = { type: "block", page: p.id, id: b.id };
    }, () => S.drag = null, ".block[data-bid]", (t) => blockMenu(p, b, t));
    grip.ondragstart = (e) => {
      e.stopPropagation();
      dismiss();
      const drag = S.drag = { type: "block", page: p.id, id: b.id };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", plain(b.html) || b.type);
      e.dataTransfer.setDragImage(el, 12, 10);
      requestAnimationFrame(() => {
        if (S.drag === drag && el.isConnected) el.classList.add("drag-source");
      });
    };
    grip.ondragend = () => {
      S.drag = null;
      el.classList.remove("drag-source");
      $$(".drop-before,.drop-after,.drop-left,.drop-right").forEach((n) => n.classList.remove("drop-before", "drop-after", "drop-left", "drop-right"));
    };
  }
  const clear = () => markEdge(el);
  el.ondragover = (e) => {
    const file = e.dataTransfer.types.includes("Files");
    if (!file && (S.drag?.type !== "block" || S.drag.page !== p.id || S.drag.id === b.id)) return;
    stop(e);
    const r = pos(el);
    const side = !file && !b.columns && b.type !== "database" && (e.clientX < r.left + 26 ? "left" : e.clientX > r.right - 30 ? "right" : "");
    markEdge(el, side || (e.clientY < r.top + r.height / 2 ? "before" : "after"));
    e.dataTransfer.dropEffect = file ? "copy" : "move";
  };
  el.ondragleave = (e) => {
    if (!el.contains(e.relatedTarget)) clear();
  };
  el.ondrop = (e) => {
    const before = el.classList.contains("drop-before"), side = el.classList.contains("drop-left") ? "left" : el.classList.contains("drop-right") ? "right" : "";
    clear();
    if (e.dataTransfer?.files.length) {
      stop(e);
      insertMedia(p, p.blocks.indexOf(b), [...e.dataTransfer.files], { before });
      return;
    }
    if (S.drag?.type !== "block" || p.id !== S.drag.page) return;
    stop(e);
    const source = byId(p, S.drag.id);
    S.drag = null;
    if (!source || subtree(p, source).includes(b)) return;
    change(title(p), () => {
      const items = subtree(p, source);
      p.blocks.splice(p.blocks.indexOf(source), items.length);
      const group = side ? uid() : b.columns;
      if (side) {
        b.columns = group;
        b.side = side === "left" ? 1 : 0;
      }
      const shift = (b.depth || 0) - (source.depth || 0);
      for (const x of items) {
        x.depth = clamp((x.depth || 0) + shift, 0, 8);
        if (group) {
          x.columns = group;
          x.side = side ? 1 - b.side : b.side;
        } else {
          delete x.columns;
          delete x.side;
        }
      }
      p.blocks.splice(p.blocks.indexOf(b) + Number(side ? side === "right" : !before), 0, ...items);
      normalizeColumnGroups(p.blocks);
    }, true, p);
  };
}
function blockContents(p, b, i, num) {
  if (richTypes.includes(b.type)) return renderRich(p, b, i, num);
  if (b.type === "divider") return div("divider-block", h("hr"));
  if (b.type === "table") return simpleTable(p, b, !!p.locked);
  if (b.type === "database") return S.database(p, b);
  if (mediaTypes.includes(b.type)) return mediaBlock(p, b, p.locked);
  if (["page", "link"].includes(b.type)) {
    const dest = S.doc.pages[b.page];
    if (!dest || trashed(S.doc, dest)) return b.type === "page" ? null : span("muted", L("\u9875\u9762\u5DF2\u79FB\u9664", "Page removed"));
    const link = btn(pageIcon(dest, 20), [span("page-link-name", title(dest)), b.type === "link" ? icon("arrowUpRight", 14) : null], () => S.navigate(dest), "page-link");
    link.oncontextmenu = (e) => {
      stop(e);
      S.pageMenu(dest, e, true);
    };
    return link;
  }
  if (b.type === "bookmark") {
    const url = safeURL(b.url);
    const link = h(
      "a",
      { class: "bookmark", href: url || null, target: "_blank", rel: "noopener noreferrer" },
      icon("link", 21),
      div("grow", div("truncate bookmark-title", b.name || url), div("truncate muted", url)),
      icon("external", 16)
    );
    if (!p.locked) link.oncontextmenu = (e) => {
      stop(e);
      promptText(L("\u4E66\u7B7E\u540D\u79F0", "Bookmark name"), b.name || "", (v) => change(title(p), () => b.name = v, true, p));
    };
    return link;
  }
  if (b.type === "toc") {
    const heads = p.blocks.filter((x) => /^h[123]$/.test(x.type) && x.html);
    return div("toc", heads.length ? heads.map((x) => h("button", { class: "toc-row", style: { paddingLeft: 12 * (Number(x.type.at(-1)) - 1) + "px" }, onclick: () => jumpTo(p, x.id) }, plain(x.html))) : span("muted", L("\u9875\u9762\u6807\u9898\u4F1A\u81EA\u52A8\u663E\u793A\u5728\u8FD9\u91CC", "Headings will appear here")));
  }
  return fillRich(div("rich"), b.html);
}
function renderBlock(p, b, i, num) {
  const body = blockContents(p, b, i, num);
  if (!body) return null;
  const el = h("div", {
    class: "block b-" + b.type + (colors.includes(b.color) ? " color-" + b.color + (b.bg ? " bg-mark" : " fg-mark") : ""),
    "data-bid": b.id,
    style: { "--indent": (b.depth || 0) * 25 + "px" }
  });
  el.style.setProperty("--indent", (b.depth || 0) * 25 + "px");
  if (b.mediaCaption || p.notionLayout && importedCaption(p.blocks[i - 1], b) === "paragraph") el.classList.add("media-caption");
  if (!p.locked) {
    const grip = ib("grip", tip(L("\u62D6\u52A8\u6392\u5E8F", "Drag to move"), L("\u70B9\u51FB\u67E5\u770B\u64CD\u4F5C", "Click for menu")), (e, t) => e.shiftKey ? S.extendBlocks(p, b) : blockMenu(p, b, t), "tiny grip", 18);
    const handle = div("block-handle", ib("plus", L("\u6DFB\u52A0\u5185\u5BB9\u5757", "Add a block"), (e, t) => slashMenu(p, b, t), "tiny", 17), grip);
    el.append(handle);
    dragBlock(p, b, el, grip);
  }
  el.append(body);
  const decoration = S.team?.ai.decoration(p, b);
  if (decoration) el.append(decoration);
  const count = S.team?.commentCount(p, b) || p.comments?.filter((c) => c.block === b.id && !c.resolved).length;
  if (count) el.append(btn("comment", String(count), () => comments(p, b), "btn small block-comment"));
  return el;
}
function renderBlocks(p) {
  const root = div("blocks");
  let closedDepth = -1, group = null, columns = null;
  const counters = [];
  p.blocks.forEach((b, i) => {
    const depth = b.depth || 0;
    if (closedDepth !== -1 && depth > closedDepth) return;
    closedDepth = b.type === "toggle" && b.closed ? depth : -1;
    counters.length = depth + 1;
    counters[depth] = b.type === "number" ? (counters[depth] || 0) + 1 : 0;
    const el = renderBlock(p, b, i, counters[depth]);
    if (!el) return;
    if (b.columns) {
      if (group !== b.columns) {
        group = b.columns;
        let maxSide = 1;
        for (let j = i; j < p.blocks.length && p.blocks[j].columns === group; j++) maxSide = Math.max(maxSide, p.blocks[j].side || 0);
        const count = Math.min(3, Math.max(2, maxSide + 1));
        columns = div("columns" + (count === 3 ? " columns-3" : ""), ...Array.from({ length: count }, () => div("column")));
        if (count === 2 && Number.isFinite(b.columnRatio)) {
          const ratio = Math.min(80, Math.max(20, b.columnRatio));
          columns.style.gridTemplateColumns = "minmax(0," + ratio + "fr) minmax(0," + (100 - ratio) + "fr)";
        }
        root.append(columns);
      }
      columns.children[clamp(b.side || 0, 0, columns.children.length - 1)].append(el);
    } else {
      group = null;
      columns = null;
      root.append(el);
    }
  });
  return root;
}
function jumpTo(p, id) {
  let target = element(p, id);
  if (!target && byId(p, id)) {
    for (const b of p.blocks) if (b.closed && subtree(p, b).some((x) => x.id === id)) b.closed = false;
    S.render();
    target = element(p, id);
  }
  if (!target) return;
  target.scrollIntoView({ behavior: moving() ? "smooth" : "instant", block: "center" });
  target.classList.add("flash");
  setTimeout(() => target.classList.remove("flash"), 1600);
}
function comments(p, b, quote) {
  if (S.team) return S.team.comments(p, b, quote);
  const text = h("textarea", { class: "input", placeholder: L("\u6DFB\u52A0\u8BC4\u8BBA\u2026", "Add a comment\u2026"), rows: 3 });
  const list = div("comments-list");
  let resolved = false;
  const draw = () => {
    const entries = (p.comments || []).filter((c) => (!b || b.id === c.block) && !!c.resolved === resolved);
    list.replaceChildren(...entries.map((c) => div(
      "comment",
      div(
        "row",
        span("workspace-logo", "B"),
        span("grow", workspaceName(S.doc)),
        span("meta", new Date(c.time).toLocaleString()),
        ib(c.resolved ? "undo" : "check", c.resolved ? L("\u91CD\u65B0\u6253\u5F00", "Reopen") : L("\u89E3\u51B3", "Resolve"), () => {
          change(title(p), () => c.resolved = !c.resolved, true, p);
          draw();
        }, "tiny"),
        ib("trash", L("\u5220\u9664", "Delete"), () => {
          change(title(p), () => p.comments = p.comments.filter((x) => x !== c), true, p);
          draw();
        }, "tiny")
      ),
      c.block ? btn(null, c.quote || plain(byId(p, c.block)?.html) || L("\u5173\u8054\u5185\u5BB9\u5757", "Linked block"), () => {
        closeModal();
        jumpTo(p, c.block);
      }, "btn small muted") : null,
      div("comment-body", c.text)
    )));
    if (!entries.length) list.append(note(L("\u8FD9\u91CC\u8FD8\u6CA1\u6709\u8BC4\u8BBA\u3002", "No comments here yet.")));
  };
  const submit = () => {
    if (!text.value.trim()) return;
    change(title(p), () => {
      p.comments ??= [];
      p.comments.push({ id: uid(), block: b?.id || null, quote, text: text.value.trim(), time: Date.now() });
    }, true, p);
    text.value = "";
    resolved = false;
    draw();
  };
  text.onkeydown = (e) => {
    if (!e.isComposing && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
      stop(e);
      submit();
    }
  };
  draw();
  modal([
    modalHead(L("\u8BC4\u8BBA", "Comments")),
    div(
      "modal-body stack",
      toggle(L("\u663E\u793A\u5DF2\u89E3\u51B3\u7684\u8BC4\u8BBA", "Show resolved"), false, (v) => {
        resolved = v;
        draw();
      }),
      list,
      quote ? div("muted", quote) : null,
      text
    ),
    div("modal-foot", btn("comment", L("\u53D1\u9001", "Send"), submit, "btn primary"))
  ], { width: 500, focus: text });
}
const emojiList = [
  ["\u5E38\u7528", "Frequently used", "\u{1F4DA} \u{1F4DD} \u{1F4CC} \u{1F4D6} \u{1F4D2} \u{1F9ED} \u270D\uFE0F \u{1F4CE} \u{1F3AF} \u{1F4A1} \u2B50\uFE0F \u{1F516} \u2705 \u{1F525} \u{1F331} \u{1F5D3}\uFE0F \u2728 \u{1F5C2}\uFE0F \u{1F4C1} \u{1F5D2}\uFE0F \u{1F5C3}\uFE0F \u{1F3F7}\uFE0F \u{1F4CB} \u{1F4C5} \u{1F3E0}"],
  ["\u5DE5\u4F5C\u4E0E\u521B\u4F5C", "Work & creativity", "\u{1F4BC} \u{1F6E0}\uFE0F \u2699\uFE0F \u{1F9EA} \u{1F52C} \u{1F4D0} \u{1F9E9} \u{1F3A8} \u{1F4F7} \u{1F3AC} \u{1F39E}\uFE0F \u{1F3A5} \u{1F3A7} \u{1F3B9} \u{1F3BC} \u{1F3A4} \u{1F9F5} \u{1F310} \u{1F4BB} \u{1F5A5}\uFE0F \u{1F4F1} \u{1F4E1} \u{1F58A}\uFE0F \u{1F4E3} \u{1F517} \u{1F4CA} \u{1F4C8} \u{1F5FA}\uFE0F \u{1F680} \u{1F6F0}\uFE0F \u23F0 \u{1F570}\uFE0F \u{1F3C6} \u{1F4E6} \u{1F5C4}\uFE0F \u{1F5F3}\uFE0F"],
  ["\u751F\u6D3B", "Life", "\u2615\uFE0F \u{1FAD6} \u{1F375} \u{1F34A} \u{1F34E} \u{1F34B} \u{1F353} \u{1F950} \u{1F370} \u{1F951} \u{1F377} \u{1F382} \u26BD\uFE0F \u{1F3BE} \u{1F3C0} \u{1F3AE} \u{1F6B4} \u{1F9D8} \u{1F393} \u{1F9E2} \u{1F576}\uFE0F \u{1F6CB}\uFE0F \u{1F3E1} \u{1F48C} \u{1F408} \u{1F415} \u{1F40B} \u{1F43C} \u{1F425} \u{1F419} \u{1F98A} \u{1F98B} \u{1F41D} \u{1F984} \u{1F43E}"],
  ["\u81EA\u7136", "Nature", "\u{1F31E} \u{1F319} \u{1F30F} \u{1F308} \u{1F324}\uFE0F \u{1F327}\uFE0F \u2744\uFE0F \u26A1\uFE0F \u{1F30A} \u{1F33F} \u{1F340} \u{1F338} \u{1F337} \u{1F33B} \u{1F339} \u{1F335} \u{1F341} \u{1FAB7} \u{1F333} \u{1F334} \u{1F965} \u{1F344} \u26F0\uFE0F \u{1F5FB} \u{1F3D4}\uFE0F \u{1F30B} \u{1F3D6}\uFE0F \u{1F309} \u{1F30C} \u{1FA90} \u{1F4AB} \u2604\uFE0F"],
  ["\u8868\u60C5\u4E0E\u7B26\u53F7", "Smileys & symbols", "\u{1F600} \u{1F602} \u{1F970} \u{1F60E} \u{1F929} \u{1F973} \u{1F9D0} \u{1F914} \u{1F913} \u{1F634} \u{1F979} \u{1F60D} \u{1F44B} \u{1F44D} \u{1F44F} \u{1F64F} \u{1F4AA} \u2764\uFE0F \u{1F9E1} \u{1F49B} \u{1F49A} \u{1F499} \u{1F49C} \u{1F5A4} \u2B55\uFE0F \u2757\uFE0F \u2753 \u{1F6A9} \u{1F7E2} \u{1F7E1} \u{1F535} \u{1F7E3} \u{1F534} \u26AB\uFE0F \u{1F533} 1\uFE0F\u20E3 2\uFE0F\u20E3 3\uFE0F\u20E3"]
];
function emojiPicker(target, apply, removable = false) {
  const custom = input("", L("\u7C98\u8D34\u8868\u60C5\u6216\u8F93\u5165\u6587\u5B57", "Paste emoji or type text"), (v) => {
    const q = v.trim().toLowerCase();
    for (const [i, node] of [...grid.children].entries()) node.hidden = q && !emojiList[i].join(" ").toLowerCase().includes(q);
  }, { maxlength: 12, onkeydown: (e) => {
    if (e.key === "Enter" && custom.value.trim()) {
      stop(e);
      dismiss();
      apply(custom.value.trim());
    }
  } });
  const grid = div("emoji-grid", emojiList.map(([zh, en, s]) => div("", label(L(zh, en)), div("emoji-row", s.split(" ").map((ch) => btn(null, ch, () => {
    dismiss();
    apply(ch);
  }, "emoji-btn"))))));
  pop(
    target,
    [div("row pad", custom, removable ? btn(null, L("\u79FB\u9664", "Remove"), () => {
      dismiss();
      apply("");
    }, "btn subtle") : null), grid],
    { width: 346, focus: custom, arrows: false }
  );
}
function emoji(p, target) {
  if (p.locked) return;
  emojiPicker(target, (value) => change(title(p), () => p.icon = value, true, p), true);
}
const covers = [
  "#34554e",
  "#7b5360",
  "#354560",
  "#b89560",
  "#58545d",
  "#8d5541",
  "linear-gradient(130deg,#f5cf9b,#e58d70 53%,#af4e67)",
  "linear-gradient(150deg,#dce5de,#729b9d 52%,#254252)",
  "linear-gradient(100deg,#6b5a86,#b098aa 50%,#e3cdbf)",
  "linear-gradient(120deg,#203e3f,#3f7069,#a1ae89)",
  "linear-gradient(35deg,#19232a,#3e576d 60%,#b29a8c)",
  "linear-gradient(160deg,#eae3da,#bfb5a9 45%,#75695e)"
];
function coverMenu(p, target) {
  const r = pos(target);
  const save = (v) => {
    dismiss();
    change(title(p), () => {
      p.cover = v;
      p.position = 50;
    }, true, p);
  };
  pop(r, [
    div(
      "row pad",
      btn("upload", L("\u4E0A\u4F20\u56FE\u7247", "Upload image"), () => mediaPicker(r, "image", ([m]) => save(m)), "btn"),
      btn("link", L("\u94FE\u63A5", "Link"), () => mediaPicker(r, "image", ([m]) => save(m), { tab: "url" }), "btn"),
      grow(),
      p.cover ? btn(null, L("\u79FB\u9664", "Remove"), () => save(null), "btn subtle") : null
    ),
    line(),
    label(L("\u989C\u8272", "Color")),
    div("cover-grid", covers.map((bg, i) => h("button", { style: { background: bg }, "aria-label": L("\u5C01\u9762 ", "Cover ") + (i + 1), onclick: () => save({ preset: i }) })))
  ], { width: 378 });
}
function coverView(p, mini = false) {
  if (!p.cover) return null;
  const wrap = div(mini ? "mini-cover" : "cover");
  if (p.cover.preset != null) wrap.style.background = covers[p.cover.preset] || covers[0];
  else {
    const node = previewNode(p.cover, "image", { eager: !mini });
    node.style.objectPosition = "center " + (p.position ?? 50) + "%";
    wrap.append(node);
  }
  if (!mini && !p.locked) {
    const adjust = () => {
      const control = input(p.position ?? 50, "", (v) => {
        const img = $("img", wrap);
        if (img) img.style.objectPosition = "center " + v + "%";
      }, { type: "range", min: 0, max: 100 });
      pop(pos(wrap), [label(L("\u5782\u76F4\u4F4D\u7F6E", "Vertical position")), control, btn(null, L("\u4FDD\u5B58\u4F4D\u7F6E", "Save position"), () => {
        dismiss();
        change(title(p), () => p.position = Number(control.value), true, p);
      }, "btn primary wide-btn")], { align: "center" });
    };
    wrap.append(div("cover-actions", btn(null, L("\u66F4\u6362\u5C01\u9762", "Change cover"), (e, b) => coverMenu(p, b), "btn small"), p.cover.preset == null ? btn(null, L("\u8C03\u6574\u4F4D\u7F6E", "Reposition"), adjust, "btn small") : null));
  }
  return wrap;
}
function backlinks(p) {
  return pages(S.doc).filter((other) => {
    if (other.id === p.id) return false;
    if (other.blocks.some((b) => b.page === p.id || b.html?.includes("#/" + p.id) || b.html?.includes('data-ref="' + p.id + '"'))) return true;
    return S.doc.dbs[other.db]?.columns.some((c) => c.type === "relation" && other.props[c.id]?.includes(p.id));
  });
}
function mobilePageActions(p, r) {
  const back = backlinks(p);
  return [
    back.length ? item("arrowUpRight", back.length + L(" \u4E2A\u53CD\u5411\u94FE\u63A5", " backlinks"), () => pop(r, [
      label(L("\u94FE\u63A5\u5230\u6B64\u9875\u9762", "Links to this page")),
      back.map((dest) => item(pageIcon(dest), title(dest), () => S.navigate(dest)))
    ], { sheet: true })) : null,
    !p.locked && !p.cover ? item("image", L("\u6DFB\u52A0\u5C01\u9762", "Add cover"), () => coverMenu(p, r)) : null,
    item("comment", L("\u6DFB\u52A0\u8BC4\u8BBA", "Add comment"), () => comments(p))
  ];
}
function pageHeader(p, options = {}) {
  const root = div("page-header");
  if (p.icon) root.append(btn(null, p.icon, (e, t) => emoji(p, t), "page-emoji", L("\u66F4\u6362\u56FE\u6807", "Change icon")));
  const back = backlinks(p);
  const buttons = div(
    "doc-options",
    back.length ? btn("arrowUpRight", back.length + L(" \u4E2A\u53CD\u5411\u94FE\u63A5", " backlinks"), (e, b) => pop(b, [label(L("\u94FE\u63A5\u5230\u6B64\u9875\u9762", "Links to this page")), back.map((dest) => item(pageIcon(dest), title(dest), () => S.navigate(dest)))]), "btn small subtle") : null,
    !p.locked && !p.icon ? btn("smile", L("\u6DFB\u52A0\u56FE\u6807", "Add icon"), (e, t) => emoji(p, t), "btn small subtle") : null,
    !p.locked && !p.cover ? btn("image", L("\u6DFB\u52A0\u5C01\u9762", "Add cover"), (e, t) => coverMenu(p, t), "btn small subtle") : null,
    btn("comment", L("\u6DFB\u52A0\u8BC4\u8BBA", "Add comment"), () => comments(p), "btn small subtle")
  );
  const placeholder = p.database ? L("\u65B0\u6570\u636E\u5E93", "New database") : L("\u672A\u547D\u540D", "New page");
  const titleEl = h("h1", {
    class: "page-title",
    role: "textbox",
    "aria-label": L("\u9875\u9762\u6807\u9898", "Page title"),
    dir: "auto",
    contenteditable: p.locked ? "false" : "plaintext-only",
    "data-placeholder": placeholder,
    oninput: () => {
      typing(p, p.id + "-title", () => {
        p.title = titleEl.textContent.replace(/[\r\n]/g, "");
        if (p.database && S.doc.dbs[p.blocks[0]?.db]) S.doc.dbs[p.blocks[0].db].title = p.title;
      });
      $$('[data-page="' + p.id + '"] .page-open>.truncate').forEach((x) => {
        x.textContent = title(p);
        x.parentElement.setAttribute("aria-label", title(p));
      });
      if (p.id === S.pageId) {
        document.title = title(p) + " \xB7 " + workspaceName(S.doc);
        const last = $(".breadcrumb .crumb:last-child .truncate");
        if (last) {
          last.textContent = title(p);
          last.parentElement.setAttribute("aria-label", title(p));
        }
      }
    },
    onblur: () => {
      if (!titleEl.textContent) titleEl.replaceChildren();
    },
    onkeydown: (e) => {
      if (p.locked || e.isComposing || e.keyCode === 229 || !["Enter", "ArrowDown"].includes(e.key)) return;
      stop(e);
      const first = p.blocks[0];
      if (p.database) {
        S.addRow(p, first);
        return;
      }
      if (first && richTypes.includes(first.type)) {
        focusBlock(p, first, 0);
        return;
      }
      addText(p, 0);
    },
    onpaste: (e) => {
      if (p.locked) return;
      stop(e);
      if (e.clipboardData.files.length) {
        insertMedia(p, 0, [...e.clipboardData.files], { before: true });
        return;
      }
      const [first, ...tail] = e.clipboardData.getData("text/plain").split(/\r?\n/);
      document.execCommand("insertText", false, first);
      if (tail.length) {
        const more = parseMarkdown(tail.join("\n"));
        change(title(p), () => p.blocks.unshift(...more), true, p);
        focusBlock(p, more.at(-1));
      }
    }
  }, p.title);
  root.append(buttons, titleEl);
  const db = p.database && S.doc.dbs[p.blocks[0]?.db];
  if (db?.description) {
    root.append(h("div", {
      class: "db-description",
      contenteditable: p.locked || db.locked ? "false" : "plaintext-only",
      oninput: (e) => typing(p, db.id + "-description", () => db.description = e.target.innerText)
    }, db.description));
  }
  const existing = p.comments?.filter((c) => !c.resolved && !c.block);
  if (existing?.length) root.append(btn("comment", existing.length + L(" \u6761\u8BC4\u8BBA", " comments"), () => comments(p), "btn small subtle"));
  return root;
}
function emptyPageOptions(p) {
  const choices = [
    ...S.team?.emptyChoices(p) || [],
    ["table", L("\u6570\u636E\u5E93", "Database"), () => change(title(p), () => {
      p.database = true;
      p.full = true;
      p.blocks = [createDB(S.doc, p, p.title, [col("title", L("\u540D\u79F0", "Name")), col("multi", L("\u6807\u7B7E", "Tags"))], [newView("table", L("\u8868\u683C", "Table"))])];
    }, true, p)],
    ["image", L("\u56FE\u7247", "Image"), () => insertKind(p, p.blocks[0], "image")],
    ["video", L("\u89C6\u9891", "Video"), () => insertKind(p, p.blocks[0], "video")],
    ["upload", L("\u5BFC\u5165", "Import"), () => S.importFiles(p)],
    ["book", L("\u6A21\u677F\u4E2D\u5FC3", "Templates"), () => templateGallery(p)]
  ];
  return div("starter", label(L("\u5F00\u59CB\u4F7F\u7528", "Get started with")), div("cluster", choices.map(([ic, text, fn]) => btn(ic, text, fn, "btn starter-btn"))));
}
function documentView(p, peek = false) {
  const root = h("article", { class: "doc" + (p.columnLayout ? " column-layout" : "") + (p.full || p.database ? " full" : "") + (p.small ? " compact" : "") + (p.icon ? " with-icon" : "") + (p.cover ? " with-cover" : "") + (p.database ? " full-db" : "") + (p.locked ? " locked" : "") + (peek ? " peek-doc" : "") + " font-" + (p.font || "default"), "data-doc": p.id });
  const header = pageHeader(p, { peek });
  if (p.notionLayout) root.classList.add("notion-layout");
  const content = div("page-content", header);
  if (p.template) content.prepend(div("template-banner", icon("page"), L("\u6B63\u5728\u7F16\u8F91\u6570\u636E\u5E93\u6A21\u677F", "Editing a database template")));
  const db = S.doc.dbs[p.db];
  if (db) {
    root.classList.add("record-doc");
    content.append(S.rowProperties(p, db));
    if (p.notionLayout) content.append(div(
      "record-discussion",
      span("", L("\u8BA8\u8BBA", "Discussion")),
      btn("comment", L("\u6DFB\u52A0\u8BC4\u8BBA\u2026", "Add a comment\u2026"), () => comments(p), "btn subtle")
    ));
  }
  const body = renderBlocks(p);
  content.append(body);
  if (!p.db && !p.database && !p.locked && p.blocks.length === 1 && p.blocks[0].type === "text" && !plain(p.blocks[0].html)) {
    const choices = emptyPageOptions(p);
    body.addEventListener("input", () => {
      choices.hidden = !!$(".rich", body)?.textContent;
    });
    content.append(choices);
  }
  const end = h("div", { class: "page-end", onclick: () => {
    if (p.database || p.locked) return;
    const b = p.blocks.at(-1);
    if (b?.type === "text" && !plain(b.html) && !b.columns && element(p, b)) focusBlock(p, b);
    else addText(p, p.blocks.length);
  } });
  append(root, coverView(p), content, end);
  if (!p.locked && !p.database) {
    root.ondragover = (e) => {
      if (e.dataTransfer.types.includes("Files")) {
        stop(e);
        e.dataTransfer.dropEffect = "copy";
      }
    };
    root.ondrop = (e) => {
      if (e.dataTransfer?.files.length) {
        stop(e);
        insertMedia(p, p.blocks.length - 1, [...e.dataTransfer.files]);
      }
    };
  }
  return root;
}
function setupEditor() {
  setupRich();
  setupSelection();
  Object.assign(S, { convert, convertBlocks, turnBlocksType, moveBlocks, blockMenu, insertKind, removeBlock, duplicateBlock, cloneBlocks, emoji, emojiPicker, comments, focusBlock, coverView, jumpTo, configureView, mobilePageActions, templates: templateGallery });
  document.addEventListener("paste", (e) => {
    if (e.defaultPrevented || e.target.closest("input,textarea,[contenteditable],#dialog,#pop,.db-cell") || !e.clipboardData?.files?.length) return;
    const p = editing();
    if (!p || p.database || p.locked || S.cell) return;
    stop(e);
    insertMedia(p, p.blocks.length - 1, [...e.clipboardData.files]);
  });
}
export {chartTypeForQuery, configureView, coverView, documentView, focusBlock, jumpTo, pageHeader, renderBlocks, setupEditor}
