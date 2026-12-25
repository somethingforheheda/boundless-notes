// Auto-generated from web/simple.ts by ops/web-build.ts. Do not edit directly.
import {S, change, typing, title} from './state.js'
import {col, createDB, row, parseDelimited, delimited, clamp, colors} from './model.js'
import {$, $$, h, div, ib, item, line, toggle, pop, label, L, stop, pos, dragResize, confirmAction, copyText} from './ui.js'
import {cleanHTML, fillRich, plain, caret, textHTML, colorList} from './rich.js'
import {cellKey, rectangle, multipleCells, intersects, eachCell, spanIndex, includeSpans, mergeCells, unmergeCells, colorCells, transformAxis} from './cells.js'
import {tableEdit, touchMove} from './motion.js'
function simpleData(rows = 3, cols = 3) {
  return { cells: Array.from({ length: rows }, () => Array(cols).fill("")), widths: Array(cols).fill(Math.floor(690 / cols)), header: false, first: false };
}
function convert(p, b) {
  change(L("\u8F6C\u6362\u4E3A\u6570\u636E\u5E93", "Turn into database"), () => {
    const headers = b.header ? b.cells[0] : [];
    const cols = b.cells[0].map((x, i) => col(i ? "text" : "title", plain(headers[i]) || (i ? L("\u5217 ", "Column ") + (i + 1) : L("\u540D\u79F0", "Name")), b.widths[i]));
    const next = createDB(S.doc, p, L("\u65B0\u6570\u636E\u5E93", "New database"), cols);
    const db = S.doc.dbs[next.db];
    for (const cells of b.cells.slice(b.header ? 1 : 0)) {
      const props = {};
      cells.slice(1).forEach((v, i) => props[cols[i + 1].id] = plain(v));
      row(S.doc, db, plain(cells[0]), props);
    }
    p.blocks.splice(p.blocks.indexOf(b), 1, next);
  }, true, p);
}
function simpleTable(p, b, locked) {
  const root = div("simple-table");
  const n = b.cells[0].length, m = b.cells.length;
  const table = h("table", { class: "simple-grid" + (b.header ? " has-header" : "") + (b.first ? " has-first" : "") });
  const colgroup = h("colgroup");
  for (let i = 0; i < n; i++) colgroup.append(h("col", { style: { width: b.widths[i] + "px" } }));
  const resize = () => table.style.width = b.widths.reduce((s, n2) => s + n2, 0) + "px";
  resize();
  const spans = spanIndex(b);
  const get = (y, x) => {
    const region = spans.get(cellKey(y, x));
    return $('.simple-edit[data-coord="' + (region?.top ?? y) + "-" + (region?.left ?? x) + '"]', root);
  };
  function focus(y, x, where = "all") {
    queueMicrotask(() => caret($('.block[data-bid="' + b.id + '"] [data-coord="' + y + "-" + x + '"]'), where));
  }
  function insert(axis, index, copy = -1) {
    tableEdit(root, axis, "insert", index, copy, () => change(title(p), () => transformAxis(b, axis, "insert", index, copy), true, p));
    focus(axis === "row" ? index : 0, axis === "col" ? index : 0);
  }
  function remove(axis, index) {
    if ((axis === "row" ? m : n) === 1) return S.removeBlock(p, b);
    tableEdit(root, axis, "delete", index, -1, () => change(title(p), () => transformAxis(b, axis, "delete", index), true, p));
  }
  let selection = null, start = null, end = null;
  function clearHighlight() {
    for (const td of $$(".simple-picked", root)) td.classList.remove("simple-picked");
    selection = start = end = null;
  }
  function selectCells(y, x) {
    if (!start) start = [y, x];
    end = [y, x];
    selection = includeSpans(b, rectangle(start[0], start[1], y, x));
    getSelection()?.removeAllRanges();
    for (const td of $$("td", root)) {
      const [i, j] = td.dataset.at.split(":").map(Number);
      td.classList.toggle("simple-picked", intersects(selection, rectangle(i, j)));
    }
  }
  function selectedText(r) {
    return delimited(b.cells.slice(r.top, r.bottom + 1).map((cells) => cells.slice(r.left, r.right + 1).map(plain)), "	");
  }
  function clearText(r) {
    change(title(p), () => eachCell(r, (i, j) => b.cells[i][j] = ""), true, p);
  }
  function cellMenu(y, x, anchor) {
    if (locked) return;
    if (selection && !intersects(selection, rectangle(y, x))) clearHighlight();
    const r = selection || includeSpans(b, rectangle(y, x));
    const merged = (b.merges || []).some((span) => intersects(span, r));
    const sameSpan = spans.get(cellKey(y, x));
    const canMerge = multipleCells(r) && (!sameSpan || Object.keys(r).some((k) => r[k] !== sameSpan[k]));
    function merge() {
      let loss = false;
      eachCell(r, (i, j) => {
        if ((i !== r.top || j !== r.left) && plain(b.cells[i][j]).trim()) loss = true;
      });
      const apply = () => {
        change(title(p), () => mergeCells(b, r), true, p);
        focus(r.top, r.left, "end");
      };
      if (!loss) return apply();
      confirmAction(L("\u5408\u5E76\u5355\u5143\u683C\uFF1F", "Merge cells?"), L("\u5C06\u4FDD\u7559\u5DE6\u4E0A\u89D2\u5355\u5143\u683C\u7684\u5185\u5BB9\uFF0C\u6E05\u7A7A\u5176\u4F59\u6240\u9009\u5355\u5143\u683C\u3002\u53EF\u4EE5\u64A4\u9500\u3002", "Keep the top-left cell and clear the other selected values. You can undo this."), apply, L("\u5408\u5E76", "Merge"));
    }
    const tint = () => {
      const current = b.cellColors?.[cellKey(r.top, r.left)];
      const active = multipleCells(r) ? void 0 : { fg: current?.fg || "", bg: current?.bg || "" };
      pop(
        anchor,
        colorList((color, bg) => change(title(p), () => colorCells(b, r, color, bg), true, p), active),
        { width: 242, sheet: true, cls: "palette-pop" }
      );
    };
    pop(anchor, [
      label(r.bottom - r.top + 1 + " \xD7 " + (r.right - r.left + 1)),
      canMerge ? item("table", L("\u5408\u5E76\u5355\u5143\u683C", "Merge cells"), merge) : null,
      merged ? item("table", L("\u53D6\u6D88\u5408\u5E76", "Unmerge cells"), () => change(title(p), () => unmergeCells(b, r), true, p)) : null,
      item("palette", L("\u989C\u8272", "Color"), tint),
      item("duplicate", L("\u590D\u5236\u6240\u9009\u5185\u5BB9", "Copy selection"), () => copyText(selectedText(r))),
      item("x", L("\u6E05\u7A7A\u5185\u5BB9", "Clear contents"), () => clearText(r)),
      line(),
      item("plus", L("\u5728\u4E0B\u65B9\u63D2\u5165\u884C", "Insert row below"), () => insert("row", r.bottom + 1)),
      item("plus", L("\u5728\u53F3\u4FA7\u63D2\u5165\u5217", "Insert column right"), () => insert("col", r.right + 1))
    ], { width: 210 });
  }
  function begin(e, y, x) {
    if (locked || e.button !== 0 || e.target.closest("button,a,.simple-resize")) return;
    if (e.shiftKey && start) {
      stop(e);
      selectCells(y, x);
      return;
    }
    clearHighlight();
    start = [y, x];
    if (e.pointerType !== "mouse") return;
    const controller = new AbortController(), opts = { signal: controller.signal };
    window.addEventListener("pointermove", (ev) => {
      if (!(ev.buttons & 1)) return controller.abort();
      const dest = ev.target.closest?.("td[data-at]");
      if (!dest || !table.contains(dest)) return;
      const [i, j] = dest.dataset.at.split(":").map(Number);
      if (!selection && i === y && j === x || end && i === end[0] && j === end[1]) return;
      stop(ev);
      selectCells(i, j);
    }, opts);
    const finish = () => {
      controller.abort();
      if (selection) {
        get(y, x)?.focus({ preventScroll: true });
        getSelection()?.removeAllRanges();
      }
    };
    window.addEventListener("pointerup", finish, opts);
    window.addEventListener("pointercancel", finish, opts);
    window.addEventListener("blur", finish, opts);
  }
  root.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !root.contains(e.relatedTarget) && !e.relatedTarget.closest?.("#pop,#format,#dialog")) clearHighlight();
  });
  for (const action of ["cut", "copy"]) root.addEventListener(action, (e) => {
    if (!selection || !multipleCells(selection) || locked && action === "cut") return;
    stop(e);
    e.clipboardData.setData("text/plain", selectedText(selection));
    if (action === "cut") clearText(selection);
  });
  function tools(target) {
    pop(target, [
      toggle(L("\u6807\u9898\u884C", "Header row"), b.header, (v) => change(title(p), () => b.header = v, true, p), "table"),
      toggle(L("\u6807\u9898\u5217", "Header column"), b.first, (v) => change(title(p), () => b.first = v, true, p), "panel"),
      line(),
      item("maximize", L("\u9002\u5E94\u9875\u9762\u5BBD\u5EA6", "Fit to page width"), () => change(title(p), () => b.widths.fill(Math.max(70, Math.floor((root.clientWidth - 4) / n))), true, p)),
      item("table", L("\u8F6C\u6362\u4E3A\u6570\u636E\u5E93", "Turn into database"), () => convert(p, b)),
      item("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => S.duplicateBlock(p, b)),
      item("trash", L("\u5220\u9664\u8868\u683C", "Delete table"), () => S.removeBlock(p, b), null, "danger")
    ]);
  }
  function axisMenu(target, axis, i) {
    const row2 = axis === "row";
    pop(target, [
      item("plus", row2 ? L("\u5728\u4E0A\u65B9\u63D2\u5165", "Insert above") : L("\u5728\u5DE6\u4FA7\u63D2\u5165", "Insert left"), () => insert(axis, i)),
      item("plus", row2 ? L("\u5728\u4E0B\u65B9\u63D2\u5165", "Insert below") : L("\u5728\u53F3\u4FA7\u63D2\u5165", "Insert right"), () => insert(axis, i + 1)),
      item("duplicate", row2 ? L("\u590D\u5236\u884C", "Duplicate row") : L("\u590D\u5236\u5217", "Duplicate column"), () => insert(axis, i + 1, i)),
      line(),
      item("x", L("\u6E05\u7A7A\u5185\u5BB9", "Clear contents"), () => change(title(p), () => {
        if (row2) b.cells[i].fill("");
        else b.cells.forEach((a) => a[i] = "");
      }, true, p)),
      item("trash", row2 ? L("\u5220\u9664\u884C", "Delete row") : L("\u5220\u9664\u5217", "Delete column"), () => remove(axis, i), null, "danger")
    ], { width: 180 });
  }
  function handle(axis, i) {
    const el = ib("grip", axis === "row" ? L("\u884C\u64CD\u4F5C", "Row actions") : L("\u5217\u64CD\u4F5C", "Column actions"), (e, t) => axisMenu(t, axis, i), "simple-grip " + axis, 14);
    el.draggable = true;
    touchMove(el, root, "simple", () => S.drag = { type: "simple", id: b.id, axis, index: i }, () => S.drag = null, "td[data-at]");
    el.ondragstart = (e) => {
      e.stopPropagation();
      S.drag = { type: "simple", id: b.id, axis, index: i };
      e.dataTransfer.setData("text/plain", String(i));
    };
    el.ondragend = () => {
      S.drag = null;
    };
    return el;
  }
  function key(event, y, x, el) {
    if (event.isComposing || locked) return;
    const d = event.shiftKey ? -1 : 1, k = event.key;
    if (event.shiftKey && k === "F10") {
      stop(event);
      cellMenu(y, x, pos(el));
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && k.toLowerCase() === "a") {
      const s = getSelection();
      const full = !el.textContent || s?.rangeCount && s.toString().length >= el.textContent.length;
      if (full) {
        stop(event);
        start = [0, 0];
        selectCells(m - 1, n - 1);
        return;
      }
    }
    if (event.shiftKey && k.startsWith("Arrow")) {
      stop(event);
      if (!start) start = [y, x];
      const [i, j] = end || [y, x];
      selectCells(clamp(i + (k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0), 0, m - 1), clamp(j + (k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0), 0, n - 1));
      return;
    }
    if (selection && ["Delete", "Backspace"].includes(k)) {
      stop(event);
      clearText(selection);
      return;
    }
    if (selection && k === "Escape") {
      stop(event);
      clearHighlight();
      caret(el);
      return;
    }
    if (selection && !["Meta", "Control", "Shift", "Alt"].includes(k) && !event.metaKey && !event.ctrlKey) clearHighlight();
    const region = spans.get(cellKey(y, x));
    let yy = y, xx = x;
    if (k === "Tab") {
      do {
        xx += d;
        if (xx >= n) {
          xx = 0;
          yy++;
        } else if (xx < 0) {
          xx = n - 1;
          yy--;
        }
      } while (yy >= 0 && yy < m && get(yy, xx) === el);
    } else if (k === "Enter" && !event.shiftKey) yy = (region?.bottom ?? y) + 1;
    else if (k === "ArrowUp" || k === "ArrowDown") yy = k === "ArrowUp" ? y - 1 : (region?.bottom ?? y) + 1;
    else if (["ArrowLeft", "ArrowRight"].includes(k)) {
      const s = getSelection();
      if (!s.isCollapsed || !s.rangeCount) return;
      const r = s.getRangeAt(0).cloneRange();
      r.selectNodeContents(el);
      r.setEnd(s.anchorNode, s.anchorOffset);
      if (k === "ArrowLeft" && !r.toString()) xx--;
      else if (k === "ArrowRight" && r.toString().length === el.textContent.length) xx = (region?.right ?? x) + 1;
      else return;
    } else if (k === "Escape") {
      stop(event);
      el.blur();
      return;
    } else return;
    stop(event);
    if (yy === m && (k === "Tab" || k === "Enter")) return insert("row", m);
    start = null;
    if (get(yy, xx)) caret(get(yy, xx), "all");
  }
  function paste(e, y, x) {
    if (locked) return;
    stop(e);
    const text = e.clipboardData.getData("text/plain");
    if (selection && multipleCells(selection)) {
      y = selection.top;
      x = selection.left;
      if (!/[\t\n]/.test(text)) {
        change(title(p), () => eachCell(selection, (i, j) => {
          const span = spans.get(cellKey(i, j));
          if (!span || span.top === i && span.left === j) b.cells[i][j] = textHTML(text);
        }), true, p);
        return;
      }
    }
    if (!/[\t\n]/.test(text)) return document.execCommand("insertText", false, text);
    const grid = parseDelimited(text, "	");
    if (!grid.length) return;
    change(title(p), () => {
      const cols = Math.max(n, x + Math.max(...grid.map((a) => a.length)));
      unmergeCells(b, rectangle(y, x, y + grid.length - 1, x + Math.max(...grid.map((a) => a.length)) - 1));
      while (b.widths.length < cols) b.widths.push(160);
      while (b.cells.length < y + grid.length) b.cells.push([]);
      b.cells.forEach((c) => {
        while (c.length < cols) c.push("");
      });
      grid.forEach((a, j) => a.forEach((v, i) => b.cells[y + j][x + i] = textHTML(v)));
    }, true, p);
    focus(y, x);
  }
  const body = h("tbody");
  b.cells.forEach((r, y) => {
    const tr = h("tr");
    r.forEach((value, x) => {
      const id = cellKey(y, x), region = spans.get(id), tint = b.cellColors?.[id];
      if (region && (region.top !== y || region.left !== x)) return;
      const td = h("td", { "data-at": id, "data-col": x });
      if (region) {
        td.rowSpan = region.bottom - y + 1;
        td.colSpan = region.right - x + 1;
      }
      if (colors.includes(tint?.fg)) td.style.color = "var(--t-" + tint.fg + ")";
      if (colors.includes(tint?.bg)) td.style.background = "color-mix(in srgb,var(--" + tint.bg + (["red", "blue"].includes(tint.bg) ? "-tag" : "") + ") 48%,var(--bg))";
      const edit = fillRich(h("div", {
        class: "simple-edit",
        "data-coord": y + "-" + x,
        contenteditable: !locked,
        role: "textbox",
        "aria-label": L("\u7B2C " + (y + 1) + " \u884C\uFF0C\u7B2C " + (x + 1) + " \u5217", "Row " + (y + 1) + ", column " + (x + 1)),
        onkeydown: (e) => key(e, y, x, edit),
        onpaste: (e) => paste(e, y, x),
        oninput: () => typing(p, b.id + "-" + y + "-" + x, () => b.cells[y][x] = cleanHTML(edit.innerHTML))
      }), value);
      td.append(edit);
      if (!locked) {
        td.onpointerdown = (e) => begin(e, y, x);
        td.oncontextmenu = (e) => {
          if (!getSelection()?.isCollapsed && !selection) return;
          stop(e);
          cellMenu(y, x, pos(e));
        };
        const more = ib("more", L("\u5355\u5143\u683C\u83DC\u5355", "Cell options"), (e, button) => cellMenu(y, x, pos(button)), "simple-cell-menu tiny", 13);
        more.onpointerdown = (e) => e.preventDefault();
        td.append(more);
        if (!y) td.append(handle("col", x));
        if (!x) td.append(handle("row", y));
        const grip = div("simple-resize");
        grip.onpointerdown = (e) => {
          const col2 = region?.right ?? x;
          const start2 = b.widths[col2];
          let next = start2;
          dragResize(e, (dx) => {
            next = clamp(start2 + dx, 60, 950);
            colgroup.children[col2].style.width = next + "px";
            table.style.width = b.widths.reduce((s, w) => s + w, 0) + next - start2 + "px";
          }, () => change(title(p), () => b.widths[col2] = next, false, p));
        };
        td.append(grip);
        td.ondragover = (e) => {
          if (S.drag?.type === "simple" && S.drag.id === b.id) {
            stop(e);
            td.classList.add("drop-over");
          }
        };
        td.ondragleave = () => td.classList.remove("drop-over");
        td.ondrop = (e) => {
          const d = S.drag;
          if (d?.type !== "simple" || d.id !== b.id) return;
          stop(e);
          S.drag = null;
          const dest = d.axis === "row" ? y : x;
          if (d.index !== dest) tableEdit(root, d.axis, "move", dest, d.index, () => change(title(p), () => transformAxis(b, d.axis, "move", dest, d.index), true, p));
        };
      }
      tr.append(td);
    });
    body.append(tr);
  });
  table.append(colgroup, body);
  root.append(div(
    "simple-inner",
    table,
    !locked ? ib("plus", L("\u6DFB\u52A0\u5217", "Add column"), () => insert("col", n), "simple-add-col", 14) : null,
    !locked ? ib("plus", L("\u6DFB\u52A0\u884C", "Add row"), () => insert("row", m), "simple-add-row", 14) : null
  ));
  if (!locked) root.append(ib("more", L("\u8868\u683C\u9009\u9879", "Table options"), (e, t) => tools(t), "simple-tools", 16));
  return root;
}
export {simpleData, simpleTable}
