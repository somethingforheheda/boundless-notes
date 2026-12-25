// Auto-generated from web/rich.ts by ops/web-build.ts. Do not edit directly.
import {S, title} from './state.js'
import {block, escapeText, safeURL, colors} from './model.js'
import {$, $$, h, div, span, btn, ib, icon, item, input, grow, pos, pop, dismiss, tip, L, pref, preferences, stop, toast, copyText} from './ui.js'
const allowed = /* @__PURE__ */ new Set(["B", "I", "STRONG", "EM", "S", "DEL", "STRIKE", "U", "CODE", "MARK", "A", "SPAN", "BR", "SUB", "SUP", "FONT", "KBD"]);
const skip = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "META", "FORM", "BUTTON", "OBJECT", "SVG", "IFRAME", "TEMPLATE", "LINK", "HEAD", "IMG", "VIDEO", "MATH", "NOSCRIPT"]);
function cleanHTML(html) {
  if (!html || html === "<br>") return "";
  const template = document.createElement("template");
  template.innerHTML = String(html);
  const out = document.createElement("div");
  function visit(node, parent, depth = 0) {
    if (depth > 50) return;
    if (node.nodeType === 3) {
      parent.append(document.createTextNode(node.data));
      return;
    }
    if (node.nodeType !== 1 || skip.has(node.tagName)) return;
    const name = node.tagName;
    const separate = ["P", "DIV", "LI", "TR", "H1", "H2", "H3", "BLOCKQUOTE"].includes(name);
    if (separate && parent.childNodes.length && parent.lastChild.nodeName !== "BR") parent.append(h("br"));
    let dst = parent;
    if (allowed.has(name)) {
      const el = document.createElement(name === "FONT" ? "span" : name.toLowerCase());
      if (name === "A") {
        let href = node.getAttribute("href") || "";
        const local = /^#\/[a-zA-Z0-9_-]+(?:\?[\w=.&%-]*)?$/.test(href);
        if (!local && /^https?:/i.test(href)) href = safeURL(href);
        else if (!local) href = "";
        if (href) {
          el.setAttribute("href", href);
          if (local) {
            el.className = "mention";
            el.dataset.ref = href.slice(2).split("?")[0];
          } else {
            el.target = "_blank";
            el.rel = "noopener noreferrer";
          }
        }
      }
      const color = node.getAttribute("color") || node.style?.color || "";
      const bg = node.style?.backgroundColor || "";
      const safeColor = (v) => /^(?:#[0-9a-fA-F]{3,8}|rgba?\([\d., %]+\)|var\(--t?-[a-z]+\))$/.test(v);
      if (safeColor(color)) el.style.color = color;
      if (safeColor(bg)) el.style.backgroundColor = bg;
      if (["bold", "600", "700", "800", "900"].includes(node.style?.fontWeight)) el.style.fontWeight = "bold";
      if (node.style?.fontStyle === "italic") el.style.fontStyle = "italic";
      if (["underline", "line-through"].includes(node.style?.textDecorationLine)) el.style.textDecorationLine = node.style.textDecorationLine;
      if (S.team && name === "SPAN" && node.dataset.blEquation === "1") {
        el.dataset.blEquation = "1";
        el.contentEditable = "false";
        el.textContent = node.textContent;
        parent.append(el);
        return;
      }
      if (S.team && name === "SPAN" && /^\d+$/.test(node.dataset.blPrivate || "")) {
        el.dataset.blPrivate = node.dataset.blPrivate;
        el.contentEditable = "false";
      }
      if (S.team && name === "SPAN" && /^[a-f0-9]{24}$/.test(node.dataset.person || "")) {
        el.dataset.person = node.dataset.person;
        el.className = "bl-user-mention";
        el.contentEditable = "false";
      }
      if (name === "SPAN" && node.dataset.mark && colors.includes(node.dataset.mark)) {
        el.dataset.mark = node.dataset.mark;
        el.className = "color-" + node.dataset.mark + " " + (node.classList.contains("bg-mark") ? "bg-mark" : "fg-mark");
      }
      if (name === "BR" || name !== "SPAN" && name !== "FONT" || el.attributes.length) {
        parent.append(el);
        dst = el;
      }
    }
    for (const child of node.childNodes) visit(child, dst, depth + 1);
  }
  for (const child of template.content.childNodes) visit(child, out);
  return out.innerHTML === "<br>" ? "" : out.innerHTML;
}
function fillRich(el, html) {
  el.innerHTML = cleanHTML(html);
  if (S.team && html?.includes("data-bl-equation")) S.team.paintMath(el);
  for (const link of $$("a[data-ref]", el)) {
    const dest = S.doc.pages[link.dataset.ref];
    if (dest) {
      link.textContent = title(dest);
      if (dest.icon) link.dataset.icon = dest.icon;
    }
  }
  return el;
}
function plain(html) {
  const el = document.createElement("div");
  el.innerHTML = cleanHTML(html).replace(/<br\s*\/?>/gi, "\n");
  return el.textContent;
}
function textHTML(text) {
  return escapeText(text).replace(/\r?\n/g, "<br>");
}
function inlineMarkdown(text) {
  return cleanHTML(escapeText(text).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/~~([^~]+)~~/g, "<s>$1</s>").replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>'));
}
function parseMarkdown(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const result = [];
  let code = null;
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i];
    if (code) {
      if (/^\s*```/.test(line2)) {
        result.push(block("code", "", { language: code.lang, html: textHTML(code.lines.join("\n")) }));
        code = null;
      } else code.lines.push(line2);
      continue;
    }
    if (/^\s*```/.test(line2)) {
      code = { lang: line2.trim().slice(3) || "Plain text", lines: [] };
      continue;
    }
    if (/^\s*\|.+\|\s*$/.test(line2) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      const parse = (line3) => line3.trim().slice(1, -1).split(/(?<!\\)\|/).map((x) => x.trim().replaceAll("\\|", "|").split(/<br\s*\/?>/i).map(inlineMarkdown).join("<br>"));
      const cells = [parse(line2)];
      i++;
      while (/^\s*\|.+\|\s*$/.test(lines[i + 1] || "")) cells.push(parse(lines[++i]));
      const n = Math.max(...cells.map((x) => x.length));
      for (const r of cells) while (r.length < n) r.push("");
      result.push(block("table", "", { cells, widths: Array(n).fill(160), header: true }));
      continue;
    }
    const img = line2.trim().match(/^!\[([^\]]*)\]\((https:\/\/\S+)\)$/);
    if (img && safeURL(img[2])) {
      result.push(block("image", "", { media: { name: img[1] || "Image", url: safeURL(img[2]), mime: "image/*" }, alt: img[1] }));
      continue;
    }
    const depth = Math.min(8, Math.floor((line2.match(/^\s*/)[0] || "").replace(/\t/g, "  ").length / 2));
    let txt = line2.trimStart(), type = "text", checked = false;
    const head = txt.match(/^(#{1,6})\s+/);
    if (head) {
      type = "h" + Math.min(3, head[1].length);
      txt = txt.slice(head[0].length);
    } else if (/^([-*+] )?\[[ xX]\]\s*/.test(txt)) {
      type = "todo";
      checked = /\[[xX]\]/.test(txt);
      txt = txt.replace(/^([-*+] )?\[[ xX]\]\s*/, "");
    } else if (/^[-*+]\s/.test(txt)) {
      type = "bullet";
      txt = txt.slice(2);
    } else if (/^\d+[.)]\s/.test(txt)) {
      type = "number";
      txt = txt.replace(/^\d+[.)]\s/, "");
    } else if (/^>\s?/.test(txt)) {
      type = "quote";
      txt = txt.replace(/^>\s?/, "");
    } else if (/^(-{3,}|\*{3,})$/.test(txt)) {
      type = "divider";
      txt = "";
    }
    result.push(block(type, "", { html: inlineMarkdown(txt), depth, checked }));
  }
  if (code) result.push(block("code", "", { language: code.lang, html: textHTML(code.lines.join("\n")) }));
  return result;
}
function offsetOf(el) {
  const s = getSelection();
  if (!s.rangeCount || !el.contains(s.anchorNode)) return 0;
  const r = s.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(s.anchorNode, s.anchorOffset);
  return r.toString().length;
}
function caret(el, offset = "end") {
  if (!el) return;
  el.focus({ preventScroll: true });
  const range = document.createRange(), s = getSelection();
  range.selectNodeContents(el);
  if (offset === "all") {
  } else if (offset === "end") range.collapse(false);
  else {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let cur, rest = Math.max(0, Number(offset) || 0);
    while (cur = walker.nextNode()) {
      if (rest <= cur.length) {
        range.setStart(cur, rest);
        range.collapse(true);
        break;
      }
      rest -= cur.length;
    }
    if (!cur) range.collapse(offset === 0);
  }
  s.removeAllRanges();
  s.addRange(range);
  const r = range.getBoundingClientRect();
  const scroller = el.closest(".scroller");
  if (scroller && r.height) {
    const view = pos(scroller);
    if (r.top < view.top + 8) scroller.scrollTop -= view.top + 40 - r.top;
    if (r.bottom > view.bottom - 22) scroller.scrollTop += r.bottom - view.bottom + 65;
  }
}
function splitAt(el) {
  const s = getSelection();
  const toHTML = (r2) => {
    const box = div("");
    box.append(r2.cloneContents());
    return cleanHTML(box.innerHTML);
  };
  if (!s.rangeCount || !el.contains(s.anchorNode)) return [cleanHTML(el.innerHTML), ""];
  const r = s.getRangeAt(0), before = document.createRange(), after = document.createRange();
  before.selectNodeContents(el);
  after.selectNodeContents(el);
  before.setEnd(r.startContainer, r.startOffset);
  after.setStart(r.endContainer, r.endOffset);
  return [toHTML(before), toHTML(after)];
}
function insertRich(html) {
  document.execCommand("insertHTML", false, cleanHTML(html));
}
function saveRange() {
  const s = getSelection();
  return s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
}
function restoreRange(range) {
  if (!range?.startContainer?.isConnected) return false;
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(range);
  return true;
}
function wrapRange(el, range, tag, attrs = {}, text) {
  if (!range || !restoreRange(range)) return;
  const wrap = h(tag, attrs);
  if (text != null) {
    range.deleteContents();
    wrap.textContent = text;
  } else wrap.append(range.extractContents());
  if (attrs["data-mark"]) {
    const background = wrap.classList.contains("bg-mark");
    const mode = background ? "bg-mark" : "fg-mark";
    for (const node of $$("[data-mark],[style],font[color]", wrap)) {
      if (node.hasAttribute("data-mark") && node.classList.contains(mode)) {
        node.classList.remove(mode, "color-" + node.dataset.mark);
        node.removeAttribute("data-mark");
      }
      node.style?.removeProperty(background ? "background-color" : "color");
      if (!background) node.removeAttribute("color");
    }
  }
  range.insertNode(wrap);
  range.setStartAfter(wrap);
  range.collapse(true);
  restoreRange(range);
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "format" }));
}
function command(el, range, name, value = null) {
  if (!restoreRange(range)) return;
  if (name === "code") {
    wrapRange(el, range, "code");
    return;
  }
  document.execCommand(name, false, value);
}
function linkPrompt(el, range, anchor) {
  const selected = range.toString(), r = anchor || pos(range);
  const old = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest("a");
  const save = () => {
    const url = safeURL(urlInput.value);
    if (!url) return toast(L("\u8BF7\u8F93\u5165\u6709\u6548\u7F51\u5740", "Enter a valid URL"));
    dismiss();
    if (old && el.contains(old)) {
      old.href = url;
      old.target = "_blank";
      old.rel = "noopener noreferrer";
      old.textContent = textField.value || url;
      el.dispatchEvent(new Event("input"));
    } else wrapRange(el, range, "a", { href: url, target: "_blank", rel: "noopener noreferrer" }, textField.value || url);
    el.focus();
  };
  const textField = input(selected || old?.textContent || "", L("\u663E\u793A\u6587\u5B57", "Text"));
  const urlInput = input(old?.getAttribute("href") || "", L("\u7C98\u8D34\u7F51\u5740", "Paste link"), null, { onkeydown: (e) => {
    if (e.key === "Enter") {
      stop(e);
      save();
    }
  } });
  pop(r, [div("pad stack", textField, urlInput, div("row", old && btn("unlink", L("\u79FB\u9664\u94FE\u63A5", "Unlink"), () => {
    dismiss();
    old.replaceWith(...old.childNodes);
    el.dispatchEvent(new Event("input"));
  }, "btn small"), grow(), btn("link", L("\u5B8C\u6210", "Done"), save, "btn primary")))], { focus: urlInput, width: 310 });
}
function colorList(callback, { fg, bg, reset = L("\u9ED8\u8BA4\u989C\u8272", "Default color"), format = false } = {}) {
  const names = L(
    ["\u7070\u8272", "\u68D5\u8272", "\u6A59\u8272", "\u9EC4\u8272", "\u7EFF\u8272", "\u84DD\u8272", "\u7D2B\u8272", "\u7C89\u8272", "\u7EA2\u8272"],
    ["Gray", "Brown", "Orange", "Yellow", "Green", "Blue", "Purple", "Pink", "Red"]
  );
  const name = (color) => names[colors.indexOf(color)];
  const caption = (color, background) => color ? L(
    name(color) + (background ? "\u80CC\u666F" : "\u6587\u5B57"),
    name(color) + (background ? " background" : " text")
  ) : reset;
  const sample = (color, background) => span(
    { class: "palette-sample" + (color ? " color-" + color : "") + (background ? " palette-bg" : ""), "aria-hidden": "true" },
    color ? background ? "" : "A" : format ? icon("clearFormat", 17) : icon("undo", 16)
  );
  const apply = (color, background) => {
    dismiss();
    if (callback(color, background) !== false && color) {
      pref.lastColor = { color, background };
      preferences();
    }
  };
  const recent = colors.includes(pref.lastColor?.color) ? pref.lastColor : null;
  const choice = (color, background) => {
    const text = caption(color, background);
    const selected = color ? (background ? bg : fg) === color : !format && fg === "" && bg === "";
    const button = btn(
      null,
      [sample(color, background), span("palette-name", text), selected ? icon("check", 14) : null],
      () => apply(color, background),
      "palette-row",
      text
    );
    if (color || !format) button.setAttribute("aria-pressed", String(selected));
    return button;
  };
  const group = (title2, background) => div(
    { class: "palette-group", role: "group", "aria-label": title2 },
    div("palette-label", title2),
    colors.map((color) => choice(color, background))
  );
  const recentButton = recent ? btn(null, [
    sample(recent.color, recent.background),
    span("palette-name", caption(recent.color, recent.background))
  ], () => apply(recent.color, recent.background), "palette-row", L("\u4E0A\u6B21\u4F7F\u7528 \xB7 ", "Last used \xB7 ") + caption(recent.color, recent.background)) : null;
  const palette = div(
    "color-palette",
    recentButton ? div("palette-recent", div("palette-label", L("\u4E0A\u6B21\u4F7F\u7528", "Last used")), recentButton) : null,
    div("palette-reset", choice("", false)),
    div(
      "palette-colors",
      group(L("\u6587\u5B57\u989C\u8272", "Text color"), false),
      group(L("\u80CC\u666F\u989C\u8272", "Background color"), true)
    )
  );
  palette.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    const list = $$("button", palette), index = list.indexOf(e.target);
    if (index < 0) return;
    stop(e);
    const next = list[(index + step + list.length) % list.length];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest" });
  });
  return palette;
}
function selectionUI() {
  const root = $("#format");
  if ($("#pop").firstChild || $("#dialog").firstChild) return;
  root.replaceChildren();
  const s = getSelection();
  if (!s.rangeCount || s.isCollapsed || !s.toString().trim()) return;
  let el = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
  el = el?.closest(S.team ? ".rich[contenteditable],.simple-edit[contenteditable=true]" : ".rich[contenteditable=true],.simple-edit[contenteditable=true]");
  if (!el || !el.contains(s.focusNode) || el.closest(".code-block")) return;
  const range = saveRange(), rect = pos(range);
  const bar = div("format-bar");
  bar.onmousedown = (e) => e.preventDefault();
  const pid = el.closest("[data-doc]")?.dataset.doc;
  const p = S.doc.pages[pid], b = p?.blocks.find((x) => x.id === el.closest("[data-bid]")?.dataset.bid);
  if (b && b.type !== "table") bar.append(btn("paragraph", L("\u8F6C\u6362", "Turn into"), (e, t) => {
    const r = pos(t);
    root.replaceChildren();
    S.convert(p, b, r);
  }, "btn small"));
  const anc = range.commonAncestorContainer;
  const inCode = !!(anc?.nodeType === 1 ? anc : anc?.parentElement)?.closest?.("code");
  for (const [name, caption, key] of [["bold", L("\u52A0\u7C97", "Bold"), "B"], ["italic", L("\u659C\u4F53", "Italic"), "I"], ["underline", L("\u4E0B\u5212\u7EBF", "Underline"), "U"], ["strikeThrough", L("\u5220\u9664\u7EBF", "Strikethrough"), "\u21E7 S"], ["code", L("\u884C\u5185\u4EE3\u7801", "Inline code"), "E"]]) {
    const on = name === "code" ? inCode : document.queryCommandState(name);
    bar.append(ib(name, tip(caption, "\u2318 " + key), () => command(el, range, name), on ? "blue" : "", 17));
  }
  bar.append(
    ib("link", tip(L("\u94FE\u63A5", "Link"), "\u2318 K"), (e, t) => {
      const r = pos(t);
      root.replaceChildren();
      linkPrompt(el, range, r);
    }),
    ib("palette", L("\u989C\u8272", "Color"), (e, t) => {
      const r = pos(t);
      root.replaceChildren();
      const node = range.startContainer;
      const mark = (kind) => node === range.endContainer && (node.nodeType === 1 ? node : node.parentElement)?.closest("[data-mark]." + kind)?.dataset.mark;
      pop(
        r,
        colorList((c, bg) => {
          if (!el.isConnected || !el.contains(range.commonAncestorContainer)) return false;
          el.focus({ preventScroll: true });
          if (!c) {
            command(el, range, "removeFormat");
            return;
          }
          wrapRange(el, range, "span", { "data-mark": c, class: "color-" + c + " " + (bg ? "bg-mark" : "fg-mark") });
        }, { fg: mark("fg-mark"), bg: mark("bg-mark"), reset: L("\u6E05\u9664\u683C\u5F0F", "Clear formatting"), format: true }),
        { width: 242, sheet: true, cls: "palette-pop" }
      );
    }),
    b ? ib("comment", L("\u6DFB\u52A0\u8BC4\u8BBA", "Comment"), () => {
      root.replaceChildren();
      S.comments(p, b, range.toString());
    }) : null
  );
  if (S.team?.selectionMenu({ root, bar, p, b, el, range, rect }) || !el.isContentEditable) return;
  if (b) bar.append(ib("more", L("\u533A\u5757\u64CD\u4F5C", "Block actions"), (e, t) => S.blockMenu(p, b, t, {
    selection: { text: range.toString() },
    close: (reason) => {
      if (reason === "escape" && el.isConnected) {
        el.focus({ preventScroll: true });
        restoreRange(range);
      }
    }
  })));
  root.append(bar);
  const w = pos(bar).width;
  bar.style.left = Math.max(5, Math.min(innerWidth - w - 5, rect.left + (rect.width - w) / 2)) + "px";
  bar.style.top = (rect.top > 50 ? rect.top - 43 : rect.bottom + 8) + "px";
}
function setupRich() {
  let timer;
  document.addEventListener("selectionchange", () => {
    clearTimeout(timer);
    timer = setTimeout(selectionUI, 90);
  });
  document.addEventListener("scroll", (e) => {
    if (e.target?.closest?.(".scroller")) $("#format").replaceChildren();
  }, true);
  document.addEventListener("pointerdown", (e) => {
    if (!e.target?.closest?.("#format,#pop")) $("#format").replaceChildren();
  }, true);
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (!a || !a.closest(".rich,.simple-edit")) return;
    const ref = a.dataset.ref;
    if (ref && S.doc.pages[ref]) {
      stop(e);
      S.navigate(S.doc.pages[ref]);
      return;
    }
    if (a.isContentEditable && a.href && safeURL(a.href)) {
      stop(e);
      if (e.metaKey || e.ctrlKey) window.open(a.href, "_blank", "noopener,noreferrer");
      else pop(a, [
        item("external", a.href, () => window.open(a.href, "_blank", "noopener,noreferrer")),
        item("duplicate", L("\u590D\u5236\u94FE\u63A5", "Copy link"), () => copyText(a.href)),
        item("pen", L("\u7F16\u8F91\u94FE\u63A5", "Edit link"), () => {
          const r = document.createRange();
          r.selectNodeContents(a);
          linkPrompt(a.closest("[contenteditable]"), r, pos(a));
        }),
        item("unlink", L("\u79FB\u9664\u94FE\u63A5", "Remove link"), () => {
          const host = a.closest("[contenteditable]");
          if (!host || !a.isConnected) return;
          a.replaceWith(document.createTextNode(a.textContent || ""));
          host.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "format" }));
        })
      ], { width: 300 });
    }
  });
}
export {caret, cleanHTML, colorList, fillRich, inlineMarkdown, insertRich, linkPrompt, offsetOf, parseMarkdown, plain, restoreRange, saveRange, setupRich, splitAt, textHTML, wrapRange}
