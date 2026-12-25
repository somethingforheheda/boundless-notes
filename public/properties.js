// Auto-generated from web/properties.ts by ops/web-build.ts. Do not edit directly.
import {S, change, title} from './state.js'
import {cell, value, display, col, column, readOnly, tagTypes, colors, empty, uid, stringify, types, parseCell, setCell, renameOption, removeColumn, allViews, dayRange, dayKey, plusDays, safeURL, clone, clamp, trashed, sourceBlock, row, pruneFilters, insertColumn, invalidateDB, same, applyMultiDelta, reorderList} from './model.js'
import {filteredView} from './view-filters.js'
import {compileFormula, analyzeFormula, tokenizeFormula, functionCatalog, inspectFormulaCaret} from './formula.js'
import {$, h, div, span, btn, ib, grow, icon, input, field, select, checkbox, pageIcon, tag, item, label, line, note, toggle, modal, modalHead, closeModal, pop, dismiss, pos, confirmAction, toast, copyText, L, pref, stop, submenu} from './ui.js'
import {mediaPicker, mediaKind, previewNode, fileList, lightbox, sendFiles} from './media.js'
const typeName = (type) => L(...types[type]);
const glyphs = ["page", "text", "star", "pin", "calendar", "clock", "status", "checkSquare", "person", "mail", "link", "clip", "hash", "table", "folder", "flag", "bulb", "sparkles"];
const typeIcon = (c, size = 16) => icon(glyphs.includes(c?.glyph) ? c.glyph : types[typeof c === "string" ? c : c.type]?.[2] || "text", size);
const labelFor = (c, name) => tag(name, c?.options?.find((x) => x.name === name)?.color || "gray", c?.type === "status");
const viewChange = (ctx, fn, why) => change(why || ctx.db.title || title(ctx.p), () => {
  const schema = JSON.stringify(ctx.db.columns);
  fn();
  if (schema !== JSON.stringify(ctx.db.columns)) invalidateDB(ctx.db, S.doc);
}, "db:" + ctx.db.id, ctx.p);
function uniqueName(db, desired, ignore) {
  let s = desired, n = 2;
  while (db.columns.some((c) => c !== ignore && c.name === s)) s = desired + " " + n++;
  return s;
}
function dateLabel(raw, c) {
  if (!raw) return "";
  return dayRange(raw).filter(Boolean).map((part) => {
    const str = String(part);
    const moment = new Date(str.length === 10 ? str + "T00:00:00" : str);
    if (isNaN(+moment)) return str;
    const timed = str.includes("T");
    const lang = L("zh-CN", "en-US");
    const fmt = c?.dateFormat || "long";
    const key = dayKey(moment);
    let text = fmt === "short" ? key : moment.toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" });
    if (fmt === "relative") text = key === dayKey() ? L("\u4ECA\u5929", "Today") : key === plusDays(1) ? L("\u660E\u5929", "Tomorrow") : key === plusDays(-1) ? L("\u6628\u5929", "Yesterday") : text;
    if (timed) text += " " + moment.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", hour12: false });
    return text;
  }).join(" \u2192 ");
}
function linkNode(v, type) {
  const url = type === "url" ? safeURL(v) : type === "email" ? "mailto:" + encodeURIComponent(v) : "tel:" + v.replace(/[^\d+]/g, "");
  if (!url) return span("cell-text", v);
  let content = v;
  if (type === "url") {
    const u = new URL(url);
    const path = (u.pathname === "/" && !u.search ? "" : u.pathname) + u.search + u.hash;
    const short = path.length > 17 ? path.slice(0, 4) + "\u2026" + path.slice(-6) : path;
    content = [span("url-domain", u.hostname.replace(/^www\./, "")), span("url-path", short)];
  }
  return h("a", { class: "data-url truncate", href: url, target: "_blank", rel: "noopener noreferrer", "data-tip": v, onclick: (e) => e.stopPropagation() }, content);
}
function formatNumber(v, c) {
  if (typeof v !== "number") return stringify(v);
  const fmt = c?.format || "plain";
  if (fmt === "plain") return String(v);
  const opts = { maximumFractionDigits: 4 };
  if (fmt === "percent") opts.style = "percent";
  if (["CNY", "USD", "EUR", "JPY", "GBP"].includes(fmt)) {
    opts.style = "currency";
    opts.currency = fmt;
  }
  return new Intl.NumberFormat(L("zh-CN", "en-US"), opts).format(v);
}
function cellContent(ctx, p, c, options = {}) {
  const v = options.hasVal ? options.val : cell(S.doc, p, c);
  if (c.type === "title") {
    const open = () => ctx.root?.classList.contains("selecting-rows") && matchMedia("(max-width:680px), (pointer:coarse)").matches ? ctx.select(p) : ctx.open(p);
    return [
      ctx.v?.showPageIcon === false ? null : btn(pageIcon(p, 18), null, open, "row-icon", L("\u6253\u5F00\u9875\u9762", "Open page")),
      span("row-name cell-text" + (p.title ? "" : " dim-text"), title(p)),
      !options.plain ? btn("panelRight", L("\u6253\u5F00", "OPEN"), open, "open-row", L("\u5728\u9875\u9762\u4E2D\u6253\u5F00", "Open as page"), 13) : null
    ];
  }
  if (c.type === "check") {
    const tick = checkbox(v, (next) => {
      if (!ctx.locked && !p.locked && !S.team?.columnLocked(ctx, c)) commit(ctx, [p], c, next);
    }, c.name);
    tick.disabled = !!(p.locked || ctx.locked || S.team?.columnLocked(ctx, c));
    return tick;
  }
  if (empty(v)) return options.placeholder ? span("empty-value", L("\u7A7A", "Empty")) : null;
  if (c.type === "person") return v.map((id) => tag(globalThis.boundlessName?.(id) || "\u6210\u5458", "blue"));
  if (tagTypes.includes(c.type)) return (Array.isArray(v) ? v : [v]).map((x) => labelFor(c, x));
  if (c.type === "file") {
    return v.map((m, i) => {
      const kind = mediaKind(m);
      const content = kind === "image" ? previewNode(m, "image", { thumb: true }) : [icon(kind === "file" ? "clip" : kind, 15), span("truncate", m.name)];
      return btn(null, content, (e, t) => lightbox(v, i, kind, $("img", t)), "file-chip", m.name);
    });
  }
  if (c.type === "relation") {
    return v.map((id) => S.doc.pages[id]).filter((x) => !trashed(S.doc, x)).map((x) => btn(pageIcon(x, 16), title(x), () => S.openRow(x), "rel-chip"));
  }
  if (["url", "email", "phone"].includes(c.type)) return linkNode(stringify(v), c.type);
  if (["date", "created", "updated"].includes(c.type)) return span("cell-text", dateLabel(v, c));
  if (typeof v === "number") {
    const num = span("number-value", formatNumber(v, c));
    if (c.style === "bar" || c.style === "ring") {
      const pct = clamp(v / Number(c.max || 100) * 100, 0, 100);
      return [num, h("span", { class: "value-" + c.style + " color-" + (c.color || "green"), style: { background: c.style === "ring" ? "conic-gradient(var(--ink) " + pct + "%, var(--active) 0)" : "linear-gradient(to right,var(--ink) " + pct + "%, var(--active) 0)" } })];
    }
    return num;
  }
  if (typeof v === "boolean") return icon(v ? "checkSquare" : "square", 16);
  const text = stringify(v);
  if (["formula", "rollup"].includes(c.type) && text.startsWith("\u26A0 ")) return span("cell-text danger", icon("alert", 15), " ", text.slice(2));
  return span("cell-text", text);
}
function commit(ctx, rows, c, v, after) {
  if (ctx.locked || readOnly.includes(c.type) || S.team?.columnLocked(ctx, c)) return;
  const db = S.doc.dbs[ctx.db.id];
  if (!db || db.trash || column(db, c.id)?.type !== c.type) return;
  rows = rows.map((r) => S.doc.pages[r.id]);
  if (rows.some((r) => !r || r.db !== db.id || trashed(S.doc, r))) return;
  c = column(db, c.id);
  const hint = { type: "db", db: ctx.db.id, kind: "cell", rows, colId: c.id, delta: !after && rows.length === 1 && c.type !== "relation", multiDelta: !after && rows.length <= 200 && c.type !== "relation" };
  change(c.name, () => {
    for (const p of rows) if (!p.locked) setCell(S.doc, p, c, clone(v));
    after?.();
  }, hint, rows[0]);
}
function commitMulti(ctx, rows, c, added = [], removed = [], before) {
  viewChange(ctx, () => {
    before?.();
    for (const rec of rows) {
      if (rec.locked) continue;
      setCell(S.doc, rec, c, applyMultiDelta(cell(S.doc, rec, c) || [], added, removed));
    }
  });
}
function optionEdit(ctx, c, option, target, back) {
  const r = pos(target);
  const name = input(option.name, L("\u9009\u9879\u540D\u79F0", "Option name"), null, { onkeydown: (e) => {
    if (e.key === "Enter") {
      stop(e);
      save();
    }
  } });
  const save = () => {
    const next = name.value.trim();
    if (!next) return;
    if (c.options.some((o) => o !== option && o.name === next)) return toast(L("\u5DF2\u6709\u76F8\u540C\u540D\u79F0", "Name already exists"));
    dismiss();
    viewChange(ctx, () => renameOption(S.doc, ctx.db, c, option.name, next));
    back?.();
  };
  pop(r, [
    div("pad row", name, ib("check", L("\u4FDD\u5B58", "Save"), save)),
    line(),
    label(L("\u989C\u8272", "Color")),
    colors.map((color, i) => item(span("swatch color-" + color), L(["\u7070\u8272", "\u68D5\u8272", "\u6A59\u8272", "\u9EC4\u8272", "\u7EFF\u8272", "\u84DD\u8272", "\u7D2B\u8272", "\u7C89\u8272", "\u7EA2\u8272"][i], color[0].toUpperCase() + color.slice(1)), () => {
      viewChange(ctx, () => {
        option.color = color;
        if (name.value.trim()) renameOption(S.doc, ctx.db, c, option.name, name.value.trim());
      });
      back?.();
    }, option.color === color ? icon("check", 15) : null)),
    line(),
    item("trash", L("\u5220\u9664\u9009\u9879", "Delete option"), () => confirmAction(L("\u5220\u9664\u9009\u9879\uFF1F", "Delete option?"), L("\u6240\u6709\u4F7F\u7528\u6B64\u9009\u9879\u7684\u8BB0\u5F55\u90FD\u4F1A\u66F4\u65B0\u3002", "This will update every page using this option."), () => {
      viewChange(ctx, () => renameOption(S.doc, ctx.db, c, option.name, ""));
      back?.();
    }, L("\u5220\u9664", "Delete"), true), null, "danger")
  ], { width: 214, focus: name, select: true });
}
function tagsPicker(ctx, rows, c, target, initial = "") {
  const r = pos(target), multi = c.type === "multi";
  const get = () => cell(S.doc, rows[0], c);
  const selected = () => multi ? [...get()] : get() ? [get()] : [];
  const chips = div("chosen-tags");
  const results = div("menu-scroll");
  const text = input(initial, L("\u641C\u7D22\u6216\u521B\u5EFA\u2026", "Search or create\u2026"), draw, { class: "tag-input", onkeydown: (e) => {
    if (e.key === "Backspace" && !text.value && selected().length) {
      stop(e);
      choose(selected().at(-1), true);
    }
    if (e.key === "Enter" && !e.isComposing) {
      stop(e);
      ($(".current", results) || $(".tag-option", results))?.click();
    }
  } });
  const reopen = () => tagsPicker(ctx, rows, c, r);
  function choose(name, remove = false, newName = false) {
    const prev = selected();
    const addOption2 = newName ? () => c.options.push({ name, color: colors[(c.options.length + 4) % colors.length] }) : null;
    if (!multi) {
      dismiss();
      commit(ctx, rows, c, remove ? "" : name, addOption2);
      return;
    }
    const removing = remove || prev.includes(name);
    commitMulti(ctx, rows, c, removing ? [] : [name], removing ? [name] : [], addOption2);
    text.value = "";
    draw();
    text.focus();
  }
  function draw() {
    const q = text.value.trim().toLowerCase(), items = selected();
    chips.replaceChildren(...items.map((name) => {
      const chip = labelFor(c, name);
      chip.append(ib("x", L("\u79FB\u9664", "Remove"), () => choose(name, true), "tiny", 12));
      return chip;
    }));
    results.replaceChildren(label(L("\u9009\u62E9\u9009\u9879\u6216\u521B\u5EFA\u4E00\u4E2A", "Select an option or create one")));
    for (const o of c.options.filter((o2) => o2.name.toLowerCase().includes(q))) {
      const option = item(null, labelFor(c, o.name), () => choose(o.name), items.includes(o.name) ? icon("check", 15) : null, "tag-option keep");
      const handle = ib("more", L("\u7F16\u8F91\u9009\u9879", "Edit option"), (e, t) => optionEdit(ctx, c, o, t, reopen), "tiny", 16);
      results.append(div("option-line", option, !ctx.configLocked ? handle : null));
    }
    if (q && !c.options.some((o) => o.name.toLowerCase() === q) && !ctx.configLocked) {
      results.append(item("plus", [span("", L("\u65B0\u5EFA", "Create")), tag(text.value.trim(), colors[(c.options.length + 4) % colors.length])], () => choose(text.value.trim(), false, true), null, "tag-option keep"));
    }
    if (!multi && items.length) results.append(item("x", L("\u6E05\u7A7A", "Clear"), () => choose("", true), null, "keep"));
    $(".tag-option", results)?.classList.add("current");
  }
  draw();
  pop(r, [div("tag-top", chips, text), results], { over: true, width: Math.max(260, Math.min(450, r.width + 25)), focus: text, cls: "tag-menu", sheet: true });
}
function relationPicker(ctx, rows, c, target) {
  const r = pos(target), dest = S.doc.dbs[c.target];
  if (!dest) return toast(L("\u8BF7\u5728\u5C5E\u6027\u8BBE\u7F6E\u4E2D\u9009\u62E9\u76EE\u6807\u6570\u636E\u5E93\u3002", "Choose a database in property settings."));
  const canCreateInDest = !dest.locked && !S.doc.pages[dest.page]?.locked && (!S.team || (S.team.info?.dbRoles?.[dest.id] ?? 5) >= 3);
  const list = div("menu-scroll"), query = input("", L("\u641C\u7D22\u6216\u65B0\u5EFA\u9875\u9762\u2026", "Search or create page\u2026"), draw, { onkeydown: (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      stop(e);
      ($(".current", list) || $(".item", list))?.click();
    }
  } });
  function draw() {
    const selected = cell(S.doc, rows[0], c);
    const selectedSet = new Set(selected);
    const term = query.value.trim(), lower = term.toLowerCase();
    list.replaceChildren(label(dest.title || title(S.doc.pages[dest.page])));
    const MAX_SHOWN = 80;
    let shown = 0, totalMatches = 0;
    const appendCandidate = (id) => {
      const p = S.doc.pages[id];
      if (trashed(S.doc, p)) return;
      if (lower && !title(p).toLowerCase().includes(lower)) return;
      totalMatches++;
      if (shown >= MAX_SHOWN) return;
      shown++;
      list.append(item(pageIcon(p), title(p), () => {
        const removing = selected.includes(id);
        if (c.single) commit(ctx, rows, c, removing ? [] : [id]);
        else commitMulti(ctx, rows, c, removing ? [] : [id], removing ? [id] : []);
        if (c.single) dismiss();
        else {
          query.value = "";
          draw();
          query.focus();
        }
      }, selectedSet.has(id) ? icon("check", 15) : null, "keep"));
    };
    for (const id of selected) appendCandidate(id);
    for (let i = 0; i < dest.order.length; i++) {
      const id = dest.order[i];
      if (selectedSet.has(id)) continue;
      appendCandidate(id);
      if (!lower && shown >= MAX_SHOWN) {
        totalMatches = dest.order.length;
        break;
      }
    }
    if (totalMatches > shown) {
      list.append(note(L("\u5DF2\u663E\u793A\u524D " + shown + " \u6761\uFF0C\u5171 " + totalMatches + " \u6761\uFF1B\u8F93\u5165\u5173\u952E\u8BCD\u7CBE\u786E\u5B9A\u4F4D", "Showing first " + shown + " of " + totalMatches + "; type to filter")));
    }
    if (term && canCreateInDest) list.append(item("plus", L("\u65B0\u5EFA ", "Create ") + term, () => {
      viewChange(ctx, () => {
        const p = row(S.doc, dest, term);
        for (const rec of rows) {
          if (rec.locked) continue;
          const existing = cell(S.doc, rec, c) || [];
          setCell(S.doc, rec, c, c.single ? [p.id] : [.../* @__PURE__ */ new Set([...existing, p.id])]);
        }
      });
      if (c.single) dismiss();
      else {
        query.value = "";
        draw();
        query.focus();
      }
    }, null, "keep"));
    if (selected.length) list.append(item("x", L("\u6E05\u9664\u5173\u8054", "Clear relations"), () => commit(ctx, rows, c, [])));
    $(".item", list)?.classList.add("current");
  }
  draw();
  pop(r, [div("pad", query), list], { over: true, width: 310, focus: query, active: true, sheet: true });
}
function calendarGrid(date, render, weekStart = 1) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const total = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const n = Math.ceil((offset + total) / 7) * 7;
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(first);
    d.setDate(i - offset + 1);
    return render(d, dayKey(d), d.getMonth() !== date.getMonth());
  });
}
const weekLabels = (start = 1) => Array.from({ length: 7 }, (_, i) => L("\u65E5\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D"[(i + start) % 7], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][(i + start) % 7]));
const monthText = (date) => date.toLocaleDateString(L("zh-CN", "en-US"), { year: "numeric", month: "long" });
function datePicker(ctx, rows, c, target) {
  const initial = cell(S.doc, rows[0], c);
  let [start, end] = dayRange(initial);
  let timed = start.includes("T"), range = !!end, endpoint = 0;
  let month = /* @__PURE__ */ new Date((start || dayKey()).slice(0, 10) + "T12:00");
  if (!Number.isFinite(+month)) month = /* @__PURE__ */ new Date();
  let modified = false;
  const dates = div("date-inputs"), cal = div("date-grid"), header = div("date-head");
  function update() {
    dates.replaceChildren();
    const props = { type: timed ? "datetime-local" : "date", onkeydown: (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        stop(e);
        dismiss();
      }
    } };
    const a = input(start, "", (v) => {
      start = v;
      modified = true;
      draw();
    }, props);
    a.onfocus = () => endpoint = 0;
    dates.append(a);
    if (range) {
      const b = input(end, "", (v) => {
        end = v;
        modified = true;
        draw();
      }, props);
      b.onfocus = () => endpoint = 1;
      dates.append(b);
    }
    draw();
  }
  function turn(n) {
    month = new Date(month.getFullYear(), month.getMonth() + n, 1);
    draw();
  }
  function pick(key) {
    modified = true;
    const fmt = (old) => key + (timed ? "T" + (old.slice(11, 16) || "09:00") : "");
    if (range && endpoint === 1) {
      end = fmt(end);
      if (start && end < start) [start, end] = [end, start];
      endpoint = 0;
    } else {
      start = fmt(start);
      if (range && (!end || end < start)) end = start;
      endpoint = 1;
    }
    if (!range && !timed) {
      dismiss("escape");
      commit(ctx, rows, c, start);
    } else update();
  }
  function draw() {
    header.replaceChildren(
      span("grow", monthText(month)),
      ib("left", L("\u4E0A\u4E2A\u6708", "Previous month"), () => turn(-1), "tiny", 15),
      ib("bullet", L("\u672C\u6708", "This month"), () => {
        month = /* @__PURE__ */ new Date();
        draw();
      }, "tiny", 14),
      ib("right", L("\u4E0B\u4E2A\u6708", "Next month"), () => turn(1), "tiny", 15)
    );
    const ws = pref.weekStart === 0 ? 0 : 1;
    cal.replaceChildren(...weekLabels(ws).map((x) => span("weekday", x)), ...calendarGrid(month, (d, k, other) => {
      let cls = "day" + (other ? " muted-day" : "") + (k === dayKey() ? " today" : "");
      if (k === start.slice(0, 10) || range && k === end.slice(0, 10)) cls += " selected";
      else if (range && k > start.slice(0, 10) && k < end.slice(0, 10)) cls += " between";
      return btn(null, String(d.getDate()), () => pick(k), cls, k);
    }, ws));
  }
  const save = (reason) => {
    if (reason === "escape" || !modified) return;
    if (range && end && end < start) [start, end] = [end, start];
    commit(ctx, rows, c, range && end && start ? { start, end } : start);
  };
  update();
  pop(
    target,
    [
      dates,
      header,
      cal,
      line(),
      toggle(L("\u7ED3\u675F\u65E5\u671F", "End date"), range, (v) => {
        range = v;
        if (range) {
          start = start || dayKey() + (timed ? "T09:00" : "");
          end = end || start;
          endpoint = 1;
        }
        modified = true;
        update();
      }, "calendar"),
      toggle(L("\u5305\u542B\u65F6\u95F4", "Include time"), timed, (v) => {
        timed = v;
        const fmt = (x) => v ? x.includes("T") ? x.slice(0, 16) : x.slice(0, 10) + "T09:00" : x.slice(0, 10);
        start = fmt(start || dayKey());
        end = end ? fmt(end) : "";
        modified = true;
        update();
      }, "clock"),
      line(),
      div(
        "row",
        btn(null, L("\u6E05\u9664", "Clear"), () => {
          dismiss("escape");
          commit(ctx, rows, c, "");
        }, "btn subtle"),
        btn(null, L("\u4ECA\u5929", "Today"), () => pick(dayKey()), "btn subtle"),
        grow(),
        btn(null, L("\u5B8C\u6210", "Done"), () => dismiss(), "btn primary")
      )
    ],
    { width: 285, cls: "date-pop", arrows: false, close: save, sheet: true }
  );
}
function filesPicker(ctx, rows, c, target) {
  const r = pos(target);
  const files = cell(S.doc, rows[0], c);
  const add = (added) => rows.length > 1 ? commitMulti(ctx, rows, c, added, []) : commit(ctx, rows, c, [...files, ...added]);
  const actions = div(
    "row",
    btn("upload", L("\u6DFB\u52A0\u6587\u4EF6", "Add files"), () => mediaPicker(r, "file", add, { multiple: true }), "btn block-btn"),
    btn("link", L("\u94FE\u63A5", "Link"), () => mediaPicker(r, "file", add, { multiple: true, tab: "url" }), "btn")
  );
  const drop = h(
    "div",
    {
      class: "file-drop",
      ondragover: (e) => {
        stop(e);
        drop.classList.add("drop-over");
      },
      ondragleave: () => drop.classList.remove("drop-over"),
      ondrop: (e) => {
        stop(e);
        dismiss();
        sendFiles([...e.dataTransfer.files], add);
      }
    },
    files.length ? fileList(files, (next) => {
      commit(ctx, rows, c, next);
      filesPicker(ctx, rows, c, r);
    }) : note(L("\u62D6\u653E\u6587\u4EF6\uFF0C\u6216\u70B9\u51FB\u4E0B\u65B9\u6309\u94AE\u4E0A\u4F20\u3002", "Drop files here or upload below.")),
    line(),
    actions
  );
  pop(r, [drop], { width: 352, over: true, sheet: true });
}
function fileDrop(el, ctx, p, c) {
  if (!c || p.locked || ctx.locked || S.team?.columnLocked(ctx, c)) return;
  el.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    stop(e);
    el.classList.add("drop-over");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drop-over"));
  el.addEventListener("drop", (e) => {
    if (!e.dataTransfer?.files.length) return;
    stop(e);
    el.classList.remove("drop-over");
    sendFiles([...e.dataTransfer.files], (files) => commit(ctx, [p], c, [...cell(S.doc, p, c), ...files]));
  });
}
function editCell(ctx, p, c, target, options = {}) {
  const rows = Array.isArray(p) ? p : [p];
  p = rows[0];
  if (!p || !c || ctx.locked || p.locked || S.team?.columnLocked(ctx, c)) return;
  if (readOnly.includes(c.type)) {
    if (!ctx.configLocked && ["formula", "rollup"].includes(c.type)) propertySettings(ctx, c, target);
    return;
  }
  const v = cell(S.doc, p, c);
  const r = pos(target);
  if (c.type === "person" && S.team) return S.team.personPicker(rows, c, r, (next) => {
    if (next && !Array.isArray(next) && (next.add || next.remove)) commitMulti(ctx, rows, c, next.add || [], next.remove || []);
    else commit(ctx, rows, c, next);
  });
  if (tagTypes.includes(c.type)) return tagsPicker(ctx, rows, c, r, options.initial);
  if (c.type === "date") return datePicker(ctx, rows, c, r);
  if (c.type === "check") return commit(ctx, rows, c, !v);
  if (c.type === "relation") return relationPicker(ctx, rows, c, r);
  if (c.type === "file") return filesPicker(ctx, rows, c, r);
  const current = options.initial ?? stringify(v);
  const control = h("textarea", { class: "cell-input", rows: 1, placeholder: c.name, "aria-label": c.name, value: current, spellcheck: c.type === "text" });
  control.inputMode = c.type === "number" ? "decimal" : c.type === "url" ? "url" : "text";
  const resize = () => {
    control.style.height = "auto";
    control.style.height = clamp(control.scrollHeight, 36, 300) + "px";
    control.closest(".popover")?.reposition?.();
  };
  control.oninput = resize;
  let composing = false;
  control.addEventListener("compositionstart", () => {
    composing = true;
  });
  control.addEventListener("compositionend", () => {
    composing = false;
  });
  control.onkeydown = (e) => {
    if (e.isComposing || composing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey || e.key === "Tab") {
      stop(e);
      const tab = e.key === "Tab";
      dismiss();
      if (!ctx.detail) S.stepCell?.(ctx, p, c, tab ? 0 : 1, tab ? e.shiftKey ? -1 : 1 : 0);
    }
  };
  control.onpaste = (e) => {
    const text = e.clipboardData.getData("text/plain");
    if (!ctx.detail && text.includes("	") && S.pasteGrid) {
      stop(e);
      dismiss("escape");
      S.pasteGrid(ctx, p, c, text);
    }
  };
  function save(reason) {
    S.setEditingCell?.(null);
    if (reason === "escape" || control.value === stringify(v)) return;
    const raw = control.value;
    const next = parseCell(S.doc, c, raw);
    if (c.type === "number" && raw.trim() && next === "") {
      toast(L("\u6570\u5B57\u683C\u5F0F\u65E0\u6548\uFF0C\u5DF2\u4FDD\u7559\u539F\u503C", "Invalid number. Original value kept."));
      return;
    }
    function submit(expected) {
      const live = S.doc.pages[p.id], db = S.doc.dbs[ctx.db.id];
      if (!live || live.locked || trashed(S.doc, live) || !db || db.trash || column(db, c.id)?.type !== c.type) {
        toast(L("\u8BB0\u5F55\u6216\u5C5E\u6027\u5DF2\u53D8\u66F4\uFF0C\u65E0\u6CD5\u4FDD\u5B58\u3002", "The record or property has changed."));
        return;
      }
      const latest = cell(S.doc, live, c);
      if (rows.length === 1 && !same(latest, expected)) {
        if (same(latest, next)) return;
        return confirmAction(
          L("\u6B64\u5355\u5143\u683C\u5DF2\u88AB\u5176\u4ED6\u4EBA\u4FEE\u6539", "This cell has changed"),
          div(
            "stack",
            note(L("\u5F53\u524D\u5185\u5BB9", "Current value")),
            div("", stringify(latest)),
            note(L("\u6211\u7684\u8F93\u5165", "My draft")),
            div("", raw)
          ),
          () => submit(latest),
          L("\u4F7F\u7528\u6211\u7684\u8F93\u5165", "Use my draft")
        );
      }
      commit(ctx, rows, c, next);
    }
    submit(v);
  }
  const body = [control];
  if (["url", "email", "phone"].includes(c.type) && v) body.push(line(), div("row pad", linkNode(v, c.type), grow(), ib("duplicate", L("\u590D\u5236", "Copy"), () => copyText(v), "tiny", 16)));
  if (ctx.b?.id) S.setEditingCell?.({ block: ctx.b.id, rowId: p.id, colId: c.id });
  pop(r, body, { over: true, width: clamp(Math.ceil(r.width) + 2, 200, 620), x: -1, y: -1, gap: 0, focus: control, select: !!options.select, cls: "text-cell-pop", arrows: false, close: save });
  resize();
  if (!options.select) queueMicrotask(() => control.setSelectionRange(control.value.length, control.value.length));
}
const aggregations = { all: ["\u663E\u793A\u539F\u59CB\u503C", "Show original"], uniqueValues: ["\u663E\u793A\u552F\u4E00\u503C", "Show unique values"], count: ["\u5168\u90E8\u8BA1\u6570", "Count all"], filled: ["\u975E\u7A7A\u8BA1\u6570", "Count not empty"], empty: ["\u7A7A\u503C\u8BA1\u6570", "Count empty"], unique: ["\u552F\u4E00\u503C\u8BA1\u6570", "Count unique"], percent: ["\u975E\u7A7A\u767E\u5206\u6BD4", "Percent not empty"], percentEmpty: ["\u7A7A\u503C\u767E\u5206\u6BD4", "Percent empty"], sum: ["\u6C42\u548C", "Sum"], avg: ["\u5E73\u5747\u503C", "Average"], median: ["\u4E2D\u4F4D\u6570", "Median"], min: ["\u6700\u5C0F\u503C", "Min"], max: ["\u6700\u5927\u503C", "Max"], range: ["\u8303\u56F4", "Range"], checked: ["\u5DF2\u52FE\u9009", "Checked"], unchecked: ["\u672A\u52FE\u9009", "Unchecked"], percentChecked: ["\u52FE\u9009\u767E\u5206\u6BD4", "Percent checked"], earliest: ["\u6700\u65E9\u65E5\u671F", "Earliest date"], latest: ["\u6700\u665A\u65E5\u671F", "Latest date"] };
function aggOptions(c, rollup = false) {
  let modes = rollup ? ["all", "uniqueValues"] : [];
  modes.push("count", "filled", "empty", "unique", "percent", "percentEmpty");
  if (["number", "formula", "rollup"].includes(c?.type)) modes.push("sum", "avg", "median", "min", "max", "range");
  if (["date", "created", "updated"].includes(c?.type)) modes.push("earliest", "latest");
  if (c?.type === "check") modes.push("checked", "unchecked", "percentChecked");
  return modes.map((id) => [id, L(...aggregations[id])]);
}
const aggLabel = (id) => aggregations[id] ? L(...aggregations[id]) : "";
function calcOptions(ctx, c) {
  const v = ctx.v;
  return [
    item("x", L("\u65E0", "None"), () => viewChange(ctx, () => delete v.calc[c.id]), !v.calc[c.id] ? icon("check", 15) : null),
    ...aggOptions(c).map(([id, text]) => item("sigma", text, () => viewChange(ctx, () => v.calc[c.id] = id), v.calc[c.id] === id ? icon("check", 15) : null))
  ];
}
function calcMenu(ctx, c, r) {
  pop(r, [label(c.name), calcOptions(ctx, c)], { width: 204, above: true });
}
function changeType(ctx, c, type, target) {
  if (type === c.type || c.type === "title") return;
  const run = () => {
    viewChange(ctx, () => {
      const copy = col(type, c.name, c.width, { id: c.id });
      const entries = Object.values(S.doc.pages).filter((p) => p.db === ctx.db.id).map((p) => [p, display(S.doc, p, c)]);
      const orig = c.type;
      if (tagTypes.includes(orig) && tagTypes.includes(type)) copy.options = clone(c.options);
      if (c.mirror && column(S.doc.dbs[c.target], c.mirror)) delete column(S.doc.dbs[c.target], c.mirror).mirror;
      for (const key in c) delete c[key];
      Object.assign(c, copy);
      for (const [p, raw] of entries) {
        delete p.props[c.id];
        if (!readOnly.includes(type)) setCell(S.doc, p, c, parseCell(S.doc, c, raw));
      }
      for (const v of allViews(S.doc, ctx.db)) {
        delete v.calc[c.id];
        v.filters = pruneFilters(v.filters, c.id);
        if (v.colors) v.colors = v.colors.filter((f) => f.col !== c.id);
      }
    });
    propertySettings(ctx, c, target);
  };
  if (ctx.db.order.some((id) => !empty(cell(S.doc, S.doc.pages[id], c)))) confirmAction(
    L("\u66F4\u6539\u5C5E\u6027\u7C7B\u578B\uFF1F", "Change property type?"),
    L("\u65E0\u6CD5\u8F6C\u6362\u7684\u503C\u5C06\u88AB\u6E05\u7A7A\u3002\u53EF\u7528\u64A4\u9500\u6062\u590D\u3002", "Incompatible values will be cleared. You can undo this."),
    run,
    L("\u66F4\u6539", "Change")
  );
  else run();
}
function chooseColumnType(ctx, target, c, near, after = true) {
  const r = pos(target);
  const list = div("menu-scroll");
  const q = input("", L("\u641C\u7D22\u5C5E\u6027\u7C7B\u578B\u2026", "Find a type\u2026"), draw);
  function draw() {
    list.replaceChildren();
    for (const [type, info] of Object.entries(types)) {
      if (type === "title" || !info.join(" ").toLowerCase().includes(q.value.trim().toLowerCase())) continue;
      list.append(item(typeIcon(type), typeName(type), () => {
        if (c) return changeType(ctx, c, type, r);
        const next = col(type, uniqueName(ctx.db, typeName(type)));
        viewChange(ctx, () => {
          insertColumn(S.doc, ctx.db, next, near, after);
          if (type === "status") {
            for (const id of ctx.db.order) if (S.doc.pages[id]) S.doc.pages[id].props[next.id] = next.options[0]?.name;
          }
        });
        propertySettings(ctx, next, r, true);
      }, c?.type === type ? icon("check", 16) : null));
    }
    $(".item", list)?.classList.add("current");
  }
  draw();
  pop(r, [div("pad", q), label(c ? L("\u66F4\u6539\u7C7B\u578B", "Change type") : L("\u65B0\u5EFA\u5C5E\u6027", "New property")), list], { width: 254, focus: q });
}
function addOption(ctx, c, target, back) {
  const name = input("", L("\u65B0\u9009\u9879", "New option"), null, { onkeydown: (e) => {
    if (e.key === "Enter") {
      stop(e);
      save();
    }
  } });
  function save() {
    const s = name.value.trim();
    if (!s || c.options.some((o) => o.name === s)) return;
    dismiss();
    viewChange(ctx, () => c.options.push({ name: s, color: colors[(c.options.length + 4) % colors.length] }));
    back();
  }
  pop(target, div("row pad", name, ib("plus", L("\u6DFB\u52A0", "Add"), save)), { focus: name, width: 255 });
}
function updateName(ctx, c, desired, metadata) {
  const s = desired.trim() || c.name;
  if (c.name === s && (!metadata || Object.keys(metadata).every((k) => metadata[k] === (c[k] || "")))) return;
  const next = uniqueName(ctx.db, s, c);
  viewChange(ctx, () => {
    if (metadata) for (const [k, v] of Object.entries(metadata)) {
      if (v) c[k] = v;
      else delete c[k];
    }
    if (c.name === next) return;
    for (const f of ctx.db.columns.filter((o) => o.type === "formula" && o.formula)) {
      try {
        const toks = tokenizeFormula(f.formula);
        const edits = [];
        for (let i = 0; i < toks.length; i++) {
          if (toks[i].raw === "prop" && toks[i + 1]?.raw === "(" && toks[i + 2]?.kind === "string" && toks[i + 2].value === c.name && toks[i + 3]?.raw === ")") {
            edits.push({ start: toks[i + 2].start, end: toks[i + 2].end, text: JSON.stringify(next) });
          }
        }
        if (edits.length) {
          let updated = f.formula;
          for (let k = edits.length - 1; k >= 0; k--) {
            updated = updated.slice(0, edits[k].start) + edits[k].text + updated.slice(edits[k].end);
          }
          f.formula = updated;
        }
      } catch {
        for (const quoted of [JSON.stringify(c.name), "'" + c.name.replaceAll("\\", "\\\\").replaceAll("'", "\\'") + "'"]) {
          f.formula = f.formula.replaceAll("prop(" + quoted + ")", () => "prop(" + JSON.stringify(next) + ")");
        }
      }
    }
    c.name = next;
  });
}
function formulaDialog(ctx, c) {
  const colTypes = Object.fromEntries(ctx.db.columns.map((o) => [o.name, o.type]));
  const text = h("textarea", { class: "input formula-input formula-textarea", spellcheck: false, rows: 5, placeholder: 'prop("\u6570\u91CF") * prop("\u5355\u4EF7")', value: c.formula || "" });
  const highlight = h("pre", { class: "formula-highlight", "aria-hidden": "true" });
  const editorWrap = div("formula-editor-wrap", highlight, text);
  const sigBar = div("formula-sig-bar");
  sigBar.hidden = true;
  const suggest = div("formula-suggest");
  suggest.hidden = true;
  const result = div("formula-result"), typeTag = span("formula-type-badge", "");
  const rows = ctx.db.order.map((id) => S.doc.pages[id]).filter((p) => p && !p.trash);
  let i = 0, activeSuggest = 0, suggestItems = [], activeCategory = "all";
  const typeLabels = { number: L("\u6570\u5B57", "Number"), string: L("\u6587\u672C", "Text"), boolean: L("\u5E03\u5C14", "Bool"), date: L("\u65E5\u671F", "Date"), list: L("\u5217\u8868", "List"), page: L("\u9875\u9762", "Page"), any: L("\u52A8\u6001", "Any"), unknown: L("\u9519\u8BEF", "Error") };
  const categories = [["all", L("\u5168\u90E8", "All")], ["property", L("\u5C5E\u6027", "Prop")], ["logic", L("\u903B\u8F91", "Logic")], ["math", L("\u6570\u5B66", "Math")], ["text", L("\u6587\u672C", "Text")], ["date", L("\u65E5\u671F", "Date")], ["list", L("\u5217\u8868", "List")]];
  const insert = (s, inside = false) => {
    const selected = text.value.slice(text.selectionStart, text.selectionEnd);
    text.setRangeText(inside ? s.slice(0, -1) + selected + ")" : s, text.selectionStart, text.selectionEnd, "end");
    if (inside && !selected) text.setSelectionRange(text.selectionEnd - 1, text.selectionEnd - 1);
    suggest.hidden = true;
    text.focus();
    draw();
  };
  function renderHighlight(src, analysis, caretInfo) {
    highlight.replaceChildren();
    if (!src) {
      highlight.append(document.createTextNode("\n"));
      return;
    }
    const errStart = analysis.diagnostics[0]?.start ?? -1;
    const errEnd = analysis.diagnostics[0]?.end ?? -1;
    const matchSet = new Set(caretInfo.matchingBrackets || []);
    const badSet = new Set(caretInfo.unmatchedBrackets || []);
    const tokens = analysis.tokens || [];
    let cursor = 0;
    const pushSeg = (str, cls) => {
      if (!str) return;
      highlight.append(cls ? h("span", { class: cls }, str) : document.createTextNode(str));
    };
    for (let idx = 0; idx < tokens.length; idx++) {
      const tok = tokens[idx];
      if (tok.start > cursor) pushSeg(src.slice(cursor, tok.start), "");
      let cls = "ft-" + tok.kind;
      if (tok.kind === "ident" && tokens[idx + 1]?.raw === "(") cls = "ft-fn";
      if (tok.kind === "string" && tokens[idx - 1]?.raw === "(" && tokens[idx - 2]?.raw === "prop") cls = "ft-prop";
      if (matchSet.has(tok.start)) cls += " ft-bracket-match";
      if (badSet.has(tok.start)) cls += " ft-bracket-bad";
      if (errStart >= 0 && tok.start < errEnd && tok.end > errStart) cls += " ft-err";
      pushSeg(src.slice(tok.start, tok.end), cls);
      cursor = tok.end;
    }
    if (cursor < src.length) {
      const tail = src.slice(cursor);
      pushSeg(tail, errStart >= cursor ? "ft-err" : "");
    }
    if (src.endsWith("\n")) highlight.append(document.createTextNode(" "));
    highlight.scrollTop = text.scrollTop;
    highlight.scrollLeft = text.scrollLeft;
  }
  function renderSuggest(caretInfo) {
    const w = caretInfo.wordAtCaret;
    if (!w.text && !w.inPropString) {
      suggest.hidden = true;
      suggestItems = [];
      return;
    }
    const q = w.text.toLowerCase();
    const items = [];
    if (w.inPropString) {
      for (const o of ctx.db.columns) {
        if (o === c) continue;
        if (!q || o.name.toLowerCase().includes(q)) {
          items.push({ kind: "prop", label: o.name, meta: typeName(o.type), apply: () => {
            text.setRangeText(o.name, w.start, w.end, "end");
            suggest.hidden = true;
            text.focus();
            draw();
          } });
        }
      }
    } else if (q.length >= 1) {
      for (const o of ctx.db.columns) {
        if (o === c) continue;
        if (o.name.toLowerCase().includes(q)) {
          items.push({ kind: "prop", label: 'prop("' + o.name + '")', meta: typeName(o.type), apply: () => {
            text.setRangeText("prop(" + JSON.stringify(o.name) + ")", w.start, w.end, "end");
            suggest.hidden = true;
            text.focus();
            draw();
          } });
        }
      }
      for (const fn of functionCatalog) {
        if (fn.name.toLowerCase().startsWith(q) || fn.name.toLowerCase().includes(q)) {
          items.push({ kind: "fn", label: fn.name + "()", meta: fn.signature, apply: () => {
            const emptyArgs = ["id", "pi", "today", "now"].includes(fn.name);
            text.setRangeText(fn.name + "()", w.start, w.end, "end");
            if (!emptyArgs) text.setSelectionRange(text.selectionEnd - 1, text.selectionEnd - 1);
            suggest.hidden = true;
            text.focus();
            draw();
          } });
        }
      }
    }
    suggestItems = items.slice(0, 8);
    if (!suggestItems.length) {
      suggest.hidden = true;
      return;
    }
    activeSuggest = Math.min(activeSuggest, suggestItems.length - 1);
    suggest.hidden = false;
    suggest.replaceChildren(...suggestItems.map((it, idx) => h("button", {
      type: "button",
      class: "formula-suggest-item" + (idx === activeSuggest ? " active" : ""),
      onmousedown: (e) => {
        stop(e);
        it.apply();
      }
    }, span("fs-kind fs-" + it.kind, it.kind === "prop" ? L("\u5C5E\u6027", "P") : "\u0192"), span("fs-label", it.label), span("fs-meta truncate", it.meta))));
  }
  function renderSignature(caretInfo) {
    const call = caretInfo.activeCall;
    if (!call?.meta) {
      sigBar.hidden = true;
      return;
    }
    sigBar.hidden = false;
    sigBar.replaceChildren(
      span("fsig-sig", call.meta.signature),
      span("fsig-desc", call.meta.description),
      span("fsig-ex", L("\u793A\u4F8B\uFF1A", "Example: ") + call.meta.example)
    );
  }
  function draw() {
    const src = text.value;
    const analysis = analyzeFormula(src, colTypes);
    const caretInfo = inspectFormulaCaret(src, text.selectionStart || 0);
    renderHighlight(src, analysis, caretInfo);
    renderSignature(caretInfo);
    renderSuggest(caretInfo);
    const preview = rows[i];
    typeTag.textContent = typeLabels[analysis.inferredType] || "";
    typeTag.dataset.kind = analysis.inferredType;
    const errDiag = analysis.diagnostics.find((d) => d.severity === "error");
    if (errDiag) {
      result.classList.add("danger");
      result.textContent = L("\u7B2C " + errDiag.line + " \u884C\u7B2C " + errDiag.column + " \u5217\uFF1A", "Line " + errDiag.line + ", col " + errDiag.column + ": ") + errDiag.message;
      return false;
    }
    try {
      compileFormula(src);
      result.classList.remove("danger");
    } catch (e) {
      result.classList.add("danger");
      result.textContent = e.message;
      return false;
    }
    try {
      const v = preview ? value(S.doc, preview, { ...c, formula: src }) : "";
      const warn = analysis.diagnostics.find((d) => d.severity === "warning");
      result.textContent = (preview ? L("\u9884\u89C8 \xB7 ", "Preview \xB7 ") + title(preview) + " \u2192 " + (stringify(v) || L("\u7A7A", "Empty")) : L("\u8BED\u6CD5\u68C0\u67E5\u901A\u8FC7", "Valid expression")) + (warn ? "  \xB7  \u26A0 " + warn.message : "");
    } catch (e) {
      result.classList.add("danger");
      result.textContent = title(preview) + " \xB7 " + e.message;
    }
    return true;
  }
  const save = () => {
    if (!draw()) return;
    closeModal();
    viewChange(ctx, () => c.formula = text.value.trim());
  };
  text.oninput = draw;
  text.onscroll = () => {
    highlight.scrollTop = text.scrollTop;
    highlight.scrollLeft = text.scrollLeft;
  };
  text.onclick = draw;
  text.onkeyup = (e) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) draw();
  };
  text.onkeydown = (e) => {
    if (e.isComposing) return;
    if (!suggest.hidden && suggestItems.length) {
      if (e.key === "ArrowDown") {
        stop(e);
        activeSuggest = (activeSuggest + 1) % suggestItems.length;
        renderSuggest(inspectFormulaCaret(text.value, text.selectionStart || 0));
        return;
      }
      if (e.key === "ArrowUp") {
        stop(e);
        activeSuggest = (activeSuggest + suggestItems.length - 1) % suggestItems.length;
        renderSuggest(inspectFormulaCaret(text.value, text.selectionStart || 0));
        return;
      }
      if (e.key === "Tab" || e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        stop(e);
        suggestItems[activeSuggest]?.apply();
        return;
      }
      if (e.key === "Escape") {
        stop(e);
        suggest.hidden = true;
        return;
      }
    }
    if (e.key === "Tab") {
      stop(e);
      insert("  ");
      return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      stop(e);
      save();
    }
  };
  const actions = rows.length < 2 ? null : [
    ib("left", L("\u4E0A\u4E00\u6761\u8BB0\u5F55", "Previous record"), () => {
      i = (i + rows.length - 1) % rows.length;
      draw();
    }, "tiny", 14),
    ib("right", L("\u4E0B\u4E00\u6761\u8BB0\u5F55", "Next record"), () => {
      i = (i + 1) % rows.length;
      draw();
    }, "tiny", 14)
  ];
  const catalog = div("cluster formula-catalog");
  const helpBox = div("formula-help-box", span("muted", L("\u60AC\u6D6E\u6216\u70B9\u51FB\u4E0B\u65B9\u51FD\u6570\u67E5\u770B\u7B7E\u540D\u4E0E\u793A\u4F8B", "Hover a function to inspect its signature and example")));
  const catTabs = div("formula-cats");
  const lookup = input("", L("\u67E5\u627E\u51FD\u6570\u2026", "Find a function\u2026"), () => renderFns(lookup.value));
  function renderCats() {
    catTabs.replaceChildren(...categories.map(([id, name]) => btn(null, name, () => {
      activeCategory = id;
      renderCats();
      renderFns(lookup.value);
    }, "btn small formula-cat" + (activeCategory === id ? " active" : ""))));
  }
  function renderFns(s = "") {
    const q = s.toLowerCase().trim();
    const list = functionCatalog.filter((m) => (activeCategory === "all" || m.category === activeCategory) && (!q || m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)));
    catalog.replaceChildren(...list.map((m) => {
      const b = btn(null, m.name, () => insert(m.name + "()", !["id", "pi", "today", "now"].includes(m.name)), "btn border small", m.signature);
      b.onmouseenter = () => helpBox.replaceChildren(span("fh-sig", m.signature), span("fh-desc", m.description), span("fh-ex", m.example));
      return b;
    }));
    if (!catalog.childElementCount) catalog.append(note(L("\u6CA1\u6709\u5339\u914D\u7684\u51FD\u6570", "No matching functions")));
    catalog.scrollTop = 0;
  }
  renderCats();
  draw();
  renderFns();
  modal([
    modalHead(L("\u7F16\u8F91\u516C\u5F0F", "Edit formula")),
    div(
      "modal-body stack",
      S.team?.ai.formula(ctx, c, text, draw),
      div("formula-stage", editorWrap, suggest),
      sigBar,
      div("row formula-preview", typeTag, result, grow(), actions),
      label(L("\u5C5E\u6027", "Properties")),
      div("cluster", ctx.db.columns.filter((o) => o !== c).map((o) => btn(typeIcon(o), o.name, () => insert("prop(" + JSON.stringify(o.name) + ")"), "btn border small"))),
      div("row formula-find", label(L("\u51FD\u6570", "Functions")), catTabs, grow(), lookup),
      catalog,
      helpBox,
      note(L("\u652F\u6301\u8BED\u6CD5\u9AD8\u4EAE\u3001\u81EA\u52A8\u8865\u5168\uFF08\u2191\u2193 / Tab\uFF09\u3001\u62EC\u53F7\u5339\u914D\u548C\u591A\u884C\u7F16\u8F91\u3002\u6309 \u2318 \u6216 Ctrl \u52A0\u56DE\u8F66\u4FDD\u5B58\u3002", "Supports syntax highlighting, autocomplete, bracket matching and multi-line editing. Press \u2318/Ctrl + Enter to save."))
    ),
    div("modal-foot", btn(null, L("\u53D6\u6D88", "Cancel"), closeModal, "btn border"), btn(null, L("\u5B8C\u6210", "Done"), save, "btn primary"))
  ], { width: 680, focus: text });
}
function relationSettings(ctx, c, r, again) {
  const targets = Object.values(S.doc.dbs).filter((d) => !d.trash && !trashed(S.doc, S.doc.pages[d.page]));
  const dest = S.doc.dbs[c.target];
  const switchTarget = (id) => {
    if (!id || id === c.target) return;
    const run = () => {
      viewChange(ctx, () => {
        if (c.mirror && column(dest, c.mirror)) delete column(dest, c.mirror).mirror;
        delete c.mirror;
        for (const p of Object.values(S.doc.pages)) if (p.db === ctx.db.id) delete p.props[c.id];
        c.target = id;
      });
      again();
    };
    if (c.target && ctx.db.order.some((id2) => S.doc.pages[id2]?.props[c.id]?.length)) confirmAction(L("\u5207\u6362\u6570\u636E\u5E93\uFF1F", "Change database?"), L("\u5C06\u79FB\u9664\u8FD9\u4E00\u5217\u4E2D\u7684\u539F\u6709\u5173\u8054\u3002", "Existing links in this column will be cleared."), run);
    else run();
  };
  return [
    field(L("\u5173\u8054\u5230", "Related to"), select([["", L("\u9009\u62E9\u6570\u636E\u5E93", "Choose database"), { placeholder: true }], ...targets.map((x) => [x.id, x.title || title(S.doc.pages[x.page]), { icon: "table" }])], c.target || "", switchTarget)),
    toggle(L("\u53EA\u5141\u8BB8\u4E00\u4E2A\u9875\u9762", "Limit to one page"), c.single, (v) => viewChange(ctx, () => c.single = v)),
    dest && !c.mirror && !dest.locked ? item("both", L("\u521B\u5EFA\u53CC\u5411\u5173\u8054", "Add two-way relation"), () => {
      viewChange(ctx, () => {
        const other = col("relation", uniqueName(dest, ctx.db.title || title(ctx.p)), 200, { target: ctx.db.id, mirror: c.id });
        dest.columns.push(other);
        c.mirror = other.id;
        for (const p of Object.values(S.doc.pages).filter((x) => x.db === ctx.db.id && !x.template)) if (p.props[c.id]) setCell(S.doc, p, c, p.props[c.id]);
      });
      again();
    }) : c.mirror ? note(L("\u53CC\u5411\u5173\u8054\u5DF2\u5F00\u542F", "Two-way relation enabled")) : null
  ];
}
function rollupSettings(ctx, c, again) {
  const rels = ctx.db.columns.filter((x) => x.type === "relation" && x.target);
  const dest = S.doc.dbs[column(ctx.db, c.rel)?.target];
  if (!rels.length) return note(L("\u8BF7\u5148\u6DFB\u52A0\u5E76\u914D\u7F6E\u4E00\u4E2A\u300C\u5173\u8054\u300D\u5C5E\u6027\u3002", "Create a relation first."));
  const prop = column(dest, c.prop);
  return [field(L("\u5173\u8054", "Relation"), select([["", L("\u9009\u62E9\u5173\u8054", "Choose a relation"), { placeholder: true }], ...rels.map((x) => [x.id, x.name, { icon: "arrowUpRight" }])], c.rel || "", (id) => {
    viewChange(ctx, () => {
      c.rel = id;
      c.prop = "";
      c.aggregation = "count";
    });
    again();
  })), dest ? field(L("\u76EE\u6807\u5C5E\u6027", "Target property"), select([["", L("\u9009\u62E9\u5C5E\u6027", "Property"), { placeholder: true }], ...dest.columns.filter((x) => x !== c).map((x) => [x.id, x.name, { icon: types[x.type]?.[2] }])], c.prop || "", (id) => {
    viewChange(ctx, () => {
      c.prop = id;
      c.aggregation = "count";
    });
    again();
  })) : null, prop ? field(L("\u8BA1\u7B97\u65B9\u5F0F", "Calculate"), select(aggOptions(prop, true), c.aggregation || "count", (id) => viewChange(ctx, () => c.aggregation = id))) : null];
}
function propertySettings(ctx, c, target, selectName = false) {
  if (!c || ctx.configLocked) return;
  const r = pos(target), again = () => propertySettings(ctx, c, r);
  const name = input(c.name, L("\u5C5E\u6027\u540D\u79F0", "Property name"), null, { onkeydown: (e) => {
    if (e.key === "Enter") {
      stop(e);
      dismiss();
    }
  } });
  const body = [
    div("row pad", typeIcon(c, 20), name, ib("check", L("\u5B8C\u6210", "Done"), () => dismiss(), "tiny blue")),
    line(),
    c.type !== "title" ? item("refresh", L("\u7C7B\u578B", "Type"), () => chooseColumnType(ctx, r, c), typeName(c.type)) : note(L("\u6BCF\u6761\u8BB0\u5F55\u7684\u9875\u9762\u6807\u9898", "Page title for each record"))
  ];
  if (tagTypes.includes(c.type)) {
    body.push(line(), div("row", label(L("\u9009\u9879", "Options")), grow(), ib("plus", L("\u6DFB\u52A0\u9009\u9879", "Add option"), () => addOption(ctx, c, r, again), "tiny")));
    const list = div("menu-scroll");
    c.options.forEach((o) => {
      const current = item("grip", labelFor(c, o.name), () => optionEdit(ctx, c, o, r, again), icon("more", 17));
      current.draggable = true;
      current.ondragstart = (e) => {
        S.drag = { type: "tag-order", o };
        e.dataTransfer.setData("text/plain", o.name);
      };
      current.ondragend = () => {
        S.drag = null;
        current.classList.remove("drop-before");
      };
      current.ondragover = (e) => {
        if (S.drag?.type === "tag-order" && S.drag.o !== o) {
          stop(e);
          current.classList.add("drop-before");
        }
      };
      current.ondragleave = () => current.classList.remove("drop-before");
      current.ondrop = (e) => {
        current.classList.remove("drop-before");
        if (S.drag?.type !== "tag-order") return;
        stop(e);
        const source = S.drag.o;
        S.drag = null;
        if (source === o) return;
        viewChange(ctx, () => {
          reorderList(c.options, source, o);
        });
        again();
      };
      list.append(current);
    });
    body.push(list, item("plus", L("\u6DFB\u52A0\u9009\u9879", "Add option"), () => addOption(ctx, c, r, again)));
  }
  if (c.type === "number") {
    const format = select([["plain", L("\u6570\u5B57", "Number")], ["comma", L("\u5343\u4F4D\u5206\u9694", "With commas")], ["percent", L("\u767E\u5206\u6BD4", "Percent")], ["CNY", "\xA5 CNY"], ["USD", "$ USD"], ["EUR", "\u20AC EUR"], ["JPY", "\xA5 JPY"], ["GBP", "\xA3 GBP"]], c.format || "plain", (v) => viewChange(ctx, () => c.format = v));
    const mode = select([["number", L("\u6570\u5B57", "Number")], ["bar", L("\u8FDB\u5EA6\u6761", "Bar")], ["ring", L("\u5706\u73AF", "Ring")]], c.style || "number", (v) => {
      viewChange(ctx, () => c.style = v);
      again();
    });
    body.push(line(), field(L("\u6570\u5B57\u683C\u5F0F", "Number format"), format), field(L("\u663E\u793A\u4E3A", "Show as"), mode));
    if (c.style && c.style !== "number") {
      const max = input(c.max || 100, "100", null, { type: "number", min: 0.01, onchange: (e) => viewChange(ctx, () => c.max = Math.max(0.01, Number(e.target.value) || 100)) });
      body.push(field(L("\u6700\u5927\u503C", "Divide by"), max), field(L("\u989C\u8272", "Color"), select(colors.map((key, i) => [key, L(["\u7070\u8272", "\u68D5\u8272", "\u6A59\u8272", "\u9EC4\u8272", "\u7EFF\u8272", "\u84DD\u8272", "\u7D2B\u8272", "\u7C89\u8272", "\u7EA2\u8272"][i], key), { color: key }]), c.color || "green", (v) => viewChange(ctx, () => c.color = v))));
    }
  }
  if (["date", "created", "updated"].includes(c.type)) body.push(field(L("\u65E5\u671F\u683C\u5F0F", "Date format"), select([["long", L("\u5B8C\u6574\u65E5\u671F", "Full date")], ["short", "YYYY-MM-DD"], ["relative", L("\u76F8\u5BF9\u65E5\u671F", "Relative")]], c.dateFormat || "long", (v) => viewChange(ctx, () => c.dateFormat = v))));
  if (c.type === "relation") body.push(relationSettings(ctx, c, r, again));
  if (c.type === "rollup") body.push(rollupSettings(ctx, c, again));
  if (c.type === "formula") body.push(item("sigma", L("\u7F16\u8F91\u516C\u5F0F", "Edit formula"), () => formulaDialog(ctx, c)), note(c.formula || L("\u5C1A\u672A\u8BBE\u7F6E\u516C\u5F0F", "No formula yet")));
  if (c.type === "id") body.push(field(L("\u524D\u7F00", "Prefix"), input(c.prefix || "", "ID", null, { onchange: (e) => viewChange(ctx, () => c.prefix = e.target.value) })));
  body.push(line(), btn(null, L("\u5B8C\u6210", "Done"), () => dismiss(), "btn primary wide-btn"));
  pop(r, body, { width: 284, focus: selectName ? name : null, select: selectName, close: (reason) => {
    if (reason !== "escape") updateName(ctx, c, name.value);
  } });
}
function columnMenu(ctx, c, target) {
  const { db, v } = ctx;
  const r = pos(target), locked = ctx.configLocked, primary = c.type === "title";
  const name = input(c.name, L("\u5C5E\u6027\u540D\u79F0", "Property name"), null, { readOnly: locked, onkeydown: (e) => {
    if (e.key === "Enter") {
      stop(e);
      dismiss();
    }
  } });
  let glyph = c.glyph || "";
  const desc = h("textarea", { class: "input column-description", value: c.description || "", placeholder: L("\u6DFB\u52A0\u5C5E\u6027\u8BF4\u660E\u2026", "Add a description\u2026"), rows: 2, readOnly: locked, "aria-label": L("\u5C5E\u6027\u8BF4\u660E", "Property description") });
  const choose = div("column-icons");
  desc.hidden = choose.hidden = true;
  const info = ib("info", L("\u5C5E\u6027\u8BF4\u660E", "Property description"), () => {
    setExtras(desc.hidden ? desc : null);
    if (!desc.hidden) desc.focus({ preventScroll: true });
  }, "column-info" + (c.description ? " has-info" : ""), 15);
  const mark = ib(typeIcon(c), L("\u66F4\u6539\u5C5E\u6027\u56FE\u6807", "Change property icon"), () => setExtras(choose.hidden ? choose : null), "column-type");
  mark.disabled = locked;
  function setExtras(el) {
    desc.hidden = el !== desc;
    choose.hidden = el !== choose;
    info.setAttribute("aria-expanded", String(!desc.hidden));
    mark.setAttribute("aria-expanded", String(!choose.hidden));
    box.reposition();
  }
  function setGlyph(value2) {
    glyph = value2;
    mark.replaceChildren(typeIcon({ ...c, glyph }));
    setExtras(null);
    mark.focus({ preventScroll: true });
  }
  if (!locked) for (const key of ["", ...glyphs]) {
    const symbol = key ? icon(key, 16) : typeIcon(c.type);
    choose.append(ib(symbol, key ? L("\u5C5E\u6027\u56FE\u6807", "Property icon") + " \xB7 " + key : L("\u9ED8\u8BA4\u56FE\u6807", "Default icon"), () => setGlyph(key), "tiny"));
  }
  const head = div("column-edit", mark, div("column-input", name, info));
  const checked = (on) => on ? icon("check", 15) : null;
  const order = ctx.detail ? [] : filteredView(ctx).sorts;
  const sorting = () => [
    ...[false, true].map((desc2) => item(desc2 ? "desc" : "asc", desc2 ? L("\u964D\u5E8F", "Descending") : L("\u5347\u5E8F", "Ascending"), () => {
      S.applySorts(ctx, [{ col: c.id, desc: desc2 }, ...order.filter((s) => s.col !== c.id)]);
    }, checked(order.some((s) => s.col === c.id && !!s.desc === desc2)))),
    order.some((s) => s.col === c.id) ? item("x", L("\u79FB\u9664\u6392\u5E8F", "Remove sort"), () => S.applySorts(ctx, order.filter((s) => s.col !== c.id))) : null
  ];
  const group = () => [
    item(typeIcon(c), L("\u6309\u300C", "Group by \u201C") + c.name + L("\u300D\u5206\u7EC4", "\u201D"), () => viewChange(ctx, () => {
      v.group = c.id;
      v.collapsed = [];
    }), checked(v.group === c.id)),
    v.group ? item("x", L("\u53D6\u6D88\u5206\u7EC4", "Remove grouping"), () => viewChange(ctx, () => {
      v.group = "";
      v.collapsed = [];
    })) : null,
    line(),
    item("group", L("\u5206\u7EC4\u8BBE\u7F6E", "Group settings"), () => S.groups(ctx, r), icon("right", 14))
  ];
  const viewOptions = ctx.detail || locked ? [] : [
    line(),
    item("filter", L("\u7B5B\u9009", "Filter"), () => S.filters(ctx, r, c)),
    submenu("sort", L("\u6392\u5E8F", "Sort"), sorting),
    c.type !== "file" ? submenu("group", L("\u7FA4\u7EC4", "Group"), group) : null,
    submenu("sigma", L("\u8BA1\u7B97", "Calculate"), () => calcOptions(ctx, c)),
    item("pin", v.freeze === c.id ? L("\u53D6\u6D88\u51BB\u7ED3", "Unfreeze") : L("\u51BB\u7ED3\u81F3\u6B64\u5217", "Freeze up to here"), () => viewChange(ctx, () => v.freeze = v.freeze === c.id ? "" : c.id)),
    !primary ? item("eye", L("\u9690\u85CF", "Hide"), () => viewChange(ctx, () => {
      if (!v.hidden.includes(c.id)) v.hidden.push(c.id);
    })) : null,
    v.hidden?.length ? item("eye", L("\u6062\u590D\u5DF2\u9690\u85CF\u7684\u5217 (" + v.hidden.length + ")", "Restore hidden (" + v.hidden.length + ")"), () => viewChange(ctx, () => v.hidden = [])) : null,
    item("wrap", L("\u5185\u5BB9\u6362\u884C\u663E\u793A", "Wrap content"), () => viewChange(ctx, () => v.wrap[c.id] = !(v.wrap[c.id] ?? v.wrapAll)), checked(v.wrap[c.id] ?? v.wrapAll))
  ];
  const box = pop(r, [
    head,
    desc,
    choose,
    primary && !locked && !ctx.detail ? toggle(L("\u663E\u793A\u9875\u9762\u56FE\u6807", "Show page icon"), v.showPageIcon !== false, (on) => {
      dismiss();
      viewChange(ctx, () => v.showPageIcon = on);
    }, "smile") : null,
    !primary && !locked ? [
      item("settings", L("\u7F16\u8F91\u5C5E\u6027", "Edit property"), () => propertySettings(ctx, c, r), icon("right", 14)),
      item("refresh", L("\u66F4\u6539\u7C7B\u578B", "Change type"), () => chooseColumnType(ctx, r, c), typeName(c.type))
    ] : null,
    S.team?.ai.columnItems(ctx, c),
    !locked ? [
      viewOptions,
      line(),
      !ctx.detail ? [
        item("insertLeft", L("\u5728\u5DE6\u4FA7\u63D2\u5165", "Insert left"), () => chooseColumnType(ctx, r, null, c.id, false)),
        item("insertRight", L("\u5728\u53F3\u4FA7\u63D2\u5165", "Insert right"), () => chooseColumnType(ctx, r, null, c.id, true))
      ] : null,
      !primary ? [item("duplicate", L("\u590D\u5236\u5C5E\u6027", "Duplicate property"), () => viewChange(ctx, () => {
        const next = { ...clone(c), id: uid(), name: uniqueName(db, c.name) };
        delete next.mirror;
        insertColumn(S.doc, db, next, c.id);
        for (const p of Object.values(S.doc.pages)) if (p.db === db.id && p.props[c.id] != null) p.props[next.id] = clone(p.props[c.id]);
      })), item("trash", L("\u5220\u9664\u5C5E\u6027", "Delete property"), () => confirmAction(
        L("\u5220\u9664\u5C5E\u6027\uFF1F", "Delete property?"),
        L("\u6240\u6709\u89C6\u56FE\u90FD\u4F1A\u79FB\u9664\u300C", "All views will lose \u201C") + c.name + L("\u300D\u53CA\u8BE5\u5217\u4E2D\u7684\u5185\u5BB9\u3002", "\u201D and its values."),
        () => viewChange(ctx, () => removeColumn(S.doc, db, c)),
        L("\u5220\u9664", "Delete"),
        true
      ), null, "danger")] : null
    ] : note(L("\u6570\u636E\u5E93\u5DF2\u9501\u5B9A", "Database locked"))
  ], {
    width: 248,
    cls: "column-menu",
    gap: 1,
    sheet: true,
    focus: !locked && !matchMedia("(max-width:680px), (pointer:coarse)").matches ? name : null,
    select: true,
    close: (reason) => {
      if (!locked && reason !== "escape") updateName(ctx, c, name.value, { description: desc.value.trim(), glyph });
    }
  });
}
function rowProperties(p, db) {
  const ctx = { p, db, detail: true, locked: !!(p.locked || S.doc.pages[db.page]?.locked), configLocked: !!(db.locked || p.locked || S.doc.pages[db.page]?.locked) };
  S.team?.configureDB(ctx);
  const root = h("div", { class: "row-props", "data-props": db.id, "data-record": p.id });
  if (db.subitems && !p.template) {
    const source = sourceBlock(S.doc, db);
    const parent = p.parent !== db.page ? S.doc.pages[p.parent] : null;
    const children = db.order.map((id) => S.doc.pages[id]).filter((x) => x && x.parent === p.id && !x.trash);
    const open = (x) => btn(pageIcon(x, 16), title(x), () => S.openRow(x), "rel-chip");
    root.append(div(
      "prop-pair",
      span("prop-key", icon("arrowUpRight", 16), L("\u7236\u9879\u76EE", "Parent item")),
      div(
        "prop-value cluster",
        parent ? open(parent) : span("empty-value", L("\u9876\u5C42", "Top level")),
        !ctx.configLocked && source ? ib("pen", L("\u66F4\u6539\u7236\u9879\u76EE", "Change parent item"), (e, t) => S.parentPicker({ ...ctx, b: source, v: source.views[0] }, p, t), "tiny", 14) : null
      )
    ));
    if (children.length) root.append(div(
      "prop-pair",
      span("prop-key", icon("list", 16), L("\u5B50\u9879\u76EE", "Sub-items")),
      div("prop-value cluster", children.map(open))
    ));
  }
  for (const c of db.columns.filter((c2) => c2.type !== "title" && !c2.hideOnPage)) {
    const key = btn(typeIcon(c, 17), c.name, (e, t) => columnMenu(ctx, c, t), "prop-key");
    const value2 = h(
      "div",
      {
        class: "prop-value " + (readOnly.includes(c.type) ? "readonly" : ""),
        role: "button",
        tabindex: 0,
        "aria-label": c.name,
        onclick: (e) => {
          if (!e.target.closest("a,button,input")) editCell(ctx, p, c, value2);
        },
        onkeydown: (e) => {
          if (e.key === "Enter" && e.target === value2) {
            stop(e);
            editCell(ctx, p, c, value2);
          }
        }
      },
      cellContent(ctx, p, c, { placeholder: true })
    );
    if (c.type === "file") fileDrop(value2, ctx, p, c);
    root.append(div("prop-pair", key, value2));
  }
  if (!ctx.configLocked) root.append(btn("plus", L("\u6DFB\u52A0\u5C5E\u6027", "Add a property"), (e, t) => chooseColumnType(ctx, t), "btn subtle add-prop"));
  return root;
}
export {aggLabel, aggOptions, calcMenu, calendarGrid, cellContent, chooseColumnType, columnMenu, dateLabel, editCell, fileDrop, formatNumber, labelFor, monthText, propertySettings, rowProperties, typeIcon, typeName, uniqueName, viewChange, weekLabels}
