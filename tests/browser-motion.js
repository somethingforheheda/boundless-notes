// Auto-generated from tests/browser-motion.ts by ops/web-build.ts. Do not edit directly.
import { S, flush, page, undo } from "./state.js";
import { motionPreference, moving } from "./motion.js";
import { $, $$, modal, closeModal, hasPop, dismiss, pop, span, pref } from "./ui.js";
import { sidebarClosed } from "./navigation.js";
import { lightbox } from "./media.js";
const identify = (err) => {
  if (!err) return;
  const trace = String(err.stack || "");
  const own = trace.includes(location.origin + "/");
  const origin = own ? "app" : trace.includes("extension://") ? "extension" : "unknown";
  console.warn("Motion test: " + origin + " \xB7 " + String(err.message || err).slice(0, 64));
};
window.addEventListener("unhandledrejection", (e) => identify(e.reason));
window.addEventListener("error", (e) => identify(e.error));
const report = document.createElement("pre"), go = document.createElement("button");
go.textContent = "Test motion";
const ui = document.createElement("aside");
ui.style.cssText = "position:fixed;right:5px;bottom:8px;background:var(--pop);border:1px solid var(--border);padding:9px;max-height:50vh;overflow:auto;z-index:500;font:12px monospace";
ui.append(go, report);
document.body.append(ui);
const delay = (n) => new Promise((r) => setTimeout(r, n));
function pointer(el, type, x, y) {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch", pointerId: 33, isPrimary: true, button: 0, clientX: x, clientY: y }));
}
function touch(el, type, x = 66, y = 130) {
  const event = new Event("touch" + type, { bubbles: true, cancelable: true });
  const point = { identifier: 1, clientX: x, clientY: y };
  Object.assign(event, { touches: type === "end" || type === "cancel" ? [] : [point], changedTouches: [point] });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}
