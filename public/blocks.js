// Auto-generated from web/blocks.ts by ops/web-build.ts. Do not edit directly.
import {S, change, title, undo} from './state.js'
import {block, blockTrees, blockRemoval, normalizeColumnGroups, trashPage, trashDatabase, clamp} from './model.js'
import {$, $$, div, span, btn, ib, stop, toast, hasPop, isModal, L, copyText, confirmAction, pop} from './ui.js'
import {colorList} from './rich.js'
import {toMarkdown} from './transfer.js'
let current = null;
const active = () => current && S.doc.pages[current.page];
const node = (p, b) => $('[data-doc="' + p.id + '"] .block[data-bid="' + b.id + '"]');
function selection(p) {
  if (current.ids) return p.blocks.filter((b2) => current.ids.has(b2.id));
  const a = p.blocks.findIndex((b2) => current.start === b2.id), b = p.blocks.findIndex((b2) => current.end === b2.id);
  return a < 0 || b < 0 ? [] : p.blocks.slice(Math.min(a, b), Math.max(a, b) + 1);
}
function announce() {
  document.querySelector('[data-pane="chat"]')?.dispatchEvent(new Event("bl:selection"));
}
function snapshot() {
  const p = active();
  if (!p) return null;
  const ids = selection(p).map((b) => b.id);
  return ids.length ? { page: p.id, ids } : null;
}
function release(silent = false) {
  const selected = !!current;
  current = null;
  $$(".block-picked").forEach((el) => el.classList.remove("block-picked"));
  $(".block-toolbar")?.remove();
  if (selected && silent !== true) announce();
}
function markdown(p, items) {
  return toMarkdown({ ...p, title: "", db: null, blocks: items }).split("\n").slice(2).join("\n");
}
function removeBlocks(p, roots, focus = false) {
  if (!roots.length || p.locked || p.database) return;
  const plan = blockRemoval(S.doc, p, roots);
  const { items, children: pages, detached, sources: dbs } = plan;
  if (!items.length) return;
  if (S.team && (pages.some((page) => S.team.role(page) < 5) || detached.some((page) => !S.team.info.canCreate || S.team.role(page) < 5))) {
    release();
    return toast(L("\u9700\u8981\u5B50\u9875\u9762\u7684\u5B8C\u5168\u8BBF\u95EE\u6743\u9650\u624D\u80FD\u79FB\u9664\u6B64\u9875\u9762\u5757", "Full access to the subpage is required to remove this page block"));
  }
  const chosen = new Set(items);
  const run2 = () => {
    const live = blockRemoval(S.doc, p, roots);
    if (S.doc.pages[p.id] !== p || p.locked || Object.keys(plan).some((k) => live[k].length !== plan[k].length || live[k].some((b, i) => b !== plan[k][i]))) {
      release();
      return toast(L("\u9875\u9762\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9", "The page changed. Select the blocks again."));
    }
    release();
    const index = p.blocks.indexOf(items[0]);
    change(title(p), () => {
      for (const page of pages) {
        page.removedAt = index;
        trashPage(S.doc, page);
      }
      for (const page of detached) page.parent = null;
      for (const b of dbs) trashDatabase(S.doc, p, b);
      p.blocks = p.blocks.filter((b) => !chosen.has(b));
      normalizeColumnGroups(p.blocks);
      if (!p.blocks.length) p.blocks.push(block());
    }, true, p);
    const prev = p.blocks[Math.max(0, index - 1)];
    if (focus && prev && !prev.html) S.focusBlock(p, prev);
    toast(detached.length && !pages.length && !dbs.length ? L("\u5DF2\u79FB\u9664\u9875\u9762\u5757\uFF0C\u4ECD\u88AB\u5F15\u7528\u7684\u5B50\u9875\u9762\u5DF2\u79FB\u5230\u9876\u5C42\u4FDD\u7559", "Page block removed; referenced subpages moved to top level") : L("\u5185\u5BB9\u5757\u5DF2\u5220\u9664", "Blocks removed"), L("\u64A4\u9500", "Undo"), () => undo());
  };
  if (!pages.length && !dbs.length) return run2();
  const detail = [
    pages.length && L(pages.length + " \u4E2A\u5B50\u9875\u9762", pages.length + " subpages"),
    dbs.length && L(dbs.length + " \u4E2A\u6570\u636E\u5E93\u53CA\u5176\u8BB0\u5F55", dbs.length + " databases and their records")
  ].filter(Boolean).join(L("\u3001", " and "));
  confirmAction(
    L("\u5220\u9664\u6240\u9009\u5185\u5BB9\uFF1F", "Remove selected blocks?"),
    L(
      detail + "\u5C06\u79FB\u5230\u56DE\u6536\u7AD9\u3002\u4ECD\u88AB\u5F15\u7528\u7684\u9875\u9762\u548C\u6570\u636E\u5E93\u4F1A\u4FDD\u7559" + (detached.length ? "\uFF0C\u5B50\u9875\u9762\u5C06\u79FB\u51FA\u5F53\u524D\u7236\u9875\u3002" : "\u3002"),
      detail + " will move to Trash. Referenced pages and databases will be kept" + (detached.length ? " (subpages will be moved to top level)." : ".")
    ),
    run2,
    L("\u79FB\u5230\u56DE\u6536\u7AD9", "Move to trash"),
    true
  );
}
function run(p, items, command) {
  if (!items.length || p.database) return release();
  const start = p.blocks.indexOf(items[0]), last = p.blocks.indexOf(items.at(-1));
  if (start < 0 || last < 0) return release();
  if (command === "copy") {
    copyText(markdown(p, items));
    return;
  }
  if (p.locked) return;
  if (command === "delete") return removeBlocks(p, items);
  const chosen = new Set(items);
  release();
  let after;
  change(title(p), () => {
    if (command === "duplicate") {
      const many = S.cloneBlocks(p, items);
      p.blocks.splice(last + 1, 0, ...many);
      after = [many[0], many.at(-1)];
    } else if (command === "indent" || command === "outdent") {
      const depth = items[0].depth || 0;
      const changeBy = command === "outdent" ? depth > 0 ? -1 : 0 : start && depth <= (p.blocks[start - 1].depth || 0) ? 1 : 0;
      for (const b of items) b.depth = clamp((b.depth || 0) + changeBy, 0, 8);
      after = [items[0], items.at(-1)];
    } else if (command === "up" || command === "down") {
      const direction = command === "up" ? -1 : 1;
      for (const item of direction === -1 ? items : [...items].reverse()) {
        const pos = p.blocks.indexOf(item), near = p.blocks[pos + direction];
        if (near && !chosen.has(near)) {
          p.blocks[pos] = near;
          p.blocks[pos + direction] = item;
        }
      }
      after = [items[0], items.at(-1)];
    } else if (typeof command === "function") {
      for (const b of items) command(b);
    }
  }, true, p);
  if (after) selectBlocks(p, after[0], after[1], command === "duplicate" ? null : items.map((b) => b.id));
}
function selectBlocks(p, first, last = first, ids = null) {
  if (p.database || !first || !last) return;
  release(true);
  document.activeElement?.blur?.();
  getSelection().removeAllRanges();
  $("#format").replaceChildren();
  current = { page: p.id, start: first.id, end: last.id, ids: ids && new Set(ids) };
  const items = selection(p);
  if (!items.length) return release();
  const picked = new Set(items.map((b) => b.id));
  for (const el of $$('[data-doc="' + p.id + '"] .block[data-bid]')) if (picked.has(el.dataset.bid)) el.classList.add("block-picked");
  const bar = div(
    "block-toolbar format-bar",
    span("bulk-count", items.length + L(" \u4E2A\u5185\u5BB9\u5757", " blocks")),
    S.team && !S.team.public && !S.team.info.aiBlocked[p.id] ? [
      btn("boundlessAI", "\u8BE2\u95EE AI", () => {
        const panel = $('.bl-pane[data-pane="chat"]');
        if (panel) panel.dispatchEvent(new Event("bl:ask-selection"));
        else S.team.ai.chat().catch((err) => toast(err.message));
      }, "btn small", "\u5728\u53F3\u4FA7\u8BE2\u95EE\u8FD9\u4E9B\u533A\u5757", 16),
      ib("bulb", "\u5C31\u5730\u7F16\u8F91\u6240\u9009\u6587\u5B57", () => S.team.ai.multi(p, items))
    ] : null,
    p.locked || !items.some((b) => ["text", "h1", "h2", "h3", "todo", "bullet", "number", "toggle", "quote", "callout", "code"].includes(b.type)) ? null : ib("refresh", L("\u8F6C\u6362\u4E3A", "Turn into"), (e, t) => S.convertBlocks?.(p, items, t)),
    p.locked ? null : ib("corner", L("\u79FB\u52A8\u5230", "Move to"), () => S.moveBlocks?.(p, items)),
    p.locked ? null : ib("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => run(p, items, "duplicate")),
    ib("code", L("\u590D\u5236\u4E3A Markdown", "Copy as Markdown"), () => run(p, items, "copy")),
    p.locked ? null : [
      ib("palette", L("\u989C\u8272", "Color"), (e, t) => {
        const first2 = items[0], same = items.every((b) => b.color === first2.color && !!b.bg === !!first2.bg);
        const active2 = same ? { fg: first2.bg ? "" : first2.color || "", bg: first2.bg ? first2.color || "" : "" } : void 0;
        pop(
          t,
          colorList((color, bg) => run(p, items, (b) => {
            b.color = color;
            b.bg = !!color && bg;
          }), active2),
          { width: 242, above: true, sheet: true, cls: "palette-pop" }
        );
      }),
      ib("sortUp", L("\u4E0A\u79FB", "Move up"), () => run(p, items, "up")),
      ib("sortDown", L("\u4E0B\u79FB", "Move down"), () => run(p, items, "down")),
      ib("trash", L("\u5220\u9664", "Delete"), () => run(p, items, "delete"))
    ],
    ib("x", L("\u53D6\u6D88\u9009\u62E9", "Deselect"), release)
  );
  document.body.append(bar);
  const rect = node(p, items[0])?.closest(".scroller")?.getBoundingClientRect();
  if (rect) {
    bar.style.left = rect.left + rect.width / 2 + "px";
    bar.style.maxWidth = Math.max(200, rect.width - 18) + "px";
  }
  announce();
}
function extend(p, b) {
  const first = active() === p ? p.blocks.find((x) => x.id === current.start) : null;
  selectBlocks(p, first || b, b);
}
function editSelection(e) {
  const p = active();
  if (!p || isModal() || hasPop() || e.isComposing || e.defaultPrevented || e.target.closest?.(".bl-pane,.bl-inline-writer,input,textarea,[contenteditable=true],[contenteditable=plaintext-only]")) return;
  const items = selection(p);
  if (!items.length) return release();
  const key = e.key, mod = e.ctrlKey || e.metaKey;
  if (key === "Escape") {
    stop(e);
    release();
    return;
  }
  if (key === "Enter") {
    stop(e);
    release();
    S.focusBlock(p, items[0]);
    return;
  }
  if (mod && key.toLowerCase() === "a") {
    stop(e);
    selectBlocks(p, p.blocks[0], p.blocks.at(-1));
    return;
  }
  if (mod && e.altKey && /^Digit[0-8]$/.test(e.code) && !p.locked) {
    const type = ["text", "h1", "h2", "h3", "todo", "bullet", "number", "toggle", "code"][Number(e.code.at(-1))];
    stop(e);
    S.turnBlocksType?.(p, items, type);
    return;
  }
  if (mod && key.toLowerCase() === "d") {
    stop(e);
    run(p, items, "duplicate");
    return;
  }
  if (mod && key.toLowerCase() === "z") {
    release();
    return;
  }
  if (["Delete", "Backspace"].includes(key)) {
    stop(e);
    run(p, items, "delete");
    return;
  }
  if (key === "Tab") {
    stop(e);
    run(p, items, e.shiftKey ? "outdent" : "indent");
    return;
  }
  if (["ArrowUp", "ArrowDown"].includes(key)) {
    stop(e);
    const dir = key === "ArrowDown" ? 1 : -1;
    if (mod || e.altKey) {
      run(p, items, dir === 1 ? "down" : "up");
      return;
    }
    const idx = p.blocks.findIndex((b) => b.id === current.end), next = p.blocks[idx + dir];
    if (!next) return;
    if (e.shiftKey) extend(p, next);
    else selectBlocks(p, next);
    node(p, next)?.scrollIntoView({ block: "nearest" });
  }
}
function setupSelection() {
  Object.assign(S, { selectBlocks, releaseBlocks: release, extendBlocks: extend, blockSelection: snapshot });
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".block-toolbar,#pop,#dialog,.bl-pane,.pick-layer,.bl-floating-ai,.bl-draft-stage")) return;
    const el = e.target.closest(".block");
    if (current && e.shiftKey && el && el.closest("[data-doc]")?.dataset.doc === current.page) {
      const p = active();
      stop(e);
      extend(p, p.blocks.find((b) => b.id === el.dataset.bid));
      return;
    }
    if (current) release();
    beginMarquee(e);
  }, true);
  document.addEventListener("keydown", editSelection);
  for (const event of ["copy", "cut"]) document.addEventListener(event, (e) => {
    const p = active();
    if (!p || isModal() || hasPop() || e.target.closest?.(".bl-pane,.bl-inline-writer,input,textarea,[contenteditable=true],[contenteditable=plaintext-only]")) return;
    const items = selection(p);
    if (!items.length) return;
    stop(e);
    e.clipboardData.setData("text/plain", markdown(p, blockTrees(p.blocks, items)));
    if (event === "cut" && !p.locked) run(p, items, "delete");
  });
}
function blockHits(rows, x0, y0, x1, y1) {
  const t = Math.min(y0, y1), b = Math.max(y0, y1);
  const l = Math.min(x0, x1), r = Math.max(x0, x1);
  const vertical = rows.filter((item) => item.bottom > t && item.top < b);
  const direct = vertical.filter((item) => item.right >= l && item.left <= r);
  if (direct.length || !vertical.length) return direct;
  let distance = Infinity;
  for (const item of vertical) distance = Math.min(distance, Math.max(item.left - r, l - item.right));
  return vertical.filter((item) => Math.max(item.left - r, l - item.right) <= distance + 12);
}
let cancelDrag;
function beginMarquee(e) {
  if (!e.isPrimary || e.button !== 0 || e.pointerType === "touch" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || isModal() || hasPop() || S.drag) return;
  const origin = e.target, doc = origin.closest("article[data-doc]"), scroller = doc?.closest(".scroller");
  if (!doc || !scroller || origin.closest("input,textarea,select,button:not(.page-link),a,.block-handle,.simple-table,.database,.page-header,.page-title,.cover,.starter,.row-props,.media-tools,.media-handle,video,audio,iframe,.code-head,.bl-inline-writer,.block-comment,.toc,.resize")) return;
  const p = S.doc?.pages[doc.dataset.doc];
  if (!p || p.database) return;
  const first = origin.closest(".block[data-bid]"), body = doc.querySelector(".blocks");
  if (!body || !body.children.length) return;
  const fromText = first && origin.closest(".rich,.caption,.simple-edit");
  const firstRect = first?.getBoundingClientRect();
  const pointer = e.pointerId, viewport = scroller.getBoundingClientRect(), top = viewport.top;
  const x0 = e.clientX, y0 = e.clientY, base = scroller.scrollTop;
  if (!first && y0 < body.getBoundingClientRect().top - 32) return;
  cancelDrag?.();
  const events = new AbortController(), signal = events.signal;
  let x = x0, y = y0, selected = [], rows = [], band, raf = 0, started = false, last = 0, dirty = true;
  const listen = (target, type, fn) => target.addEventListener(type, fn, { capture: true, signal });
  const localY = (sy) => sy - top + scroller.scrollTop;
  const anchor = y0 - top + base;
  function collect() {
    rows = $$(".block[data-bid]", body).flatMap((el) => {
      const r = el.getBoundingClientRect();
      return r.height && r.width ? [{ el, id: el.dataset.bid, top: localY(r.top), bottom: localY(r.bottom), left: r.left, right: r.right }] : [];
    });
    dirty = false;
  }
  function paint() {
    if (!doc.isConnected || S.doc.pages[p.id] !== p) return finish(false);
    if (dirty) collect();
    const sy = clamp(y, top, viewport.bottom), sx = clamp(x, viewport.left, viewport.right);
    const hits = blockHits(rows, x0, anchor, sx, localY(sy));
    const a = new Set(selected), b = new Set(hits);
    for (const r of selected) if (!b.has(r)) r.el.classList.remove("block-picked");
    for (const r of hits) if (!a.has(r)) r.el.classList.add("block-picked");
    selected = hits;
    const originY = clamp(anchor + top - scroller.scrollTop, top, viewport.bottom);
    Object.assign(band.style, {
      left: Math.min(x0, sx) + "px",
      top: Math.min(originY, sy) + "px",
      width: Math.max(2, Math.abs(sx - x0)) + "px",
      height: Math.max(2, Math.abs(sy - originY)) + "px"
    });
  }
  function frame(t) {
    raf = 0;
    if (signal.aborted || !started) return;
    const edge = 38;
    const speed = clamp((y - viewport.bottom + edge) / edge, 0, 1) - clamp((top + edge - y) / edge, 0, 1);
    const old = scroller.scrollTop;
    if (speed) scroller.scrollTop += speed * Math.min(32, last ? t - last : 16) * 1.15;
    last = t;
    paint();
    if (speed && scroller.scrollTop !== old && !raf && !signal.aborted) raf = requestAnimationFrame(frame);
  }
  function refresh() {
    if (started && !raf) raf = requestAnimationFrame(frame);
  }
  function move(ev) {
    if (ev.pointerId !== pointer) return;
    if (!(ev.buttons & 1)) return finish(false);
    x = ev.clientX;
    y = ev.clientY;
    if (!started) {
      if (Math.hypot(x - x0, y - y0) < 5) return;
      if (fromText) {
        const at = document.elementFromPoint(x, y)?.closest(".block[data-bid]");
        if (at === first || !at && y >= firstRect.top - 3 && y <= firstRect.bottom + 3) return;
      }
      if (!doc.isConnected || S.drag) return finish(false);
      if (doc.contains(document.activeElement)) document.activeElement.blur();
      if (signal.aborted || !doc.isConnected || S.drag) return finish(false);
      getSelection()?.removeAllRanges();
      $("#format").replaceChildren();
      band = div("block-marquee");
      band.setAttribute("aria-hidden", "true");
      document.body.append(band);
      started = true;
      doc.classList.add("block-sweeping");
      if (ev.isTrusted && doc.isConnected) try {
        doc.setPointerCapture(pointer);
      } catch {
      }
    }
    if (ev.cancelable) ev.preventDefault();
    refresh();
  }
  function finish(apply) {
    if (signal.aborted) return;
    events.abort();
    cancelDrag = null;
    cancelAnimationFrame(raf);
    if (!started) return;
    if (doc.hasPointerCapture(pointer)) doc.releasePointerCapture(pointer);
    doc.classList.remove("block-sweeping");
    band?.remove();
    band = null;
    for (const r of selected) r.el.classList.remove("block-picked");
    const guard = (ev) => {
      if (ev.detail > 0) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    };
    document.addEventListener("click", guard, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", guard, true), 80);
    if (!apply || !doc.isConnected || !selected.length || S.doc.pages[p.id] !== p) return;
    const ids = selected.map((item) => item.id);
    const byId = new Map(p.blocks.map((item) => [item.id, item]));
    const [a, b] = y < y0 ? [ids.at(-1), ids[0]] : [ids[0], ids.at(-1)];
    selectBlocks(p, byId.get(a), byId.get(b), ids);
  }
  cancelDrag = () => finish(false);
  listen(document, "pointermove", move);
  listen(document, "pointerup", (ev) => {
    if (ev.pointerId !== pointer) return;
    if (started) {
      x = ev.clientX;
      y = ev.clientY;
      paint();
    }
    finish(true);
  });
  listen(document, "pointercancel", (ev) => {
    if (ev.pointerId === pointer) finish(false);
  });
  listen(doc, "lostpointercapture", (ev) => {
    if (ev.pointerId === pointer && ev.target === doc) finish(false);
  });
  window.addEventListener("blur", cancelDrag, { signal });
  listen(window, "resize", cancelDrag);
  listen(scroller, "scroll", refresh);
  listen(doc, "dragstart", (ev) => {
    if (started || origin.closest(".page-link")) ev.preventDefault();
    else finish(false);
  });
  listen(doc, "selectstart", (ev) => {
    if (started) ev.preventDefault();
  });
  listen(window, "keydown", (ev) => {
    if (started && ev.key === "Escape") {
      stop(ev);
      finish(false);
    }
  });
}
export {blockHits, removeBlocks, selectBlocks, setupSelection}
