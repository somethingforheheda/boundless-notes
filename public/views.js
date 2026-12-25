// Auto-generated from web/views.ts by ops/web-build.ts. Do not edit directly.
import {S, change, title, pageURL} from './state.js'
import {column, col, types, visibleCols, tagTypes, colors, layouts, clone, uid, moveTo, trashed, sourceBlock, copyPage, trashPage, row, activeFilters, filterLeaves, unaryFilters} from './model.js'
import {$, $$, h, div, span, append, grow, icon, btn, ib, input, select, field, toggle, tag, item, line, label, note, pop, dismiss, pos, toast, copyText, promptText, confirmAction, stop, L, pref, preferences, submenu} from './ui.js'
import {typeIcon, typeName, viewChange, propertySettings, chooseColumnType} from './properties.js'
import {choiceFilter, singleProperty, choiceValues, filterState, filteredView, filterKey, keepFilters} from './view-filters.js'
import {animateUI} from './motion.js'
import {QuerySession} from './db-query.js'
const searchSessions = /* @__PURE__ */ new Map();
function searchSessionFor(id) {
  let s = searchSessions.get(id);
  if (!s) {
    s = new QuerySession();
    searchSessions.set(id, s);
  }
  return s;
}
const noValue = new Set(unaryFilters);
const ops = { eq: ["\u662F", "Is"], neq: ["\u4E0D\u662F", "Is not"], contains: ["\u5305\u542B", "Contains"], excludes: ["\u4E0D\u5305\u542B", "Does not contain"], starts: ["\u5F00\u5934\u662F", "Starts with"], ends: ["\u7ED3\u5C3E\u662F", "Ends with"], gt: ["\u5927\u4E8E", "Greater than"], gte: ["\u5927\u4E8E\u6216\u7B49\u4E8E", "At least"], lt: ["\u5C0F\u4E8E", "Less than"], lte: ["\u5C0F\u4E8E\u6216\u7B49\u4E8E", "At most"], between: ["\u4ECB\u4E8E", "Between"], empty: ["\u4E3A\u7A7A", "Is empty"], notEmpty: ["\u4E0D\u4E3A\u7A7A", "Is not empty"], checked: ["\u5DF2\u52FE\u9009", "Checked"], unchecked: ["\u672A\u52FE\u9009", "Unchecked"], last7: ["\u8FC7\u53BB 7 \u5929", "Past 7 days"], next7: ["\u672A\u6765 7 \u5929", "Next 7 days"] };
const dates = ["date", "created", "updated"];
Object.assign(ops, { thisWeek: ["\u672C\u5468", "This week"], thisMonth: ["\u672C\u6708", "This month"], lastMonth: ["\u4E0A\u6708", "Last month"] });
const layoutName = (x) => L(...layouts[x]);
function operators(c) {
  if (!c) return [];
  if (c.type === "check") return ["checked", "unchecked"];
  let keys = ["contains", "excludes", "eq", "neq", "starts", "ends"];
  if (["number", "formula", "rollup"].includes(c.type) || dates.includes(c.type)) keys = ["eq", "neq", "gt", "gte", "lt", "lte", "between"];
  if (dates.includes(c.type)) keys.push("last7", "next7", "thisWeek", "thisMonth", "lastMonth");
  if (["status", "select"].includes(c.type)) keys = ["eq", "neq"];
  if (["multi", "relation", "person"].includes(c.type)) keys = ["contains", "excludes"];
  if (c.type === "file") keys = [];
  return [...keys, "empty", "notEmpty"];
}
function opText(key, c) {
  if (dates.includes(c?.type) && ["gt", "lt", "gte", "lte"].includes(key)) return L(
    { gt: "\u665A\u4E8E", lt: "\u65E9\u4E8E", gte: "\u4E0D\u65E9\u4E8E", lte: "\u4E0D\u665A\u4E8E" }[key],
    { gt: "After", lt: "Before", gte: "On or after", lte: "On or before" }[key]
  );
  return ops[key] ? L(...ops[key]) : "";
}
const columnOptions = (db) => db.columns.map((c) => [c.id, c.name, { icon: types[c.type]?.[2] || "text" }]);
const head = (text, back) => div("head-row", back ? ib("left", L("\u8FD4\u56DE", "Back"), back, "tiny", 15) : null, span("grow", text), ib("x", L("\u5173\u95ED", "Close"), () => dismiss(), "tiny", 16));
function colPicker(ctx, r, run, allow = () => true, caption = L("\u9009\u62E9\u5C5E\u6027", "Choose a property")) {
  const results = div("menu-scroll");
  const q = input("", L("\u67E5\u627E\u5C5E\u6027\u2026", "Find a property\u2026"), draw);
  function draw() {
    results.replaceChildren(...ctx.db.columns.filter((c) => allow(c) && c.name.toLowerCase().includes(q.value.trim().toLowerCase())).map((c) => item(typeIcon(c), c.name, () => run(c))));
    if (!results.childElementCount) results.append(note(L("\u6CA1\u6709\u5339\u914D\u7684\u5C5E\u6027", "No matching properties")));
    $(".item", results)?.classList.add("current");
  }
  draw();
  pop(r, [label(caption), div("pad", q), results], { width: 242, focus: q, align: "right" });
}
function personName(id) {
  return S.team?.info?.people?.find((u) => u.id === id)?.name || globalThis.boundlessName?.(id) || id;
}
function personChoices(selected = null) {
  const list = (S.team?.info?.people || []).filter((u) => !u.disabled && u.kind !== "anonymous");
  const extras = Array.isArray(selected) ? selected : selected ? [selected] : [];
  const seen = new Set(list.map((u) => u.id));
  const out = [...list];
  for (const id of extras) {
    if (id && !seen.has(id)) {
      seen.add(id);
      const found = (S.team?.info?.people || []).find((u) => u.id === id);
      out.push(found || { id, name: personName(id) });
    }
  }
  return out;
}
function ruleEditor(db, f, redraw, onChange) {
  const c = column(db, f.col) || db.columns[0];
  const fields = select(columnOptions(db), c.id, (id) => {
    const next = column(db, id);
    f.col = id;
    f.op = operators(next)[0];
    f.value = "";
    redraw();
  }, "input", { label: L("\u7B5B\u9009\u5C5E\u6027", "Filter property") });
  const op = select(operators(c).map((k) => [k, opText(k, c)]), f.op, (next) => {
    f.op = next;
    redraw();
  }, "input", { label: L("\u7B5B\u9009\u6761\u4EF6", "Condition") });
  let control;
  const placeholder = L("\u503C\u2026", "Value\u2026");
  const set = (v) => {
    f.value = v;
    onChange?.();
  };
  const blank = ["", L("\u9009\u62E9\u503C\u2026", "Choose\u2026"), { placeholder: true }];
  if (!noValue.has(f.op)) {
    if (f.op === "between") {
      const setEnd = (v) => {
        f.valueEnd = v;
        onChange?.();
      };
      if (dates.includes(c.type)) {
        control = div(
          "between-inputs",
          input(f.value || "", L("\u5F00\u59CB\u65E5\u671F", "Start"), set, { type: "date" }),
          span("muted", "\u2013"),
          input(f.valueEnd || "", L("\u7ED3\u675F\u65E5\u671F", "End"), setEnd, { type: "date" })
        );
      } else {
        control = div(
          "between-inputs",
          input(f.value ?? "", L("\u6700\u5C0F\u503C", "Min"), set, { type: "number", step: "any" }),
          span("muted", "\u2013"),
          input(f.valueEnd ?? "", L("\u6700\u5927\u503C", "Max"), setEnd, { type: "number", step: "any" })
        );
      }
    } else if (tagTypes.includes(c.type)) control = select([blank, ...c.options.map((o) => [o.name, o.name, { color: o.color }])], f.value, set, "input", { label: c.name });
    else if (c.type === "person" && S.team?.info?.people) {
      const people = personChoices(f.value);
      control = select([blank, ...people.map((u) => [u.id, u.name, { icon: "person" }])], f.value, set, "input", { label: c.name, search: L("\u641C\u7D22\u6210\u5458\u2026", "Find a person\u2026") });
    } else if (c.type === "relation") {
      const targetDb = S.doc.dbs[c.target];
      const relOpts = [];
      const seenRel = /* @__PURE__ */ new Set();
      if (f.value && S.doc.pages[f.value] && !trashed(S.doc, S.doc.pages[f.value])) {
        seenRel.add(f.value);
        relOpts.push([f.value, title(S.doc.pages[f.value]), { icon: "page" }]);
      }
      for (const id of targetDb?.order || []) {
        if (seenRel.has(id)) continue;
        const p = S.doc.pages[id];
        if (trashed(S.doc, p)) continue;
        seenRel.add(id);
        relOpts.push([p.id, title(p), { icon: "page" }]);
        if (relOpts.length >= 200) break;
      }
      control = select([blank, ...relOpts], f.value, set, "input", { label: c.name, search: L("\u641C\u7D22\u8BB0\u5F55\u2026", "Find a page\u2026") });
    } else if (dates.includes(c.type)) {
      const relative = ["today", "yesterday", "tomorrow"].includes(f.value);
      control = div("stack", select([["", L("\u6307\u5B9A\u65E5\u671F", "Exact date")], ["today", L("\u4ECA\u5929", "Today")], ["yesterday", L("\u6628\u5929", "Yesterday")], ["tomorrow", L("\u660E\u5929", "Tomorrow")]], relative ? f.value : "", (v) => {
        set(v);
        redraw();
      }, "input", { label: L("\u65E5\u671F\u6761\u4EF6", "Date condition") }), relative ? null : input(f.value, "", set, { type: "date" }));
    } else control = input(f.value, placeholder, set, { type: c.type === "number" ? "number" : "text" });
  }
  return [fields, op, control];
}
function rulesOpen(ctx) {
  return S.showFilters.get(filterKey(ctx)) ?? !!(ctx.v.showRules || ctx.personalFilters);
}
function showRules(ctx, visible) {
  S.showFilters.set(filterKey(ctx), visible);
  const bar = $(".db-toolbar", ctx.root);
  if (!bar) return;
  const had = !!$(".rule-chips", bar);
  const resize = had !== visible;
  const before = resize ? bar.getBoundingClientRect().height : 0;
  renderRules(ctx, bar);
  if (!resize || !before) return;
  bar.ruleAnimation?.cancel();
  const height = bar.getBoundingClientRect().height;
  if (height !== before) bar.ruleAnimation = animateUI(bar, [{ height: before + "px", overflow: "hidden" }, { height: height + "px", overflow: "hidden" }], 205);
  if (visible) animateUI($(".rule-chips", bar), [{ opacity: 0, transform: "translateY(-5px)" }, { opacity: 1, transform: "none" }], 180);
}
function currentView(ctx) {
  if (ctx.root.isConnected) return ctx;
  const live = S.context?.(ctx.b.id);
  return live && ["p", "db", "v", "b", "filterUser", "access"].every((key) => live[key] === ctx[key]) ? live : ctx;
}
function canApply(ctx) {
  if (!ctx.configLocked && ctx.root.isConnected && ctx.p === S.doc.pages[ctx.p.id] && ctx.b.views.includes(ctx.v) && (!ctx.filterUser || ctx.filterUser === S.team?.info.user.id)) return true;
  dismiss();
  toast(L("\u89C6\u56FE\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u7B5B\u9009", "The view changed. Please reopen its filters."));
  return false;
}
function refreshResults(ctx) {
  S.limits[ctx.b.id] = 100;
  S.rows.delete(ctx.b.id);
  if (S.cell?.block === ctx.b.id) S.cell = null;
  showRules(ctx, true);
  S.redrawRows(ctx);
}
function applyRules(ctx, next) {
  ctx = currentView(ctx);
  if (!canApply(ctx)) return false;
  const state = filterState({ ...filteredView(ctx), ...next });
  if (ctx.filterUser) keepFilters(ctx, state);
  else change(ctx.db.title || title(ctx.p), () => Object.assign(ctx.v, state), false, ctx.p);
  refreshResults(ctx);
  return true;
}
function publishRules(ctx) {
  if (!ctx.personalFilters || !canApply(ctx)) return;
  const state = clone(ctx.personalFilters);
  keepFilters(ctx, null);
  viewChange(ctx, () => Object.assign(ctx.v, state));
}
function ruleText(db, f) {
  const c = singleProperty(db, f);
  if (!c) return filterLeaves(f.filters || [f]).length + L(" \u4E2A\u6761\u4EF6", " rules");
  const op = f.filters ? f.filters[0].op : f.op;
  const names = choiceValues(f).map((v) => {
    if (c.type === "person") return personName(v);
    if (c.type === "relation") return title(S.doc.pages[v]);
    if (dates.includes(c.type)) return { today: L("\u4ECA\u5929", "Today"), yesterday: L("\u6628\u5929", "Yesterday"), tomorrow: L("\u660E\u5929", "Tomorrow") }[v] || v;
    return v;
  });
  if (noValue.has(op)) return c.name + " " + opText(op, c);
  if (op === "between") {
    const leaf = f.filters ? f.filters[0] : f;
    return c.name + " " + opText("between", c) + " " + (leaf.value || "\u2026") + " \u2013 " + (leaf.valueEnd || "\u2026");
  }
  const desc = names.join(L("\u3001", ", "));
  return c.name + (op === "eq" || op === "contains" && (tagTypes.includes(c.type) || c.type === "person") ? " \xB7 " : " " + opText(op, c) + " ") + desc;
}
function filterChoices(ctx, target) {
  if (ctx.configLocked) return;
  const r = pos(target);
  const results = div("menu-scroll");
  const state = filterState(filteredView(ctx));
  const q = input("", L("\u7B5B\u9009\u6761\u4EF6\u2026", "Filter by\u2026"), draw);
  function draw() {
    const items = [];
    for (const c of ctx.db.columns) {
      if (!c.name.toLowerCase().includes(q.value.trim().toLowerCase())) continue;
      const index = state.filters.findIndex((f) => singleProperty(ctx.db, f)?.id === c.id);
      items.push(item(typeIcon(c), c.name, () => filters(ctx, r, c), index >= 0 ? icon("check", 15) : null));
    }
    results.replaceChildren(...items.length ? items : [note(L("\u6CA1\u6709\u5339\u914D\u7684\u5C5E\u6027", "No matching properties"))]);
    $(".item", results)?.classList.add("current");
  }
  draw();
  pop(
    r,
    [div("pad", q), results, line(), item("filter", L("\u6DFB\u52A0\u9AD8\u7EA7\u7B5B\u9009", "Add advanced filter"), () => advancedFilters(ctx, r, null, "filters", true))],
    { width: 262, focus: q, sheet: true, align: "right", cls: "filter-properties" }
  );
}
function filtersMenu(ctx, target) {
  const r = pos(target);
  const state = filterState(filteredView(ctx));
  if (!state.filters.length) return filterChoices(ctx, r);
  const items = ruleButtons(ctx, state, false);
  pop(r, [
    head(L("\u7B5B\u9009", "Filter")),
    div("menu-scroll", items),
    line(),
    item("plus", L("\u6DFB\u52A0\u7B5B\u9009\u6761\u4EF6", "Add filter"), () => filterChoices(ctx, r)),
    item("filter", L("\u9AD8\u7EA7\u7B5B\u9009", "Advanced filter"), () => advancedFilters(ctx, r))
  ], { width: 302, align: "right", sheet: true });
}
function toggleFilters(ctx, target) {
  if (ctx.configLocked) return;
  const hasRules = filteredView(ctx).filters.length || ctx.personalFilters;
  if (!hasRules && !filteredView(ctx).sorts.length) {
    if (rulesOpen(ctx)) showRules(ctx, false);
    else filterChoices(ctx, target);
    return;
  }
  showRules(ctx, !rulesOpen(ctx));
}
function ruleButtons(ctx, state, chips = true) {
  const combined = state.logic === "or" && state.filters.length > 1;
  const rows = combined ? [state] : state.filters;
  return rows.map((rule, i) => {
    const c = combined ? null : singleProperty(ctx.db, rule);
    const text = ruleText(ctx.db, rule);
    const open = (_, target) => c ? quickFilter(ctx, target, c, i) : advancedFilters(ctx, target);
    const label2 = c ? text : L("\u9AD8\u7EA7\u7B5B\u9009 \xB7 ", "Advanced filter \xB7 ") + text;
    const mark = c ? typeIcon(c, 15) : icon("filter", 15);
    const b = btn(mark, label2, open, chips ? "pill filter-chip filter-rule" : "item filter-rule", label2);
    b.append(icon(chips ? "down" : "right", 13));
    if (c) b.dataset.col = c.id;
    b.setAttribute("aria-haspopup", "dialog");
    b.disabled = ctx.configLocked;
    return b;
  });
}
function renderRules(ctx, bar) {
  const state = filterState(filteredView(ctx));
  const showing = rulesOpen(ctx);
  $(".sort-action", bar)?.classList.toggle("blue", !!state.sorts.length);
  const control = $(".filter-action", bar);
  if (control) {
    control.classList.toggle("blue", !!state.filters.length || showing);
    control.setAttribute("aria-expanded", String(showing));
    control.dataset.tip = L("\u7B5B\u9009", "Filter") + (state.filters.length ? " \xB7 " + state.filters.map((f) => ruleText(ctx.db, f)).join(" / ") : "");
  }
  let chips = $(".rule-chips", bar);
  if (!showing) {
    chips?.remove();
    return;
  }
  if (!chips) {
    chips = div("rule-chips");
    bar.append(chips);
  }
  const controls = [];
  for (const s of state.sorts) {
    const c = column(ctx.db, s.col);
    if (c) controls.push(btn(s.desc ? "desc" : "asc", c.name, (e, t) => sorts(ctx, t), "pill filter-chip", "", 14));
  }
  controls.push(...ruleButtons(ctx, state));
  if (!ctx.configLocked) {
    controls.push(btn("plus", L("\u7B5B\u9009", "Filter"), (e, t) => filterChoices(ctx, t), "btn small subtle filter-add", L("\u6DFB\u52A0\u7B5B\u9009\u6761\u4EF6", "Add filter"), 14));
    if (ctx.personalFilters) {
      controls.push(div(
        "filter-save-actions",
        btn(null, L("\u91CD\u7F6E", "Reset"), () => {
          keepFilters(ctx, null);
          refreshResults(ctx);
        }, "btn small filter-reset", L("\u6062\u590D\u5DF2\u4FDD\u5B58\u7684\u7B5B\u9009\u548C\u6392\u5E8F", "Restore saved filters and sorts")),
        btn(null, L("\u4E3A\u6240\u6709\u4EBA\u4FDD\u5B58", "Save for everyone"), () => publishRules(ctx), "btn small filter-publish", L("\u5F53\u524D\u4EC5\u5BF9\u4F60\u751F\u6548\uFF0C\u70B9\u51FB\u540E\u66F4\u65B0\u5171\u4EAB\u89C6\u56FE", "Only you see these changes until you save"))
      ));
    }
  }
  if (!controls.length) {
    chips.remove();
    return;
  }
  chips.replaceChildren(...controls);
}
function filters(ctx, target, c, mode = "filters") {
  ctx = currentView(ctx);
  if (ctx.configLocked) return;
  if (mode === "colors") return advancedFilters(ctx, target, c, mode);
  if (!c) return filtersMenu(ctx, target);
  const state = filterState(filteredView(ctx));
  const index = state.filters.findIndex((f) => singleProperty(ctx.db, f)?.id === c.id);
  if (state.logic === "or" && state.filters.length > 1) return advancedFilters(ctx, target, index >= 0 ? null : c);
  return quickFilter(ctx, target, c, index);
}
function quickFilter(ctx, target, c, index) {
  const r = pos(target), state = clone(filterState(filteredView(ctx)));
  const i = index < 0 ? state.filters.length : index;
  const [original] = state.filters.splice(i, 1);
  const draft = clone(original?.filters?.[0] || original || { col: c.id, op: operators(c)[0], value: "" });
  const values = new Set(original ? choiceValues(original) : []);
  const isPersonChoice = c.type === "person" && !!S.team?.info?.people;
  const isChoice = tagTypes.includes(c.type) || isPersonChoice;
  const unary = operators(c).every((op2) => noValue.has(op2));
  const next = (rule2) => {
    const filters2 = state.filters.slice();
    if (rule2) filters2.splice(i, 0, rule2);
    return { filters: filters2, logic: state.logic };
  };
  let box, search;
  const body = div("quick-body");
  function rule() {
    if (noValue.has(draft.op)) return { ...draft, value: "" };
    if (isChoice) return choiceFilter(c, draft.op, values);
    return { ...draft };
  }
  function live() {
    if (!applyRules(ctx, next(rule()))) return;
    const chip = $$(".rule-chips .filter-rule", ctx.root)[i];
    if (chip?.dataset.col === c.id) box.bindTrigger(chip);
  }
  function choices() {
    const list = div("menu-scroll quick-choices");
    search = input("", isPersonChoice ? L("\u641C\u7D22\u6210\u5458\u2026", "Search people\u2026") : L("\u641C\u7D22\u4E00\u4E2A\u6216\u591A\u4E2A\u9009\u9879\u2026", "Search for one or more options\u2026"), drawChoices);
    function drawChoices() {
      const text = search.value.trim().toLowerCase();
      const items = isPersonChoice ? personChoices([...values]).filter((u) => u.name.toLowerCase().includes(text)).map((u) => {
        const b = btn(null, [span("quick-tick", icon("check", 13)), icon("person", 15), span("truncate", u.name)], () => {
          if (values.has(u.id)) values.delete(u.id);
          else values.add(u.id);
          b.setAttribute("aria-checked", String(values.has(u.id)));
          live();
        }, "item quick-choice");
        b.setAttribute("role", "checkbox");
        b.setAttribute("aria-label", u.name);
        b.setAttribute("aria-checked", String(values.has(u.id)));
        return b;
      }) : c.options.filter((o) => o.name.toLowerCase().includes(text)).map((o) => {
        const b = btn(null, [span("quick-tick", icon("check", 13)), tag(o.name, o.color, c.type === "status")], () => {
          if (values.has(o.name)) values.delete(o.name);
          else values.add(o.name);
          b.setAttribute("aria-checked", String(values.has(o.name)));
          live();
        }, "item quick-choice");
        b.setAttribute("role", "checkbox");
        b.setAttribute("aria-label", o.name);
        b.setAttribute("aria-checked", String(values.has(o.name)));
        return b;
      });
      list.replaceChildren(...items.length ? items : [note(isPersonChoice ? L("\u6CA1\u6709\u5339\u914D\u7684\u6210\u5458", "No matching people") : L("\u6CA1\u6709\u5339\u914D\u7684\u9009\u9879", "No matching options"))]);
      if (text) items[0]?.classList.add("current");
      box?.reposition();
    }
    drawChoices();
    return [div("pad", search), list];
  }
  function draw() {
    search = null;
    body.replaceChildren();
    if (unary) {
      for (const op2 of operators(c)) {
        body.append(item(null, opText(op2, c), () => {
          draft.op = op2;
          live();
        }, original && op2 === draft.op ? icon("check", 15) : null));
      }
    } else if (!noValue.has(draft.op)) {
      if (isChoice) append(body, choices());
      else {
        const value = ruleEditor(ctx.db, draft, draw, live)[2];
        body.append(div("pad", value));
        search = $("input", body);
      }
    }
    box?.reposition();
  }
  const op = unary ? null : select(operators(c).map((k) => [k, opText(k, c)]), draft.op, (k) => {
    draft.op = k;
    draw();
    live();
    search?.focus({ preventScroll: true });
  }, "quick-operator", { label: L("\u7B5B\u9009\u6761\u4EF6", "Condition") });
  const more = ib("more", L("\u7B5B\u9009\u9009\u9879", "Filter options"), () => {
    options.hidden = !options.hidden;
    more.setAttribute("aria-expanded", String(!options.hidden));
    body.hidden = !options.hidden;
    box.reposition();
  }, "tiny", 16);
  more.setAttribute("aria-expanded", "false");
  const options = div(
    "quick-options",
    item("filter", L("\u6DFB\u52A0\u5230\u9AD8\u7EA7\u7B5B\u9009", "Add to advanced filter"), () => {
      const entry = rule();
      const group = entry?.filters ? { logic: entry.logic, filters: entry.filters } : { logic: "and", filters: [entry] };
      advancedFilters(ctx, r, null, "filters", false, next(group));
    }),
    item("trash", L("\u5220\u9664\u7B5B\u9009", "Delete filter"), () => applyRules(ctx, next(null)))
  );
  options.hidden = true;
  const header = div("head-row quick-head", typeIcon(c, 16), span("truncate", c.name), op, grow(), more);
  draw();
  box = pop(r, [header, body, options], { width: 284, sheet: true, cls: "quick-pop", focus: search, arrows: isChoice || unary });
  box.addEventListener("keydown", (e) => {
    if (!e.isComposing && !e.defaultPrevented && e.key === "Enter" && e.target === search && !isChoice) {
      stop(e);
      dismiss();
    }
  });
}
function advancedFilters(ctx, target, c, mode = "filters", adding = false, prepared = null) {
  if (ctx.configLocked) return;
  const { v, db } = ctx, r = pos(target), color = mode === "colors";
  const root = color ? { filters: clone(v.colors || []), logic: "and" } : clone(prepared || filterState(filteredView(ctx)));
  function add(prop, group = root) {
    group.filters.push({ col: prop.id, op: operators(prop)[0], value: "", ...color ? { color: colors[(group.filters.length + 4) % colors.length] } : {} });
  }
  if (c) add(c);
  if (adding) {
    const group = { logic: "and", filters: [] };
    add(db.columns[0], group);
    root.filters.push(group);
  }
  if (!root.filters.length) return colPicker(ctx, r, (prop) => advancedFilters(ctx, r, prop, mode), () => true, color ? L("\u6309\u5C5E\u6027\u7740\u8272", "Color by") : L("\u6309\u5C5E\u6027\u7B5B\u9009", "Filter by"));
  const list = div("rules-list");
  let box;
  const draw = () => {
    list.replaceChildren();
    renderGroup(root, list, 0);
    box?.reposition();
  };
  function renderGroup(group, container, depth) {
    const { logic, filters: rules } = group;
    rules.forEach((f, i) => {
      const del = ib("x", f.filters ? L("\u5220\u9664\u6761\u4EF6\u7EC4", "Remove group") : L("\u5220\u9664\u6761\u4EF6", "Remove rule"), () => {
        rules.splice(i, 1);
        draw();
      }, "tiny", 15);
      const prefix = !i ? span("logic", L("\u5F53", "Where")) : i === 1 && !color ? select([["and", L("\u4E14", "And")], ["or", L("\u6216", "Or")]], logic, (next) => {
        group.logic = next;
        draw();
      }, "logic-select", { label: L("\u7EC4\u5408\u6761\u4EF6", "Combine rules") }) : span("logic", color ? L("\u5F53", "Where") : logic === "or" ? L("\u6216", "Or") : L("\u4E14", "And"));
      if (f.filters) {
        const children = div("nested-rules");
        children.append(div("row", prefix, span("meta", L("\u6761\u4EF6\u7EC4", "Filter group")), grow(), del));
        renderGroup(f, children, depth + 1);
        container.append(children);
        return;
      }
      const fields = ruleEditor(db, f, draw);
      const colorPicker = color ? div("color-pick", colors.map((n) => btn(null, n === f.color ? icon("check", 12) : null, () => {
        f.color = n;
        draw();
      }, "swatch color-" + n, n))) : null;
      container.append(div("rule-group", div("rule", prefix, fields, del), colorPicker));
    });
    const another = btn("plus", color ? L("\u6DFB\u52A0\u989C\u8272\u6761\u4EF6", "Add rule") : L("\u6DFB\u52A0\u7B5B\u9009\u6761\u4EF6", "Add filter"), () => {
      add(db.columns[0], group);
      draw();
    }, "btn subtle small");
    const nested = !color && depth < 3 ? btn("plus", L("\u6DFB\u52A0\u6761\u4EF6\u7EC4", "Add filter group"), () => {
      const child = { logic: "or", filters: [] };
      add(db.columns[0], child);
      add(db.columns[0], child);
      rules.push(child);
      draw();
    }, "btn subtle small") : null;
    container.append(div("cluster", another, nested));
  }
  function save() {
    dismiss();
    const rules = activeFilters(root.filters);
    if (color) viewChange(ctx, () => v.colors = rules);
    else applyRules(ctx, { filters: rules, logic: root.logic });
  }
  draw();
  box = pop(
    r,
    [
      head(color ? L("\u6761\u4EF6\u989C\u8272", "Conditional color") : L("\u9AD8\u7EA7\u7B5B\u9009", "Advanced filter")),
      list,
      line(),
      div("row pad", btn("trash", L("\u5168\u90E8\u6E05\u9664", "Clear all"), () => {
        root.filters.length = 0;
        save();
      }, "btn subtle small"), grow(), btn(null, L("\u53D6\u6D88", "Cancel"), () => dismiss(), "btn"), btn(null, L("\u5B8C\u6210", "Done"), save, "btn primary"))
    ],
    { width: 548, align: "right", arrows: false, cls: "rules-pop" }
  );
  box.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing && e.target.tagName === "INPUT") {
      stop(e);
      save();
    }
  };
}
function sorts(ctx, target, c) {
  ctx = currentView(ctx);
  if (ctx.configLocked) return;
  const { db } = ctx, r = pos(target), rules = clone(filteredView(ctx).sorts);
  if (c && !rules.find((s) => s.col === c.id)) rules.push({ col: c.id, desc: false });
  if (!rules.length) return colPicker(ctx, r, (prop) => sorts(ctx, r, prop), () => true, L("\u6392\u5E8F\u4F9D\u636E", "Sort by"));
  const list = div("rules-list");
  function draw() {
    list.replaceChildren(...rules.map((s, i) => div(
      "sort-rule",
      ib("sortUp", L("\u63D0\u9AD8\u4F18\u5148\u7EA7", "Move up"), () => {
        if (i) {
          rules.splice(i - 1, 0, ...rules.splice(i, 1));
          draw();
        }
      }, "tiny", 14),
      select(columnOptions(db), s.col, (id) => s.col = id, "input", { label: L("\u6392\u5E8F\u4F9D\u636E", "Sort by") }),
      select([["asc", L("\u5347\u5E8F", "Ascending"), { icon: "asc" }], ["desc", L("\u964D\u5E8F", "Descending"), { icon: "desc" }]], s.desc ? "desc" : "asc", (next) => s.desc = next === "desc", "input", { label: L("\u6392\u5E8F\u65B9\u5411", "Sort order") }),
      ib("x", L("\u79FB\u9664", "Remove"), () => {
        rules.splice(i, 1);
        draw();
      }, "tiny", 15)
    )));
  }
  const save = () => {
    dismiss();
    applyRules(ctx, { sorts: rules });
  };
  draw();
  const box = pop(r, [head(L("\u6392\u5E8F", "Sort")), list, btn("plus", L("\u6DFB\u52A0\u6392\u5E8F", "Add sort"), () => {
    const prop = db.columns.find((c2) => !rules.some((s) => s.col === c2.id));
    if (prop) rules.push({ col: prop.id, desc: false });
    draw();
    box.reposition();
  }, "btn subtle"), line(), div("pad row", btn("trash", L("\u5168\u90E8\u6E05\u9664", "Clear all"), () => {
    rules.length = 0;
    save();
  }, "btn subtle small"), grow(), btn(null, L("\u5B8C\u6210", "Done"), save, "btn primary"))], { width: 410, align: "right", arrows: false });
}
function groups(ctx, target, callback) {
  const r = pos(target), { v, db } = ctx;
  const set = (id) => {
    viewChange(ctx, () => {
      v.group = id;
      if (!id || v.subGroup === id) delete v.subGroup;
      v.collapsed = [];
    });
    callback?.();
  };
  const setSub = (id) => {
    viewChange(ctx, () => {
      if (!id) delete v.subGroup;
      else v.subGroup = id;
    });
    callback?.();
  };
  const allowSub = Boolean(v.group && ["table", "board"].includes(v.layout));
  const subMenu = () => {
    const choices = db.columns.filter((c) => c.id !== v.group && !["file"].includes(c.type));
    pop(r, [
      head(L("\u5B50\u5206\u7EC4", "Sub-group"), () => groups(ctx, r, callback)),
      item("x", L("\u65E0\u5B50\u5206\u7EC4", "None"), () => setSub(""), !v.subGroup ? icon("check", 15) : null),
      ...choices.map((c) => item(typeIcon(c), c.name, () => setSub(c.id), c.id === v.subGroup ? icon("check", 15) : null))
    ], { align: "right", width: 252 });
  };
  pop(r, [
    head(L("\u5206\u7EC4\u4F9D\u636E", "Group by"), callback),
    !["board", "chart"].includes(v.layout) ? item("x", L("\u4E0D\u5206\u7EC4", "None"), () => set(""), !v.group ? icon("check", 15) : null) : null,
    db.columns.filter((c) => !["file"].includes(c.type)).map((c) => item(typeIcon(c), c.name, () => set(c.id), c.id === v.group ? icon("check", 15) : null)),
    allowSub ? [line(), viewItem("group", L("\u5B50\u5206\u7EC4", "Sub-group"), subMenu, column(db, v.subGroup)?.name || L("\u65E0", "None"))] : null,
    line(),
    toggle(L("\u9690\u85CF\u7A7A\u767D\u5206\u7EC4", "Hide empty groups"), v.hideEmpty ?? v.layout !== "board", (x) => viewChange(ctx, () => v.hideEmpty = x))
  ], { align: "right", width: 252 });
}
function properties(ctx, target, mode = "visibility") {
  const r = pos(target), { db, v } = ctx;
  const edit = mode === "edit";
  const cols = edit ? db.columns : [...visibleCols(db, v), ...db.columns.filter((c) => v.hidden.includes(c.id) && c.type !== "title")];
  const list = div("menu-scroll");
  const search = input("", L("\u641C\u7D22\u5C5E\u6027\u2026", "Find properties\u2026"), draw);
  function updateInPlace(fn) {
    const scrollTop = list.scrollTop;
    viewChange(ctx, fn);
    draw();
    list.scrollTop = scrollTop;
  }
  function toggleCol(c) {
    updateInPlace(() => {
      v.hidden = v.hidden.includes(c.id) ? v.hidden.filter((id) => id !== c.id) : [...v.hidden, c.id];
    });
  }
  function draw() {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const c of cols.filter((c2) => c2.name.toLowerCase().includes(q))) {
      const hidden = v.hidden.includes(c.id), fixed = !edit && c.type === "title";
      const button = item(
        typeIcon(c),
        c.name,
        () => edit ? propertySettings(ctx, c, r) : !fixed && toggleCol(c),
        edit ? icon("right", 14) : fixed ? icon("lock", 14) : icon(hidden ? "hidden" : "eye", 16),
        edit ? "" : "keep"
      );
      if (hidden && !edit) button.classList.add("dim-text");
      list.append(button);
    }
    if (!list.childElementCount) list.append(note(L("\u6CA1\u6709\u5339\u914D\u7684\u5C5E\u6027", "No matching properties")));
  }
  draw();
  pop(r, [
    head(edit ? L("\u7F16\u8F91\u5C5E\u6027", "Edit properties") : L("\u5C5E\u6027\u53EF\u89C1\u6027", "Property visibility"), () => settings(ctx, r)),
    div("pad", search),
    !edit ? div(
      "row",
      btn(null, L("\u5168\u90E8\u663E\u793A", "Show all"), () => updateInPlace(() => {
        v.hidden = [];
      }), "btn small subtle"),
      grow(),
      btn(null, L("\u5168\u90E8\u9690\u85CF", "Hide all"), () => updateInPlace(() => {
        v.hidden = db.columns.filter((c) => c.type !== "title").map((c) => c.id);
      }), "btn small subtle")
    ) : null,
    list,
    line(),
    item("plus", L("\u65B0\u5EFA\u5C5E\u6027", "New property"), () => chooseColumnType(ctx, r))
  ], { width: 278, align: "right", focus: search });
}
function layoutOptions(ctx) {
  const { db, v, b } = ctx;
  const options = [];
  const save = (key, value) => viewChange(ctx, () => v[key] = value);
  options.push(field(L("\u6253\u5F00\u9875\u9762\u7684\u65B9\u5F0F", "Open pages in"), select([["side", L("\u4FA7\u8FB9\u9884\u89C8", "Side peek"), { icon: "panelRight" }], ["center", L("\u5C45\u4E2D\u9884\u89C8", "Center peek"), { icon: "minimize" }], ["full", L("\u6574\u9875", "Full page"), { icon: "maximize" }]], v.peek || "side", (x) => save("peek", x))));
  if (["table", "list", "board", "gallery"].includes(v.layout)) options.push(toggle(L("\u663E\u793A\u9875\u9762\u56FE\u6807", "Show page icon"), v.showPageIcon !== false, (x) => save("showPageIcon", x), "smile"));
  if (v.layout === "table") options.push(
    toggle(L("\u5168\u90E8\u5217\u81EA\u52A8\u6362\u884C", "Wrap all columns"), v.wrapAll, (x) => viewChange(ctx, () => {
      v.wrapAll = x;
      v.wrap = {};
    }), "wrap"),
    toggle(L("\u5782\u76F4\u5206\u9694\u7EBF", "Vertical lines"), v.lines !== false, (x) => save("lines", x), "panel"),
    toggle(L("\u663E\u793A\u884C\u53F7", "Show row numbers"), v.rowNumbers, (x) => save("rowNumbers", x), "hash"),
    toggle(L("\u7D27\u51D1\u884C\u9AD8", "Compact rows"), v.compact, (x) => save("compact", x), "list")
  );
  if (["gallery", "board"].includes(v.layout)) {
    options.push(
      field(L("\u5361\u7247\u9884\u89C8", "Card preview"), select(
        [["none", L("\u65E0", "None")], ["cover", L("\u9875\u9762\u5C01\u9762", "Page cover")], ["content", L("\u9875\u9762\u5185\u5BB9", "Page content")], ...db.columns.filter((c) => c.type === "file").map((c) => [c.id, c.name])],
        v.preview ?? (v.layout === "gallery" ? "content" : "none"),
        (x) => save("preview", x)
      )),
      field(L("\u5361\u7247\u5927\u5C0F", "Card size"), select([["small", L("\u5C0F", "Small")], ["medium", L("\u4E2D", "Medium")], ["large", L("\u5927", "Large")]], v.cardSize || "medium", (x) => save("cardSize", x))),
      toggle(L("\u5B8C\u6574\u663E\u793A\u56FE\u7247", "Fit image"), v.fit, (x) => save("fit", x))
    );
  }
  if (["calendar", "timeline"].includes(v.layout)) {
    const props = db.columns.filter((c) => c.type === "date");
    options.push(
      field(L("\u65E5\u671F\u5C5E\u6027", "Show by"), select(props.map((c) => [c.id, c.name, { icon: "calendar" }]), v.date || props[0]?.id, (id) => save("date", id))),
      toggle(L("\u5468\u65E5\u4E3A\u4E00\u5468\u5F00\u59CB", "Start week on Sunday"), v.sunday ?? pref.weekStart === 0, (x) => save("sunday", x))
    );
  }
  if (v.layout === "chart") {
    options.push(
      field(L("\u56FE\u8868\u7C7B\u578B", "Chart type"), select([["bar", L("\u6761\u5F62\u56FE", "Horizontal bar")], ["column", L("\u67F1\u72B6\u56FE", "Vertical bar")], ["line", L("\u6298\u7EBF\u56FE", "Line")], ["donut", L("\u73AF\u5F62\u56FE", "Donut")]], v.chart || "bar", (x) => save("chart", x))),
      field(L("\u7EDF\u8BA1\u503C", "Measure"), select([["", L("\u8BB0\u5F55\u6570", "Count")], ...db.columns.filter((c) => ["number", "formula", "rollup"].includes(c.type)).map((c) => [c.id, c.name])], v.chartValue || "", (x) => save("chartValue", x))),
      ...v.chartValue ? [field(L("\u805A\u5408\u65B9\u5F0F", "Aggregation"), select([["sum", L("\u6C42\u548C", "Sum")], ["avg", L("\u5E73\u5747\u503C", "Average")], ["median", L("\u4E2D\u4F4D\u6570", "Median")], ["min", L("\u6700\u5C0F\u503C", "Min")], ["max", L("\u6700\u5927\u503C", "Max")]], v.chartAgg || "sum", (x) => save("chartAgg", x)))] : [],
      field(L("\u6392\u5E8F\u65B9\u5F0F", "Sort"), select([["default", L("\u9ED8\u8BA4\u987A\u5E8F", "Default")], ["value_desc", L("\u6309\u6570\u503C\u964D\u5E8F", "Value desc")], ["value_asc", L("\u6309\u6570\u503C\u5347\u5E8F", "Value asc")], ["label_asc", L("\u6309\u540D\u79F0", "Label A\u2013Z")]], v.chartSort || "default", (x) => viewChange(ctx, () => {
        if (x === "default") delete v.chartSort;
        else v.chartSort = x;
      })))
    );
  }
  if (!ctx.p.database && !ctx.expanded) options.push(toggle(L("\u663E\u793A\u6570\u636E\u5E93\u6807\u9898", "Show database title"), !b.hideTitle, (x) => viewChange(ctx, () => b.hideTitle = !x)));
  return options;
}
function layoutsMenu(ctx, target, adding = false) {
  const r = pos(target), { v, b, db } = ctx;
  const choose = (kind) => {
    if (adding) {
      let name = layoutName(kind);
      for (let i = 2; b.views.some((v2) => v2.name === name); i++) name = layoutName(kind) + " " + i;
      viewChange(ctx, () => {
        const next = S.configureView(db, kind, name);
        b.views.push(next);
        pref.views[b.id] = next.id;
        preferences();
      });
    } else {
      viewChange(ctx, () => {
        const config = S.configureView(db, kind);
        if (!v.group && config.group) v.group = config.group;
        if (!v.date && config.date) v.date = config.date;
        if (kind === "chart") {
          if (!v.chart && config.chart) v.chart = config.chart;
          if (v.chartValue === void 0 && config.chartValue) v.chartValue = config.chartValue;
        }
        v.layout = kind;
      });
    }
  };
  pop(r, [
    head(adding ? L("\u6DFB\u52A0\u89C6\u56FE", "New view") : L("\u5E03\u5C40", "Layout"), adding ? null : () => settings(ctx, r)),
    div("layout-choices", Object.keys(layouts).map((k) => btn(k, layoutName(k), () => {
      dismiss();
      choose(k);
    }, "layout-choice " + (!adding && v.layout === k ? "selected" : ""), "", 23))),
    !adding ? [line(), layoutOptions(ctx)] : null
  ], { width: 309, sheet: true, align: "right" });
}
function copyLink(ctx) {
  const { b, v, p } = ctx;
  copyText(pageURL(p, { block: b.id, view: v.id }));
}
const viewGlyphs = [...Object.keys(layouts), "star", "clock", "page", "checkSquare", "folder", "flag", "book", "archive", "heart", "sparkles", "person", "pin"];
const viewIcon = (v) => viewGlyphs.includes(v.glyph) ? v.glyph : v.layout;
const viewTip = (v) => v.description ? v.name + " \xB7 " + v.description.replace(/\s+/g, " ") : v.name;
const tabStyle = (ctx) => pref.viewLabels?.[ctx.db.id] || "both";
const displayOptions = (ctx) => [
  ["both", L("\u56FE\u6807\u548C\u6587\u672C", "Icon and text"), "panel"],
  ["icon", L("\u4EC5\u56FE\u6807", "Icon only"), "square"],
  ["text", L("\u4EC5\u6587\u672C", "Text only"), "type"]
].map(([mode, text, ic]) => item(ic, text, () => {
  pref.viewLabels = { ...pref.viewLabels, [ctx.db.id]: mode };
  preferences();
  S.render("db:" + ctx.db.id);
}, tabStyle(ctx) === mode ? icon("check", 15) : null));
function viewIdentity(ctx) {
  const { v } = ctx, locked = ctx.configLocked;
  const original = { name: v.name, description: v.description || "", glyph: v.glyph || "" };
  let glyph = original.glyph;
  const name = input(original.name, L("\u89C6\u56FE\u540D\u79F0", "View name"), null, {
    class: "input view-name",
    readOnly: locked,
    onkeydown: (e) => {
      if (e.key === "Enter") {
        stop(e);
        dismiss();
      }
    }
  });
  const description = h("textarea", {
    class: "input view-description",
    rows: 2,
    readOnly: locked,
    "aria-label": L("\u89C6\u56FE\u63CF\u8FF0", "View description"),
    placeholder: L("\u6DFB\u52A0\u89C6\u56FE\u63CF\u8FF0\u2026", "Add view description\u2026"),
    value: original.description,
    onkeydown: (e) => {
      if (!e.isComposing && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        stop(e);
        dismiss();
      }
    }
  });
  const choices = div("view-icons");
  description.hidden = choices.hidden = true;
  const info = ib(
    "info",
    original.description ? L("\u67E5\u770B\u89C6\u56FE\u63CF\u8FF0", "View description") : L("\u6DFB\u52A0\u89C6\u56FE\u63CF\u8FF0", "Add view description"),
    () => expand(description),
    "view-info",
    16
  );
  const button = ib(viewIcon(v), L("\u66F4\u6539\u89C6\u56FE\u56FE\u6807", "Change view icon"), () => expand(choices), "view-glyph", 17);
  button.disabled = locked;
  info.hidden = locked && !original.description;
  button.setAttribute("aria-expanded", "false");
  info.setAttribute("aria-expanded", "false");
  if (original.description) info.dataset.tip = original.description;
  const row2 = div("view-identity", button, div("view-identity-field", name, info));
  const field2 = div("view-identity-group", row2, description, choices);
  function expand(el) {
    const opening = el?.hidden;
    description.hidden = !(opening && el === description);
    choices.hidden = !(opening && el === choices);
    info.setAttribute("aria-expanded", String(!description.hidden));
    button.setAttribute("aria-expanded", String(!choices.hidden));
    field2.closest(".popover")?.reposition?.();
    if (opening) {
      animateUI(el, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], 170);
      if (el === description) description.focus({ preventScroll: true });
    }
  }
  function selectIcon(id) {
    glyph = id;
    button.replaceChildren(icon(id || v.layout, 17));
    expand(null);
    button.focus({ preventScroll: true });
  }
  const names = {
    star: ["\u661F\u6807", "Star"],
    clock: ["\u65F6\u949F", "Clock"],
    page: ["\u9875\u9762", "Page"],
    checkSquare: ["\u4EFB\u52A1", "Task"],
    folder: ["\u6587\u4EF6\u5939", "Folder"],
    flag: ["\u65D7\u5E1C", "Flag"],
    book: ["\u4E66\u7C4D", "Book"],
    archive: ["\u5F52\u6863", "Archive"],
    heart: ["\u5FC3\u5F62", "Heart"],
    sparkles: ["\u95EA\u5149", "Sparkles"],
    person: ["\u4EBA\u5458", "Person"],
    pin: ["\u56FE\u9489", "Pin"]
  };
  if (!locked) for (const id of viewGlyphs) {
    const b = ib(id, L(...layouts[id] || names[id]), () => selectIcon(id), "", 17);
    b.dataset.glyph = id;
    choices.append(b);
  }
  if (!locked) choices.append(btn("undo", L("\u6062\u590D\u9ED8\u8BA4\u56FE\u6807", "Reset icon"), () => selectIcon(""), "btn small subtle", "", 14));
  function save(reason) {
    if (locked || reason === "escape" || !ctx.b.views.includes(v)) return;
    const update = {};
    if (name.value !== original.name && name.value.trim() && name.value.trim() !== v.name) update.name = name.value.trim();
    if (description.value !== original.description) update.description = description.value.trim();
    if (glyph !== original.glyph) update.glyph = glyph;
    if (!Object.keys(update).length) return;
    const live = currentView(ctx);
    if (!live.root.isConnected || live.configLocked || live.v !== v || live.p !== S.doc.pages[live.p.id]) return;
    viewChange(live, () => {
      for (const [key, value] of Object.entries(update)) {
        if (value) v[key] = value;
        else delete v[key];
      }
    });
  }
  return { field: field2, save, focus: !locked && !matchMedia("(max-width:680px), (pointer:coarse)").matches ? name : null };
}
function viewOptions(ctx, target) {
  const r = pos(target), { p, b, v, db } = ctx;
  pop(r, [
    item("settings", L("\u7F16\u8F91\u89C6\u56FE", "Edit view"), () => settings(ctx, r)),
    submenu("eye", L("\u663E\u793A\u65B9\u5F0F", "Display as"), () => displayOptions(ctx)),
    !ctx.configLocked ? [
      item("pen", L("\u91CD\u547D\u540D", "Rename"), () => promptText(L("\u89C6\u56FE\u540D\u79F0", "View name"), v.name, (name) => {
        if (name.trim()) viewChange(ctx, () => v.name = name.trim());
      })),
      item("duplicate", L("\u590D\u5236\u89C6\u56FE", "Duplicate view"), () => {
        viewChange(ctx, () => {
          const other = { ...clone(v), id: uid(), name: v.name + L(" \u526F\u672C", " copy") };
          b.views.splice(b.views.indexOf(v) + 1, 0, other);
          pref.views[b.id] = other.id;
          preferences();
        });
      })
    ] : null,
    item("link", L("\u590D\u5236\u89C6\u56FE\u94FE\u63A5", "Copy link to view"), () => copyLink(ctx)),
    S.team && !S.team.public ? S.team.pinViewItem(p, b, v) : null,
    item("download", L("\u5BFC\u51FA\u89C6\u56FE\u4E3A CSV", "Export view as CSV"), () => S.exportCSV(ctx)),
    !ctx.configLocked && b.views.length > 1 ? [line(), item("trash", L("\u5220\u9664\u89C6\u56FE", "Delete view"), () => confirmAction(
      L("\u5220\u9664\u89C6\u56FE\uFF1F", "Delete view?"),
      L("\u8BB0\u5F55\u4F1A\u4FDD\u7559\u5728\u5176\u4ED6\u89C6\u56FE\u4E2D\u3002", "Records will stay available in other views."),
      () => viewChange(ctx, () => {
        b.views = b.views.filter((x) => x.id !== v.id);
        pref.views[b.id] = b.views[0].id;
        preferences();
      }),
      L("\u5220\u9664", "Delete"),
      true
    ), null, "danger")] : null
  ], { width: 220, sheet: true });
}
function subitems(ctx, r) {
  const { db, v } = ctx;
  const nested = ["table", "list"].includes(v.layout);
  const options = [
    ...nested ? [["nested", L("\u6298\u53E0\u5D4C\u5957", "Nested in toggle")]] : [],
    ["flat", L("\u5E73\u94FA\u6240\u6709\u9879\u76EE", "Flattened list")],
    ["parents", L("\u4EC5\u7236\u9879\u76EE", "Parent items only")],
    ["children", L("\u4EC5\u5B50\u9879\u76EE", "Sub-items only")]
  ];
  const current = v.subitems || "nested";
  pop(
    r,
    [
      head(L("\u5B50\u9879\u76EE", "Sub-items"), () => settings(ctx, r)),
      label(L("\u5728\u6B64\u89C6\u56FE\u4E2D\u663E\u793A", "Show in this view")),
      options.map(([id, text]) => item(
        "list",
        text,
        () => viewChange(ctx, () => {
          db.subitems = true;
          v.subitems = id;
        }),
        db.subitems && id === (!nested && current === "nested" ? "flat" : current) ? icon("check", 15) : null
      )),
      line(),
      note(L("\u70B9\u51FB\u884C\u9996\u516D\u70B9\u6DFB\u52A0\u5B50\u9879\u76EE\u3002\u6309\u4F4F Alt \u62D6\u52A8\u8BB0\u5F55\u5230\u7236\u9879\u76EE\u4E5F\u80FD\u5EFA\u7ACB\u5C42\u7EA7\u3002\u7236\u9879\u76EE\u8FDB\u5165\u56DE\u6536\u7AD9\u65F6\uFF0C\u5B50\u9879\u76EE\u4F1A\u4E00\u8D77\u9690\u85CF\u3002", "Use row options or Alt-drag a record onto its parent. Trashing a parent hides its sub-items."))
    ],
    { width: 280, align: "right" }
  );
}
function viewItem(symbol, text, run, value) {
  const after = span("view-option-meta", value !== void 0 && value !== "" ? span("truncate", String(value)) : null, icon("right", 14));
  return item(symbol, text, run, after);
}
function openSource(ctx) {
  const { db, p, b } = currentView(ctx);
  const source = sourceBlock(S.doc, db);
  dismiss();
  if (source) return S.navigate(S.doc.pages[db.page], { block: source.id });
  if (S.expanded?.id !== b.id) S.expandDB(p, b);
}
function sourceMenu(ctx, r) {
  const { db, b } = ctx, p = S.doc.pages[db.page];
  const links = [];
  for (const page of Object.values(S.doc.pages)) {
    if (page.template || trashed(S.doc, page)) continue;
    for (const entry of page.blocks) if (entry.type === "database" && entry.db === db.id && entry.linked) {
      links.push(item("arrowUpRight", title(page), () => S.navigate(page, { block: entry.id }), entry.id === b.id ? icon("check", 15) : null));
    }
  }
  const name = db.title || title(p);
  pop(r, [
    head(L("\u7BA1\u7406\u6570\u636E\u6E90", "Manage data sources"), () => settings(ctx, r)),
    label(L("\u6570\u636E\u6E90", "Data source")),
    item("database", name, () => openSource(ctx), icon("arrowUpRight", 14)),
    !ctx.configLocked ? viewItem("list", L("\u7F16\u8F91\u5C5E\u6027", "Edit properties"), () => properties(ctx, r, "edit")) : null,
    S.store.private ? item("id", L("\u590D\u5236\u6570\u636E\u5E93 ID", "Copy database ID"), () => copyText(db.id)) : null,
    links.length ? [line(), label(L("\u94FE\u63A5\u7684\u6570\u636E\u5E93", "Linked databases")), div("menu-scroll", links)] : null
  ], { width: 286, align: "right", sheet: true });
}
function extraSettings(ctx, r) {
  const { b, v } = ctx;
  pop(r, [
    head(L("\u66F4\u591A\u8BBE\u7F6E", "More settings"), () => settings(ctx, r)),
    !ctx.configLocked ? [
      item("plus", L("\u6DFB\u52A0\u89C6\u56FE", "Add view"), () => layoutsMenu(ctx, r, true)),
      viewItem(viewIcon(v), L("\u5F53\u524D\u89C6\u56FE\u9009\u9879", "Current view options"), () => viewOptions(ctx, r), v.name),
      !ctx.p.database && !ctx.expanded ? toggle(L("\u663E\u793A\u6570\u636E\u5E93\u6807\u9898", "Show database title"), !b.hideTitle, (x) => {
        dismiss();
        viewChange(ctx, () => b.hideTitle = !x);
      }, "type") : null,
      toggle(L("\u663E\u793A\u7B5B\u9009\u548C\u6392\u5E8F\u680F", "Show filter and sort bar"), v.showRules, (value) => {
        S.showFilters.delete(filterKey(ctx));
        viewChange(ctx, () => v.showRules = value);
      }, "filter"),
      viewItem("list", L("\u5B50\u9879\u76EE", "Sub-items"), () => subitems(ctx, r))
    ] : null,
    S.team?.ai?.databaseItems?.(ctx),
    line(),
    !ctx.configLocked ? item("upload", L("\u5408\u5E76 CSV", "Merge with CSV"), () => S.mergeCSV(ctx)) : null,
    item("download", L("\u5BFC\u51FA CSV", "Export CSV"), () => S.exportCSV(ctx))
  ], { width: 286, sheet: true, align: "right" });
}
const toolsFor = (ctx) => S.team?.ai?.databaseTools?.(ctx) || {};
function automationMenu(ctx, target, back) {
  const r = pos(target), tools = toolsFor(ctx);
  if (!tools.automation) return;
  pop(r, [head(L("\u81EA\u52A8\u5316", "Automations"), back), tools.automation()], { width: 286, align: "right", sheet: true, cls: "db-automations" });
}
function fillMenu(ctx, target, back) {
  const r = pos(target), tools = toolsFor(ctx);
  if (!tools.fill) return;
  const q = input("", L("\u641C\u7D22\u5C5E\u6027\u2026", "Search properties\u2026"), draw);
  const list = div("menu-scroll");
  function draw() {
    const filtered = tools.columns.filter((c) => c.name.toLowerCase().includes(q.value.trim().toLowerCase()));
    list.replaceChildren(...filtered.map((c) => viewItem(typeIcon(c), c.name, () => tools.fill(c), typeName(c.type))));
    if (!filtered.length) list.append(note(L("\u6CA1\u6709\u5339\u914D\u7684\u5C5E\u6027", "No matching properties")));
  }
  draw();
  pop(r, [head(L("AI \u81EA\u52A8\u586B\u5145", "AI Autofill"), back), div("pad", q), list], { width: 286, align: "right", sheet: true, cls: "db-autofill" });
}
function settings(ctx, target) {
  ctx = currentView(ctx);
  const r = pos(target), { b, v, db } = ctx, source = sourceBlock(S.doc, db);
  const page = S.doc.pages[db.page];
  const identity = viewIdentity(ctx), effective = filteredView(ctx), tools = toolsFor(ctx);
  const back = () => settings(ctx, r);
  const linked = b.linked && page && (source || !ctx.expanded);
  const origin = item(
    "source",
    L("\u6765\u6E90", "Source"),
    () => {
      if (linked) openSource(ctx);
    },
    span("meta truncate", db.title || title(page)),
    "view-source"
  );
  origin.disabled = !linked;
  const chartKindLabels = { bar: L("\u6761\u5F62\u56FE", "Horizontal bar"), column: L("\u67F1\u72B6\u56FE", "Vertical bar"), line: L("\u6298\u7EBF\u56FE", "Line"), donut: L("\u73AF\u5F62\u56FE", "Donut") };
  const chartTypeMenu = () => {
    const cur = v.chart || "bar";
    pop(r, [
      head(L("\u56FE\u8868\u7C7B\u578B", "Chart type"), back),
      ...[["column", L("\u67F1\u72B6\u56FE", "Vertical bar")], ["bar", L("\u6761\u5F62\u56FE", "Horizontal bar")], ["line", L("\u6298\u7EBF\u56FE", "Line")], ["donut", L("\u73AF\u5F62\u56FE", "Donut")]].map(([id, txt]) => item("chart", txt, () => {
        viewChange(ctx, () => {
          v.chart = id;
        });
        back();
      }, cur === id ? icon("check", 15) : null))
    ], { width: 252, align: "right", sheet: true });
  };
  const chartMeasureMenu = () => {
    const numeric = db.columns.filter((c) => ["number", "formula", "rollup"].includes(c.type));
    const curAgg = v.chartAgg || "sum";
    const aggLabels = { sum: L("\u6C42\u548C", "Sum"), avg: L("\u5E73\u5747\u503C", "Average"), median: L("\u4E2D\u4F4D\u6570", "Median"), min: L("\u6700\u5C0F\u503C", "Min"), max: L("\u6700\u5927\u503C", "Max") };
    pop(r, [
      head(L("\u7EDF\u8BA1\u503C", "Measure"), back),
      item("hash", L("\u8BB0\u5F55\u6570", "Count"), () => {
        viewChange(ctx, () => {
          v.chartValue = "";
          delete v.chartAgg;
        });
        back();
      }, !v.chartValue ? icon("check", 15) : null),
      ...numeric.map((c) => item("hash", (aggLabels[curAgg] || aggLabels.sum) + " \xB7 " + c.name, () => {
        viewChange(ctx, () => {
          v.chartValue = c.id;
          if (!v.chartAgg) v.chartAgg = "sum";
        });
        back();
      }, v.chartValue === c.id ? icon("check", 15) : null)),
      ...v.chartValue ? [
        line(),
        label(L("\u805A\u5408\u65B9\u5F0F", "Aggregation")),
        ...Object.entries(aggLabels).map(([id, txt]) => item("sigma", txt, () => {
          viewChange(ctx, () => {
            v.chartAgg = id;
          });
          back();
        }, curAgg === id ? icon("check", 15) : null))
      ] : [],
      line(),
      item("plus", L("\u65B0\u5EFA\u6570\u503C\u5217", "New number property"), () => {
        let name = L("\u6570\u503C", "Value");
        for (let i = 2; db.columns.some((c) => c.name === name); i++) name = L("\u6570\u503C ", "Value ") + i;
        viewChange(ctx, () => {
          const created = col("number", name);
          db.columns.push(created);
          v.chartValue = created.id;
          v.chartAgg = "sum";
        });
        toast(L("\u5DF2\u65B0\u5EFA\u6570\u503C\u5217\u5E76\u8BBE\u4E3A\u7EDF\u8BA1\u503C", "Added number property for chart"));
        back();
      })
    ], { width: 262, align: "right", sheet: true });
  };
  const controls = !ctx.configLocked ? [
    viewItem(v.layout, L("\u5E03\u5C40", "Layout"), () => layoutsMenu(ctx, r), layoutName(v.layout)),
    ...v.layout === "chart" ? [
      viewItem("chart", L("\u56FE\u8868\u7C7B\u578B", "Chart type"), chartTypeMenu, chartKindLabels[v.chart || "bar"] || chartKindLabels.bar),
      viewItem("hash", L("\u7EDF\u8BA1\u503C", "Measure"), chartMeasureMenu, column(db, v.chartValue)?.name || L("\u8BB0\u5F55\u6570", "Count"))
    ] : [],
    viewItem("eye", L("\u5C5E\u6027\u662F\u5426\u53EF\u89C1", "Property visibility"), () => properties(ctx, r), visibleCols(db, v).length),
    viewItem("filter", L("\u7B5B\u9009", "Filter"), () => filters(ctx, r), effective.filters.length || ""),
    viewItem("sort", L("\u6392\u5E8F", "Sort"), () => sorts(ctx, r), effective.sorts.length || ""),
    viewItem("group", L("\u5206\u7EC4", "Group"), () => groups(ctx, r), column(db, v.group)?.name),
    viewItem("paint", L("\u6761\u4EF6\u989C\u8272", "Conditional color"), () => filters(ctx, r, null, "colors"), v.colors?.length || "")
  ] : null;
  const panel = pop(r, [
    label(L("\u67E5\u770B\u8BBE\u7F6E", "View settings")),
    identity.field,
    controls,
    item("link", L("\u62F7\u8D1D\u89C6\u56FE\u94FE\u63A5", "Copy link to view"), () => copyLink(ctx)),
    line(),
    label(L("\u6570\u636E\u6E90\u8BBE\u7F6E", "Data source settings")),
    origin,
    !ctx.configLocked ? viewItem("list", L("\u7F16\u8F91\u5C5E\u6027", "Edit properties"), () => properties(ctx, r, "edit")) : null,
    tools.automation ? viewItem("bolt", L("\u81EA\u52A8\u5316", "Automations"), () => automationMenu(currentView(ctx), r, back)) : null,
    tools.fill ? viewItem("autofill", L("AI \u81EA\u52A8\u586B\u5145", "AI Autofill"), () => fillMenu(currentView(ctx), r, back)) : null,
    viewItem("more", L("\u66F4\u591A\u8BBE\u7F6E", "More settings"), () => extraSettings(currentView(ctx), r)),
    line(),
    viewItem("database", L("\u7BA1\u7406\u6570\u636E\u6E90", "Manage data sources"), () => sourceMenu(currentView(ctx), r)),
    canLock(ctx) ? toggle(L("\u9501\u5B9A\u6570\u636E\u5E93", "Lock database"), db.locked, (x) => {
      dismiss();
      viewChange(ctx, () => db.locked = x);
    }, db.locked ? "lock" : "unlock") : null
  ], { width: 282, sheet: true, align: "right", cls: "view-settings-pop", alignRow: $(".view-identity", identity.field), focus: identity.focus, close: identity.save });
  panel.setAttribute("aria-label", L("\u89C6\u56FE\u8BBE\u7F6E", "View settings"));
}
function canLock(ctx) {
  const { db, locked } = ctx;
  if (locked || S.doc.pages[db.page]?.locked) return false;
  if (!S.team) return true;
  return !S.team.public && (S.team.info.dbRoles[db.id] ?? 5) >= 4 && !S.team.info.schemaLocked[db.id];
}
function newOptions(ctx, target) {
  const { db } = ctx, r = pos(target);
  const templates = db.templates.map((id) => S.doc.pages[id]).filter((p) => p && !p.trash);
  const more = (p, t) => pop(t, [
    item("pen", L("\u7F16\u8F91\u6A21\u677F", "Edit template"), () => ctx.open(p)),
    item("check", db.default === p.id ? L("\u53D6\u6D88\u9ED8\u8BA4", "Remove default") : L("\u8BBE\u4E3A\u9ED8\u8BA4", "Set as default"), () => viewChange(ctx, () => db.default = db.default === p.id ? "" : p.id)),
    item("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => viewChange(ctx, () => copyPage(S.doc, p, { title: title(p) + L(" \u526F\u672C", " copy") }))),
    item("trash", L("\u5220\u9664\u6A21\u677F", "Delete template"), () => viewChange(ctx, () => {
      trashPage(S.doc, p);
      if (db.default === p.id) db.default = "";
    }), null, "danger")
  ], { width: 200, align: "right" });
  pop(r, [
    label(L("\u65B0\u5EFA\u8BB0\u5F55", "New page")),
    item("blank", L("\u7A7A\u767D\u9875\u9762", "Empty page"), () => ctx.add({ template: null })),
    line(),
    label(L("\u6A21\u677F", "Templates")),
    templates.map((p) => div(
      "option-line",
      item("page", title(p), () => ctx.add({ template: p }), p.id === db.default ? L("\u9ED8\u8BA4", "Default") : null),
      !ctx.configLocked ? ib("more", L("\u6A21\u677F\u9009\u9879", "Template options"), (e, t) => more(p, t), "tiny", 16) : null
    )),
    !ctx.configLocked ? item("plus", L("\u65B0\u5EFA\u6A21\u677F", "New template"), () => {
      let p;
      viewChange(ctx, () => p = row(S.doc, db, "", {}, { template: true }));
      ctx.open(p, { focus: true });
    }) : null
  ], { width: 265, sheet: true, align: "right" });
}
function selectView(ctx, view) {
  pref.views[ctx.b.id] = view.id;
  preferences();
  S.cell = null;
  S.rows.delete(ctx.b.id);
  S.render("db:" + ctx.db.id);
}
function mobileViews(ctx, target) {
  const { b, v, p } = ctx, r = pos(target);
  pop(r, [
    label(L("\u5207\u6362\u89C6\u56FE", "Switch view")),
    b.views.map((view) => item(viewIcon(view), view.name, () => {
      if (view.id !== v.id) selectView(ctx, view);
    }, view.id === v.id ? icon("check", 18) : null)),
    !ctx.configLocked ? item("plus", L("\u6DFB\u52A0\u89C6\u56FE", "Add view"), () => layoutsMenu(ctx, r, true)) : null,
    line(),
    item("more", L("\u5F53\u524D\u89C6\u56FE\u9009\u9879", "Current view options"), () => viewOptions(ctx, r)),
    !p.database ? item(ctx.expanded ? "minimize" : "maximize", ctx.expanded ? L("\u8FD4\u56DE\u9875\u9762", "Back to page") : L("\u5C55\u5F00\u4E3A\u6574\u9875", "Expand as full page"), () => S.expandDB(p, b)) : null
  ], { width: 268, sheet: true });
}
function toolbar(ctx, inlineTitle = null) {
  const { p, b, v, db } = ctx;
  const tabs = div("db-tabs");
  const style = tabStyle(ctx);
  if (!inlineTitle) for (const view of b.views) {
    const changeView = () => selectView(ctx, view);
    const t = btn(
      style === "text" ? null : viewIcon(view),
      style === "icon" ? null : view.name,
      (e, t2) => view.id === v.id ? viewOptions(ctx, t2) : changeView(),
      "view-tab" + (view.id === v.id ? " active" : "") + (style === "icon" ? " icon-only" : ""),
      viewTip(view),
      16
    );
    t.setAttribute("aria-label", view.name);
    if (view.description) t.setAttribute("aria-description", view.description);
    t.dataset.view = view.id;
    t.dataset.menuAction = "view:" + view.id;
    t.setAttribute("role", "tab");
    t.setAttribute("aria-selected", view.id === v.id);
    t.oncontextmenu = (e) => {
      stop(e);
      if (view.id !== v.id) changeView();
      viewOptions({ ...ctx, v: view }, e);
    };
    if (!ctx.configLocked) {
      t.draggable = true;
      t.ondragstart = (e) => {
        S.drag = { type: "view", id: b.id, view };
        e.stopPropagation();
        e.dataTransfer.setData("text/plain", view.name);
      };
      t.ondragend = () => S.drag = null;
      t.ondragover = (e) => {
        if (S.drag?.type === "view" && S.drag.id === b.id) {
          stop(e);
          t.classList.add("drop-over");
        }
      };
      t.ondragleave = () => t.classList.remove("drop-over");
      t.ondrop = (e) => {
        const d = S.drag;
        if (d?.type !== "view" || d.id !== b.id) return;
        stop(e);
        S.drag = null;
        t.classList.remove("drop-over");
        viewChange(ctx, () => moveTo(b.views, d.view, view, e.clientX > pos(t).left + pos(t).width / 2));
      };
    }
    tabs.append(t);
  }
  if (!ctx.configLocked) {
    const add = ib("plus", L("\u6DFB\u52A0\u89C6\u56FE", "Add view"), (e, t) => layoutsMenu(ctx, t, true), "add-view", 17);
    if (inlineTitle) inlineTitle.insertBefore(add, $(".db-name-more", inlineTitle));
    else tabs.append(add);
  }
  const actions = div("db-actions");
  const search = ib("search", L("\u641C\u7D22", "Search"), () => {
    S.query[b.id] = "";
    S.render("db:" + db.id);
    queueMicrotask(() => $('.database[data-block="' + b.id + '"] .db-search input')?.focus());
  }, "search-action");
  if (S.query[b.id] != null) {
    const close = () => {
      searchSessionFor(b.id).cancel();
      delete S.query[b.id];
      S.render("db:" + db.id);
    };
    const field2 = input(S.query[b.id], L("\u641C\u7D22\u2026", "Search\u2026"), (txt) => {
      S.query[b.id] = txt;
      const session = searchSessionFor(b.id);
      const delay = ctx.db.order.length > 2e3 ? 85 : 20;
      session.runDebounced(delay, (token) => {
        if (!session.isCurrent(token)) return;
        const live = S.context?.(b.id) || ctx;
        if (live.root?.isConnected) S.redrawRows(live);
      });
    }, { onkeydown: (e) => {
      if (e.key === "Escape") {
        stop(e);
        close();
      }
    }, class: "plain-input" });
    actions.append(div("db-search", icon("search", 16), field2, ib("x", L("\u5173\u95ED\u641C\u7D22", "Close search"), close, "tiny", 14)));
  }
  if (!ctx.configLocked) {
    append(
      actions,
      ib("filter", L("\u7B5B\u9009", "Filter"), (e, t) => toggleFilters(ctx, t), "filter-action", 17),
      ib("sort", L("\u6392\u5E8F", "Sort"), (e, t) => sorts(ctx, t), "sort-action" + (v.sorts.length ? " blue" : ""), 17)
    );
  }
  const tools = toolsFor(ctx);
  if (tools.automation) actions.append(ib("bolt", L("\u81EA\u52A8\u5316", "Automations"), (e, t) => automationMenu(ctx, t), "automation-action", 17));
  if (tools.fill) actions.append(ib("autofill", L("AI \u81EA\u52A8\u586B\u5145", "AI Autofill"), (e, t) => fillMenu(ctx, t), "autofill-action", 17));
  if (S.query[b.id] == null) actions.append(search);
  if (!p.database) actions.append(ib(ctx.expanded ? "minimize" : "maximize", ctx.expanded ? L("\u8FD4\u56DE\u9875\u9762", "Back to page") : L("\u5C55\u5F00\u4E3A\u6574\u9875", "Expand as full page"), () => S.expandDB(p, b), "expand-action", 17));
  actions.append(ib(ctx.configLocked ? "lock" : "settings", L("\u89C6\u56FE\u8BBE\u7F6E", "View settings"), (e, t) => settings(ctx, t), "view-settings", 18));
  if (!ctx.locked && v.layout !== "form") {
    actions.append(div("new-split", btn("plus", L("\u65B0\u5EFA", "New"), () => ctx.add(), "new-record"), ib("down", L("\u66F4\u591A\u65B0\u5EFA\u9009\u9879", "More add options"), (e, t) => newOptions(ctx, t), "new-arrow", 15)));
  }
  const picker = btn(viewIcon(v), v.name, (e, t) => mobileViews(ctx, t), "mobile-view");
  picker.append(icon("down", 15));
  picker.setAttribute("aria-haspopup", "dialog");
  picker.setAttribute("aria-label", L("\u5207\u6362\u89C6\u56FE\uFF0C\u5F53\u524D\u4E3A", "Switch view, current view ") + v.name);
  const row2 = div("toolbar", inlineTitle || [tabs, picker], actions);
  const bar = div("db-toolbar", row2);
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", L("\u89C6\u56FE", "View") + " \xB7 " + v.name);
  if (v.description) bar.setAttribute("aria-description", v.description);
  const gear = $(".view-settings", bar);
  if (inlineTitle && gear) gear.dataset.tip = L("\u89C6\u56FE\u8BBE\u7F6E", "View settings") + " \xB7 " + viewTip(v);
  for (const role of ["view-settings", "automation-action", "autofill-action", "add-view", "new-arrow", "mobile-view", "sort-action", "filter-action"]) {
    const action = $("." + role, bar);
    if (action) action.dataset.menuAction = role;
  }
  renderRules(ctx, bar);
  if (!inlineTitle) queueMicrotask(() => {
    const active = $(".active", tabs);
    if (active && (active.offsetLeft < tabs.scrollLeft || active.offsetLeft + active.offsetWidth > tabs.scrollLeft + tabs.clientWidth)) tabs.scrollLeft = Math.max(0, active.offsetLeft - 5);
  });
  return bar;
}
function setupViews() {
  Object.assign(S, { filters, sorts, applySorts: (ctx, sorts2) => applyRules(ctx, { sorts: sorts2 }), groups, properties, viewSettings: settings, addView: (ctx, t) => layoutsMenu(ctx, t, true) });
}
export {filters, newOptions, openSource, settings, setupViews, sorts, toolbar}