async function phoneTable() {
  const library = S.doc.pages.library;
  const old = library.notionLayout;
  library.notionLayout = true;
  try {
    S.navigate(library);
    await delay(330);
    const box = (selector) => $(selector).getBoundingClientRect();
    const left = box(".page-title").left;
    check([".b-text .rich", ".db-title", ".mobile-view", ".db-head"].every((s) => Math.abs(box(s).left - left) < 1), "aligned text, view and grid");
    check(!$(".row-tools").offsetWidth && !$(".doc-options").offsetHeight && getComputedStyle($(".block-handle")).opacity === "0", "quiet reading mode");
    check(Math.abs(box(".mobile-view").top - box(".new-split").top) < 5 && box(".new-split").right <= innerWidth, "one-line toolbar");
    click(".mobile-view");
    const views = $$("#pop .item");
    views[1].click();
    check($(".view-tab.active").dataset.view === "unread", "mobile view picker");
    click(".mobile-view");
    click("#pop .item");
    click(".search-action");
    check(box(".db-search").width > 100 && box(".db-actions").right <= innerWidth, "search fits");
    click(".db-search .icon-btn");
    await delay(300);
    const field = $(".b-text .rich");
    field.focus();
    if (!field.closest(".block").matches(":hover")) {
      await delay(140);
      check(getComputedStyle(field.closest(".block").querySelector(".block-handle")).opacity === "0", "text focus never pins a block handle");
    }
    const a = box(".block-handle .grip"), b = box(".b-text .rich");
    check(Math.abs((a.top + a.bottom) / 2 - b.top - parseFloat(getComputedStyle(field).lineHeight) / 2) < 1, "centered edit handle");
    touch(field, "start");
    await delay(480);
    touch(field, "end");
    check(!hasPop() && !S.drag, "editing keeps native selection");
    field.blur();
  } finally {
    if (old === void 0) delete library.notionLayout;
    else library.notionLayout = old;
  }
}
const check = (ok, label) => {
  if (!ok) throw Error(label);
  report.textContent += "PASS " + label + "\n";
};
function click(sel) {
  const el = $(sel);
  if (!el) throw Error("Missing " + sel);
  el.click();
}
async function checkDatabaseMenus() {
  S.navigate(S.doc.pages.desk);
  await delay(360);
  const bar = $("#scroll .db-toolbar");
  const trigger = $(".db-actions .i-settings", bar).closest("button");
  const activate = (button) => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button: 0 }));
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse", button: 0 }));
    button.click();
  };
  const blocked = () => !$("#scroll").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 32 }));
  activate(trigger);
  const menu = $("#pop .popover");
  check(menu && trigger.getAttribute("aria-expanded") === "true" && blocked(), "settings captures page scroll");
  check(!$(".view-tab", bar) && !$(".mobile-view", bar) && $(".db-title", bar).textContent === "\u9879\u76EE\u4E0E\u4EFB\u52A1", "one source heading for a single view");
  check($(".view-name", menu)?.value === "\u8FDB\u884C\u4E2D", "view identity stays accessible in settings");
  if (bar.offsetWidth > 625) {
    const title = $(".db-title-row", bar).getBoundingClientRect(), tools = $(".db-actions", bar).getBoundingClientRect();
    check(Math.abs((title.top + title.bottom - tools.top - tools.bottom) / 2) < 3 && title.right <= tools.left, "inline heading shares the action row");
  }
  await delay(320);
  const rect = menu.getBoundingClientRect();
  check(rect.top >= -1 && rect.bottom <= (window.visualViewport?.height || innerHeight) + 1, "menu stays inside viewport");
  if (innerWidth > 760 && innerHeight > 835) check(menu.scrollHeight <= menu.clientHeight + 1, "no unnecessary scrollbar");
  activate(trigger);
  check(!hasPop() && !blocked(), "second click closes and releases scroll");
  activate($(".filter-action", bar));
  const chip = () => $(".filter-rule[data-col=status]", bar);
  check(chip() && chip().textContent.includes("\u8FDB\u884C\u4E2D"), "existing predicate shown beneath list tab");
  activate(chip());
  const selected = $("#pop .quick-choice[aria-checked=true]");
  check(selected?.textContent === "\u8FDB\u884C\u4E2D", "correct status selection");
  activate(selected);
  activate($('#pop .quick-choice[aria-label="\u672A\u5F00\u59CB"]'));
  check($$(".filter-rule", bar).length === 1 && chip().textContent.includes("\u672A\u5F00\u59CB"), "replace a status in-place");
  check($(".db-title", bar).textContent === "\u9879\u76EE\u4E0E\u4EFB\u52A1" && !$(".view-tab", bar) && $$("#scroll .record-list").length === 3 && $$("#scroll .record-list").every((el) => S.doc.pages[el.dataset.row].props.status === "\u672A\u5F00\u59CB"), "name and results remain independent");
  activate(chip());
  check(!hasPop() && !blocked(), "rebuilt filter chip closes the current editor");
  activate(chip());
  activate($('#pop .quick-choice[aria-label="\u672A\u5F00\u59CB"]'));
  activate($('#pop .quick-choice[aria-label="\u8FDB\u884C\u4E2D"]'));
  dismiss();
  activate($(".filter-action", bar));
}
go.onclick = async () => {
  go.disabled = true;
  report.textContent = "";
  ui.style.pointerEvents = "none";
  const collapsed = pref.collapsed, narrow = matchMedia("(max-width:760px)").matches;
  try {
    if (!S.doc?.pages?.tasks || !S.doc?.pages?.jot || S.doc.pages.tasks.title !== "\u9879\u76EE\u4E0E\u4EFB\u52A1") throw Error("Use a fresh temporary sample");
    const sample = structuredClone(S.doc);
    const motion = moving();
    sidebarClosed(false);
    await delay(52);
    sidebarClosed(true);
    await delay(34);
    sidebarClosed(false);
    await delay(510);
    check(!$("#workspace").classList.contains("closed") && !$("#sidebar").inert && !$(".side-moving"), "reverse drawer");
    sidebarClosed(true);
    if (innerWidth <= 680) await phoneTable();
    await checkDatabaseMenus();
    S.navigate(S.doc.pages.tasks);
    await delay(430);
    const tabs = () => $$("#scroll .view-tab");
    check(tabs().length === 5, "all views");
    const id = tabs()[0].dataset.view;
    for (const i of [1, 2, 3, 4, 1, 0]) {
      tabs()[i].click();
      await delay(41);
    }
    await delay(620);
    check($(".view-tab.active")?.dataset.view === id && !$(".view-marker") && $(".record-card"), "rapid tabs settle");
    const cards = $$(".record-card");
    cards[0].click();
    await delay(38);
    S.closePeek();
    await delay(46);
    S.openRow(S.doc.pages[cards[1].dataset.row]);
    await delay(465);
    check(S.peekId === cards[1].dataset.row && !$("#peek .leaving") && $$("#peek .peek-panel").length === 1, "interrupted peek");
    if (innerWidth <= 680) {
      const edge = $(".peek-edge");
      pointer(edge, "pointerdown", 5, 100);
      pointer(edge, "pointermove", 145, 100);
      pointer(edge, "pointerup", 220, 100);
      check(!S.peekId, "swipe back");
    } else S.closePeek();
    await delay(460);
    check(!$("#peek").childElementCount, "peek cleanup");
    if (innerWidth <= 680) {
      const sections = () => $$(".board .card-section");
      const key = cards[0].dataset.row, from = $(".card-name", cards[0]);
      const target2 = $(".record-card", sections()[1]);
      const r2 = target2.getBoundingClientRect();
      const x = Math.min(innerWidth - 33, r2.left + 17), y = r2.top + 12;
      const canvas2 = from.closest(".db-canvas");
      if (canvas2.scrollWidth > canvas2.clientWidth) {
        touch(from, "start", 96, y);
        await delay(470);
        touch(from, "move", canvas2.getBoundingClientRect().right - 4, y);
        await delay(180);
        touch(from, "cancel");
        const stopped = canvas2.scrollLeft;
        await delay(100);
        check(stopped > 0 && canvas2.scrollLeft === stopped && !S.drag, "edge scroll follows drag and stops on cancel");
        await new Promise((resolve) => {
          canvas2.addEventListener("scroll", resolve, { once: true });
          canvas2.scrollLeft = 0;
        });
      }
      touch(from, "start", 96, y);
      await delay(470);
      touch(from, "move", x, y);
      touch(from, "end", x, y);
      check(!S.drag && $$(".record-card", sections()[1]).some((c) => c.dataset.row === key), "hold to move card across columns");
      undo();
      await delay(350);
    }
    const dragTo = (handle, target2) => {
      const r2 = target2.getBoundingClientRect();
      const x = Math.min(innerWidth - 15, r2.left + 68), y = r2.bottom - 7;
      pointer(handle, "pointerdown", 16, y - 70);
      pointer(handle, "pointermove", x, y);
      pointer(handle, "pointerup", x, y);
    };
    if (innerWidth > 860) {
      const sections = () => $$(".board .card-section");
      const key = cards[0].dataset.row;
      dragTo($(".card-grip", cards[0]), $(".record-card", sections()[1]));
      check(!S.drag && !$(".move-preview") && $$(".record-card", sections()[1]).some((c) => c.dataset.row === key), "cross-column card drop");
      undo();
      await delay(335);
      check($$(".record-card", sections()[0]).some((c) => c.dataset.row === key), "board undo");
    }
    tabs()[1].click();
    await delay(345);
    const rows = () => $$(".db-row[data-row]");
    const firstRow = rows()[0].dataset.row;
    if (innerWidth <= 680) {
      const target2 = $(".row-name", rows()[0]);
      touch(target2, "start");
      const blocked = touch(target2, "move", 66, 170);
      await delay(450);
      touch(target2, "end");
      check(!blocked && !S.drag && !hasPop() && !$(".hold-ready"), "scroll cancels hold");
      touch(target2, "start");
      await delay(470);
      touch(target2, "end");
      const pick = $$("#pop .item").find((b) => ["\u9009\u62E9\u8BB0\u5F55", "Select row"].includes(b.textContent));
      check(!!pick, "hold then release opens row menu");
      pick.click();
      check($(".row-selector input").checked && $(".row-tools").offsetWidth > 0, "selection exposes checkboxes");
      click(".bulk-bar button:last-child");
      await delay(180);
      touch(target2, "start");
      await delay(470);
      const r2 = rows()[1].getBoundingClientRect(), y = r2.bottom - 7;
      const captured = touch(target2, "move", 72, y);
      touch(target2, "cancel");
      check(captured && !S.drag && !$(".move-preview") && rows()[0].dataset.row === firstRow, "cancel drag keeps row order");
      touch(target2, "start");
      await delay(470);
      touch(target2, "move", 72, y);
      touch(target2, "end", 72, y);
      check(!S.drag && rows()[1].dataset.row === firstRow, "hold to reorder row");
      undo();
      await delay(340);
    }
    dragTo($(".row-grip", rows()[0]), rows()[1]);
    check(!S.drag && rows()[1].dataset.row === firstRow, "touch row reorder");
    undo();
    await delay(310);
    check(rows()[0].dataset.row === firstRow, "row undo");
    const dialog = modal([span("", "Motion test")]);
    check(narrow === dialog.classList.contains("motion-sheet") || innerWidth > 680, "responsive modal");
    if (innerWidth <= 680) {
      const grip2 = $(".sheet-handle", dialog);
      pointer(grip2, "pointerdown", 125, 510);
      pointer(grip2, "pointermove", 125, 620);
      pointer(grip2, "pointerup", 125, 654);
      check(!$("#dialog").firstChild, "sheet dismissal");
    } else closeModal();
    modal([span("", "Reopen")]);
    closeModal();
    for (let i = 0; i < 4; i++) {
      pop(go, [span("", "menu")], { sheet: true });
      dismiss();
    }
    await delay(340);
    check(!hasPop() && !$(".leaving") && !$("#dialog").childElementCount, "overlay cleanup");
    S.navigate(S.doc.pages.jot);
    if (innerWidth <= 680) {
      await delay(260);
      const first2 = page().blocks[0].id, source = $("#scroll .block .rich");
      const r2 = $$("#scroll .block")[1].getBoundingClientRect();
      touch(source, "start", 62, r2.top - 30);
      await delay(480);
      touch(source, "move", 72, r2.bottom - 4);
      touch(source, "end", 72, r2.bottom - 4);
      check(!S.drag && page().blocks[1].id === first2, "hold to move a paragraph");
      undo();
      await delay(260);
    }
    const field = $$("#scroll .rich").at(-1);
    field.focus();
    click("#bar .favorite-action");
    click("#bar .favorite-action");
    check(field.isConnected && document.activeElement === field, "stable editor on toolbar redraw");
    const done = page().blocks.find((b) => b.type === "todo"), was = done.checked;
    click("#scroll .tick");
    check(done.checked !== !!was, "todo updates synchronously");
    click("#scroll .tick");
    S.navigate(S.doc.pages.weekly);
    const grid = $(".simple-grid");
    const n = grid.rows.length;
    click(".simple-grip.row");
    const insert = $$("#pop button").find((b) => b.textContent.includes("\u5728\u4E0B\u65B9\u63D2\u5165") || b.textContent.includes("Insert below"));
    insert.click();
    check($(".simple-grid").rows.length === n + 1, "table insert");
    await delay(280);
    const blocks = page().blocks, first = blocks[0].id;
    const grip = $(".block .touch-grip");
    const target = $$(".block")[1], r = target.getBoundingClientRect();
    const clientX = Math.min(innerWidth - 18, r.left + 68), clientY = r.bottom - 4;
    pointer(grip, "pointerdown", 24, clientY - 44);
    pointer(grip, "pointermove", clientX, clientY);
    pointer(grip, "pointerup", clientX, clientY);
    check(!$(".move-preview") && !S.drag && page().blocks[1].id === first, "touch block reorder");
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 220;
    const blob = await new Promise((r2) => canvas.toBlob((b) => r2(b)));
    const file = await S.store.upload(new File([blob], "motion.png", { type: "image/png" }), () => {
    });
    lightbox(file, 0, "image", go);
    await delay(375);
    check($(".lightbox img")?.naturalWidth === 320, "image preview");
    closeModal();
    S.search();
    await delay(44);
    check(!!$("#dialog input:focus"), "search focus");
    closeModal();
    motionPreference(true);
    S.navigate(S.doc.pages.tasks);
    tabs()[1].click();
    check(!$(".view-marker") && !$("#scroll .db-canvas").getAnimations().length, "reduced motion");
    S.openRow(S.doc.pages[cards[0].dataset.row]);
    S.closePeek();
    check(!$("#peek").firstChild, "instant close");
    motionPreference(!motion);
    await flush();
    check(S.status === "saved" && Object.keys(S.doc.pages).length === Object.keys(sample.pages).length, "persistence and page count");
    report.textContent += "COMPLETE";
  } catch (e) {
    report.textContent += "FAIL " + e.message + "\n" + e.stack;
    console.error(e);
  } finally {
    motionPreference(!!pref.reduceMotion);
    sidebarClosed(narrow || collapsed, true);
    go.disabled = false;
    ui.style.pointerEvents = "";
  }
};
