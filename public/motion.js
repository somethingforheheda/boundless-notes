// Auto-generated from web/motion.ts by ops/web-build.ts. Do not edit directly.
import {icon} from './icons.js'
const ease = "cubic-bezier(.2,.78,.22,1)";
const active = /* @__PURE__ */ new Set(), drivers = /* @__PURE__ */ new Set(), outgoing = /* @__PURE__ */ new Map();
let reduced = false;
function moving() {
  return !reduced && !document.hidden && !document.documentElement?.hasAttribute?.("data-still") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function motionPreference(value) {
  reduced = !!value;
  const off = !moving();
  document.documentElement.toggleAttribute("data-still", off);
  if (off) {
    for (const driver of [...drivers]) driver.finish();
    for (const a of [...active]) a.cancel();
    for (const node of outgoing.values()) node.remove();
    outgoing.clear();
  }
}
function animateUI(el, frames, duration = 190, curve = ease, done) {
  if (!el?.animate || !moving() || !el.isConnected) {
    done?.();
    return;
  }
  const a = el.animate(frames, { duration, easing: curve });
  active.add(a);
  a.oncancel = a.onfinish = () => {
    a.oncancel = a.onfinish = null;
    active.delete(a);
    done?.();
  };
  return a;
}
function springStep(x, v, target, dt, rate = 29) {
  const d = x - target, b = v + rate * d, k = Math.exp(-rate * dt);
  return [target + (d + b * dt) * k, (v - rate * b * dt) * k];
}
function spring(initial, paint, rate = 29) {
  let x = initial, v = 0, target = x, frame = 0, last = 0, complete;
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    drivers.delete(api);
  }
  function finish() {
    stop();
    x = target;
    v = 0;
    const cb = complete;
    complete = null;
    paint(x);
    cb?.();
  }
  function tick(now) {
    const dt = Math.max(0, (now - last) / 1e3);
    last = now;
    [x, v] = springStep(x, v, target, dt, rate);
    if (!moving() || Math.abs(target - x) < 2e-3 && Math.abs(v) < 0.08) return finish();
    paint(x);
    frame = requestAnimationFrame(tick);
  }
  const api = {
    finish,
    stop,
    set(value, speed = 0) {
      stop();
      complete = null;
      x = target = value;
      v = speed;
      paint(x);
    },
    to(value, cb) {
      target = value;
      complete = cb;
      if (!moving() || x === target && !v) return finish();
      if (!frame) {
        last = performance.now();
        drivers.add(api);
        frame = requestAnimationFrame(tick);
      }
    },
    get value() {
      return x;
    }
  };
  return api;
}
function pulse(el, star = false) {
  if (!el || !moving()) return;
  if (el.matches(".tick")) {
    el.classList.toggle("tick-acted", el.checked);
    if (el.checked) animateUI(el, [{ boxShadow: "0 0 0 0 color-mix(in srgb,var(--blue) 42%,transparent)" }, { boxShadow: "0 0 0 6px transparent" }], 280, "ease-out");
  }
  animateUI(el, star ? [{ transform: "scale(.74) rotate(-14deg)" }, { transform: "scale(1.18) rotate(5deg)", offset: 0.46 }, { transform: "none" }] : [{ scale: ".89" }, { scale: "1.055", offset: 0.54 }, { scale: "1" }], star ? 310 : 220);
}
const copiedTimers = /* @__PURE__ */ new WeakMap();
function flashCopied(el, ms = 1350) {
  if (!el || !el.isConnected) return;
  const prev = copiedTimers.get(el);
  if (prev) {
    clearTimeout(prev.t);
    prev.restore();
  }
  const svg = el.querySelector(".ic");
  if (!svg) return;
  const size = Number(svg.getAttribute("width")) || 17;
  const check = icon("check", size);
  el.classList.add("copied-ok");
  svg.replaceWith(check);
  if (moving()) animateUI(check, [{ transform: "scale(.55) rotate(-14deg)", opacity: 0.3 }, { transform: "scale(1.14) rotate(3deg)", opacity: 1, offset: 0.52 }, { transform: "none", opacity: 1 }], 240);
  const restore = () => {
    copiedTimers.delete(el);
    el.classList.remove("copied-ok");
    if (check.isConnected) {
      check.replaceWith(svg);
      if (moving()) animateUI(svg, [{ transform: "scale(.82)", opacity: 0.45 }, { transform: "none", opacity: 1 }], 170);
    }
  };
  copiedTimers.set(el, { t: setTimeout(restore, ms), restore });
}
function reveal(el, x = 0, y = 5, duration = 205) {
  animateUI(el, [{ opacity: 0.55, translate: x + "px " + y + "px" }, { opacity: 1, offset: 0.45 }, { opacity: 1, translate: "0 0" }], duration);
}
function surfaceFrames(from, to, outerFrom, outerTo) {
  const frames = [], offsets = /* @__PURE__ */ new Set([0, 1]);
  if (outerFrom) for (const axis of ["width", "height"]) {
    const ratio = outerTo[axis] / outerFrom[axis];
    const steps = Math.min(48, Math.ceil(Math.abs(Math.log(ratio)) / 0.095));
    for (let i = 1; i < steps; i++) offsets.add((ratio ** (i / steps) - 1) / (ratio - 1));
  }
  for (const t of [...offsets].sort((a, b) => a - b)) {
    const mix = (a, b) => a + (b - a) * t;
    const sx = outerFrom ? mix(outerFrom.width, outerTo.width) / outerTo.width : 1;
    const sy = outerFrom ? mix(outerFrom.height, outerTo.height) / outerTo.height : 1;
    const x = outerFrom ? mix(outerFrom.left, outerTo.left) : 0;
    const y = outerFrom ? mix(outerFrom.top, outerTo.top) : 0;
    const dx = (mix(from.left, to.left) - x) / sx - (to.left - (outerTo?.left || 0));
    const dy = (mix(from.top, to.top) - y) / sy - (to.top - (outerTo?.top || 0));
    const w = mix(from.width, to.width) / to.width / sx, h = mix(from.height, to.height) / to.height / sy;
    frames.push({ offset: t, transformOrigin: "0 0", transform: "translate(" + dx + "px," + dy + "px) scale(" + w + "," + h + ")" });
  }
  return frames;
}
const surfaceEase = "cubic-bezier(.32,.09,.18,1)";
let inlinePosition;
function databaseParts(scroll, id) {
  const root = scroll.querySelector('.database[data-block="' + CSS.escape(id) + '"]');
  if (!root) return;
  return {
    root,
    title: root.querySelector(".db-title-row"),
    bar: root.querySelector(":scope > .db-toolbar"),
    table: root.querySelector(":scope > .db-canvas"),
    tabs: root.querySelector(".db-tabs"),
    tools: root.querySelector(".db-actions")
  };
}
function databaseBefore(scroll, page, expand, target) {
  if (!page || scroll.firstElementChild?.dataset.doc !== page) {
    inlinePosition = null;
    return;
  }
  const expanded = scroll.querySelector(".database.expanded")?.dataset.block;
  if (!!expand === !!expanded || target && target !== expanded) return;
  const id = expand || expanded, parts = databaseParts(scroll, id);
  if (!parts?.table || !parts.root.offsetWidth) return;
  const top = scroll.getBoundingClientRect().top;
  const here = parts.root.getBoundingClientRect().top - top;
  if (expand) inlinePosition = { page, id, here };
  const home = inlinePosition?.page === page && inlinePosition.id === id ? inlinePosition.here : 40;
  const boxes = {};
  if (moving()) for (const key of ["title", "bar", "table", "tools"]) {
    const rect = parts[key]?.getBoundingClientRect();
    if (rect?.width && rect.height) boxes[key] = rect;
  }
  return { id, expand, home, boxes, left: parts.table.scrollLeft, tabs: parts.tabs?.scrollLeft || 0 };
}
function databaseAfter(scroll, state) {
  if (!state) return false;
  const { id, expand, home, boxes, left, tabs } = state, parts = databaseParts(scroll, id);
  if (!parts?.table || parts.root.classList.contains("expanded") !== !!expand) return false;
  parts.table.scrollLeft = left;
  if (parts.tabs) parts.tabs.scrollLeft = tabs;
  if (!expand) {
    const y = parts.root.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
    scroll.scrollTop += y - Math.min(home, Math.max(0, scroll.clientHeight - 96));
    inlinePosition = null;
  }
  if (!moving()) return true;
  const plans = [];
  for (const key of ["title", "bar", "table", "tools"]) {
    const el = parts[key], before = boxes[key];
    if (!el || !el.offsetWidth) continue;
    if (!before) {
      plans.push(() => reveal(el, 0, 5, 220));
      continue;
    }
    if (key === "table") for (const a of el.getAnimations()) a.cancel();
    const to = el.getBoundingClientRect();
    const parent = (key === "tools" || key === "title" && parts.bar?.contains?.(el)) && boxes.bar && parts.bar?.getBoundingClientRect();
    const x = before.left - to.left - (parent ? boxes.bar.left - parent.left : 0);
    const y = before.top - to.top - (parent ? boxes.bar.top - parent.top : 0);
    if (Math.abs(y) > innerHeight) {
      plans.push(() => reveal(el, 0, 9, 230));
      continue;
    }
    const scale = key === "title" && to.height && before.height < 70 && to.height < 70 ? before.height / to.height : 1;
    const first = { transformOrigin: "0 0", transform: "translate(" + x + "px," + y + "px) scale(" + scale + ")" };
    const last = { transformOrigin: "0 0", transform: "translate(0px,0px) scale(1)" };
    if (key === "table" && to.width > before.width + 2) {
      first.clipPath = "inset(0 " + (to.width - before.width) + "px 0 0)";
      last.clipPath = "inset(0)";
    }
    plans.push(() => animateUI(el, [first, last], 385, surfaceEase));
  }
  if (!expand) {
    const doc = scroll.querySelector(".doc");
    if (doc) {
      const hdr = doc.querySelector(".page-header");
      const peers = [hdr, ...doc.querySelectorAll(".block")].filter((el) => el && el !== parts.root.closest(".block"));
      peers.slice(0, 18).forEach((el) => plans.push(() => animateUI(el, [{ opacity: 0 }, { opacity: 0, offset: 0.34 }, { opacity: 1 }], 355, surfaceEase)));
    }
  }
  plans.forEach((run) => run());
  return true;
}
const surfaceRuns = /* @__PURE__ */ new WeakMap();
function endSurface(el) {
  const run = surfaceRuns.get(el);
  if (!run) return;
  surfaceRuns.delete(el);
  el.classList.remove("surface-moving");
  for (const a of run) a.cancel();
}
function surfaceState(el) {
  if (!el || !moving() || !el.isConnected || el.matches(".motion-sheet,.lightbox")) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const parts = [...el.children].filter((x) => !x.matches(".peek-resize,.peek-edge,.pick-layer")).map((x) => ({ el: x, r: x.getBoundingClientRect() })).filter((x) => x.r.width && x.r.height);
  return { rect, parts, radius: getComputedStyle(el).borderRadius };
}
function morphSurface(el, before, ms = 370, replace = false) {
  if (!before || !el || !moving()) return false;
  endSurface(el);
  const after = surfaceState(el);
  if (!after || !after.parts.length || after.parts.length > 6) return false;
  const from = before.rect, to = after.rect;
  const run = [];
  surfaceRuns.set(el, run);
  el.classList.add("surface-moving");
  for (const [i, part] of after.parts.entries()) {
    const r = part.r, prior = before.parts[i]?.r || from;
    const start = { left: prior.left + (prior.width - r.width) / 2, top: prior.top, width: r.width, height: r.height };
    const frames2 = surfaceFrames(start, r, from, to);
    const a = animateUI(part.el, frames2, ms, surfaceEase);
    if (a) run.push(a);
    if (replace) animateUI(part.el, [{ opacity: 0.14 }, { opacity: 1 }], Math.min(ms, 245), surfaceEase);
  }
  const frames = surfaceFrames(from, to);
  frames[0].borderRadius = before.radius;
  frames[1].borderRadius = after.radius;
  const main = animateUI(el, frames, ms, surfaceEase, () => {
    if (surfaceRuns.get(el) !== run) return;
    surfaceRuns.delete(el);
    el.classList.remove("surface-moving");
  });
  if (main) run.push(main);
  return true;
}
function menuIn(box, rect) {
  const sheet = box.classList.contains("motion-sheet");
  const x = box.offsetLeft, y = box.offsetTop, w = box.offsetWidth, h = box.offsetHeight;
  const left = Math.min(w, Math.max(0, rect.left + rect.width / 2 - x));
  const top = Math.min(h, Math.max(0, rect.top + rect.height / 2 - y));
  const dx = left <= 0 ? -7 : left >= w ? 7 : 0, dy = top <= 0 ? -7 : top >= h ? 7 : 0;
  box.style.transformOrigin = sheet ? "50% 100%" : left + "px " + top + "px";
  box.style.setProperty("--menu-exit", "translate(" + dx + "px," + dy + "px) scale(.968)");
  const start = sheet ? "translateY(58%)" : "translate(" + dx + "px," + dy + "px) scale(.958)";
  const frames = sheet ? [{ transform: start }, { transform: "none" }] : [{ opacity: 0, transform: start }, { opacity: 1, offset: 0.36 }, { opacity: 1, transform: "none" }];
  animateUI(box, frames, sheet ? 295 : 195, "cubic-bezier(.2,.84,.24,1)");
}
function retire(root, kind) {
  const el = root.firstElementChild;
  if (!el) return;
  const previous = outgoing.get(kind);
  if (previous) {
    previous.remove();
    outgoing.delete(kind);
  }
  if (!moving() || el.querySelector("iframe,video,audio") || root.id === "toast" && !el.offsetHeight) {
    el.remove();
    return;
  }
  const box = kind === "modal" ? el.querySelector(".modal") : el;
  const sheet = box?.classList.contains("motion-sheet");
  const pos = el.getBoundingClientRect();
  const cs = getComputedStyle(box), transform = cs.transform, opacity = getComputedStyle(el).opacity;
  const bg = kind === "modal" ? getComputedStyle(el).backgroundColor : "";
  const end = sheet ? "translateY(102%)" : kind === "menu" || kind === "flyout" ? box.style.getPropertyValue("--menu-exit") || "scale(.968)" : kind === "toast" ? "translateY(6px)" : "translateY(7px) scale(.98)";
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  el.classList.add("leaving");
  if (kind === "toast") Object.assign(el.style, { position: "fixed", left: pos.left + "px", top: pos.top + "px", width: pos.width + "px", zIndex: "110" });
  el.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
  document.body.append(el);
  outgoing.set(kind, el);
  const zoom = box.returnImage?.();
  const endTime = zoom ? 235 : sheet ? 220 : kind === "modal" ? 140 : kind === "menu" ? 145 : 120;
  const cleanup = () => {
    el.remove();
    if (outgoing.get(kind) === el) outgoing.delete(kind);
  };
  if (kind === "modal" && !box.classList.contains("lightbox")) {
    animateUI(box, sheet ? [{ transform }, { transform: end }] : [{ transform, opacity: 1 }, { transform: end, opacity: 0 }], endTime, "cubic-bezier(.4,0,.75,1)");
    animateUI(el, [{ backgroundColor: bg || "rgba(0,0,0,0)" }, { backgroundColor: "rgba(0,0,0,0)" }], endTime, "ease-in", cleanup);
    return;
  }
  if (!box.classList.contains("lightbox")) animateUI(box, [{ transform }, { transform: end }], endTime, "cubic-bezier(.45,0,.75,.55)");
  animateUI(el, [{ opacity }, { opacity: 0 }], endTime, "ease-in", cleanup);
}
function cancelRetired(kind) {
  outgoing.get(kind)?.remove();
  outgoing.delete(kind);
}
function modalIn(dim, box, prior) {
  if (prior && morphSurface(box, prior, 310, true)) return;
  if (box.classList.contains("lightbox")) {
    animateUI(dim, [{ opacity: 0 }, { opacity: 1 }], 180);
    return;
  }
  const sheet = box.classList.contains("motion-sheet");
  const veil = getComputedStyle(dim).backgroundColor;
  animateUI(dim, [{ backgroundColor: "rgba(0,0,0,0)" }, { backgroundColor: veil }], 175, ease);
  const frames = sheet ? [{ transform: "translateY(65%)" }, { transform: "none" }] : [{ opacity: 0, transform: "translateY(10px) scale(.972)" }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: "none" }];
  animateUI(box, frames, sheet ? 260 : 220, "cubic-bezier(.2,.82,.22,1)");
}
function bindSheet(el, close, cls = "motion-sheet") {
  if (!matchMedia("(max-width:680px)").matches) return;
  el.classList.add(cls);
  const grip = document.createElement("div");
  grip.className = "sheet-handle";
  grip.setAttribute("aria-hidden", "true");
  el.prepend(grip);
  dragAxis(grip, "y", () => true, (pixels, velocity, final) => {
    const delta = moving() ? Math.max(0, pixels) : 0;
    el.style.translate = "0 " + delta + "px";
    if (!final) return;
    if (final === "end" && (pixels > Math.min(95, el.offsetHeight * 0.24) || pixels > 16 && velocity > 0.55)) return close();
    el.style.translate = "";
    animateUI(el, [{ translate: "0 " + delta + "px" }, { translate: "0 0" }], 235);
  });
}
function dragAxis(el, axis, allow, move) {
  let drag;
  const at = (e) => axis === "x" ? e.clientX : e.clientY;
  el.addEventListener("pointerdown", (e) => {
    if (drag || !e.isPrimary || e.button !== 0 || !allow(e)) return;
    drag = { id: e.pointerId, start: at(e), last: at(e), time: e.timeStamp, v: 0 };
    if (e.isTrusted) e.target.setPointerCapture(e.pointerId);
  });
  el.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    const now = at(e), dt = e.timeStamp - drag.time;
    if (!drag.moved && Math.abs(now - drag.start) < 5) return;
    drag.moved = true;
    if (dt > 0) {
      drag.v = (now - drag.last) / dt;
      drag.time = e.timeStamp;
      drag.last = now;
    }
    move(now - drag.start, drag.v, null);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(type, (e) => {
    if (drag?.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    if (type === "pointerup" && Math.abs(at(e) - d.start) > 9) {
      const guard = (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      };
      el.addEventListener("click", guard, { capture: true, once: true });
      setTimeout(() => el.removeEventListener("click", guard, true), 260);
    }
    move((type === "pointerup" ? at(e) : d.last) - d.start, e.timeStamp - d.time > 90 ? 0 : d.v, type === "pointerup" ? "end" : "cancel");
  });
}
const dropEdges = ["drop-before", "drop-after", "drop-left", "drop-right"];
function markEdge(el, edge) {
  const next = edge && "drop-" + edge;
  if (next && el.classList.contains(next)) return;
  const last = dropEdges.find((k) => el.classList.contains(k));
  if (last && next) el.classList.replace(last, next);
  else if (last) el.classList.remove(last);
  else if (next) el.classList.add(next);
}
function initMotion(pref) {
  const sync = () => motionPreference(pref.reduceMotion);
  sync();
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  const syncViewport = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    const h = Math.round(vv.height);
    document.documentElement.style.setProperty("--vvh", h + "px");
    document.documentElement.classList.toggle("kb-open", window.innerHeight - h > 120);
  };
  if (window.visualViewport) {
    syncViewport();
    window.visualViewport.addEventListener("resize", syncViewport, { passive: true });
    window.addEventListener("orientationchange", () => setTimeout(syncViewport, 120), { passive: true });
  }
  document.addEventListener("change", (e) => {
    if (e.target.matches("input.tick")) pulse(e.target);
  }, true);
  document.addEventListener("click", (e) => {
    if (e.detail === 0 && e.target.closest("button")) pulse(e.target.closest("button"));
  }, true);
  let source;
  function reset() {
    source?.classList.remove("motion-drag");
    source = null;
    document.querySelectorAll(".drop-before,.drop-after,.drop-over,.drop-left,.drop-right").forEach((el) => el.classList.remove("drop-before", "drop-after", "drop-over", "drop-left", "drop-right"));
  }
  document.addEventListener("dragstart", (e) => {
    source = e.target.closest(".db-row,.record-card,.record-list,.side-page,.block,.view-tab");
    requestAnimationFrame(() => source?.classList.add("motion-drag"));
  }, true);
  document.addEventListener("dragend", reset, true);
  document.addEventListener("drop", () => setTimeout(reset, 0), true);
  window.addEventListener("blur", () => {
    if (source) reset();
  });
}
function positions(root, selector, key) {
  if (!root || !moving() || !root.getClientRects().length) return null;
  const items = root.querySelectorAll(selector);
  if (items.length > 650) return null;
  const result = /* @__PURE__ */ new Map();
  for (const el of items) {
    const id = el.dataset[key];
    if (!id) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < -120 || r.top > innerHeight + 120 || r.right < 0 || r.left > innerWidth || !r.height) continue;
    if (result.size >= 90) break;
    result.set(id, { el, r });
  }
  return result;
}
function reorder(before, root, selector, key, duration = 270) {
  if (!before?.size) return;
  const after = positions(root, selector, key);
  if (!after) return;
  const tasks = [], fresh = [];
  let openedDown = false;
  for (const [id, { el, r }] of after) {
    const last = before.get(id);
    if (!last) {
      fresh.push(el);
      continue;
    }
    if (key === "row" && el.matches(".db-row")) {
      const a = last.el.querySelectorAll(".type-status,.type-select,.type-multi,.type-check");
      const b = el.querySelectorAll(".type-status,.type-select,.type-multi,.type-check");
      b.forEach((cell, i) => {
        if (a[i] && a[i].getAttribute("aria-label") !== cell.getAttribute("aria-label")) tasks.push(() => pulse(cell.querySelector(".tick,.tag")));
      });
    }
    const x = last.r.left - r.left, y = last.r.top - r.top;
    if (Math.abs(x) + Math.abs(y) < 1) continue;
    if (y < -8) openedDown = true;
    if (Math.abs(y) > innerHeight * 0.85 || Math.abs(x) > innerWidth * 0.82) tasks.push(() => reveal(el));
    else tasks.push(() => animateUI(el, [{ translate: x + "px " + y + "px" }, { translate: "0 0" }], duration));
  }
  fresh.forEach((el, i) => {
    if (openedDown) {
      const stagger = Math.min(i, 5) * 16;
      tasks.push(() => animateUI(el, [
        { opacity: 0, translate: "0 -6px" },
        { opacity: 0, translate: "0 -4px", offset: 0.28 },
        { opacity: 1, translate: "0 0" }
      ], Math.max(200, duration) + stagger));
    } else tasks.push(() => reveal(el, 0, 5, 190));
  });
  tasks.slice(0, 48).forEach((run) => run());
}
function editorPositions(root) {
  const doc = root?.querySelector(".doc");
  if (!doc) return null;
  return { page: doc.dataset.doc, blocks: positions(doc, ".block[data-bid]", "bid") };
}
function editorMove(before, root) {
  const doc = root?.querySelector(".doc");
  if (!doc || before?.page !== doc.dataset.doc || !before?.blocks) return;
  reorder(before.blocks, doc, ".block[data-bid]", "bid", 212);
  const ids = new Set([...doc.querySelectorAll(".block[data-bid]")].map((el) => el.dataset.bid));
  const removed = [];
  for (const [id, item] of before.blocks) {
    if (!ids.has(id) && !item.el.isConnected) removed.push(item);
  }
  if (removed.length === 1) {
    const { el, r } = removed[0];
    if (el.querySelector(".rich") && el.textContent && !el.querySelector("img,video,iframe,input:focus")) {
      const ghost = document.createElement("div");
      ghost.className = "block-exit";
      ghost.inert = true;
      ghost.textContent = el.querySelector(".rich").textContent;
      Object.assign(ghost.style, { left: r.x + "px", top: r.y + "px", width: r.width + "px", height: r.height + "px" });
      document.body.append(ghost);
      animateUI(ghost, [{ opacity: 0.55 }, { opacity: 0, translate: "0 -4px" }], 95, "ease-out", () => ghost.remove());
    }
  }
}
const indicators = /* @__PURE__ */ new WeakMap();
function viewBefore(root) {
  const tabs = root.querySelector(".db-tabs"), tab = tabs?.querySelector(".active");
  if (!moving()) return null;
  if (!tab) return { single: true, layout: root.className, rows: positions(root, "[data-row]", "row"), search: !!root.querySelector(".db-search") };
  const dot = indicators.get(tabs);
  return {
    id: tab.dataset.view,
    left: dot?.x.value ?? tab.offsetLeft,
    width: dot?.w.value ?? tab.offsetWidth,
    dot,
    layout: root.className,
    rows: positions(root, "[data-row]", "row"),
    search: !!root.querySelector(".db-search")
  };
}
function viewAfter(previous, root) {
  const tabs = root.querySelector(".db-tabs"), tab = tabs?.querySelector(".active");
  if (!previous || !moving()) return;
  if (!tab || previous.single) {
    if (root.className !== previous.layout) {
      reveal(root.querySelector(".db-toolbar"), 0, -3, 190);
      reveal(root.querySelector(".db-canvas"), 0, 5, 210);
    } else {
      reorder(previous.rows, root, "[data-row]", "row");
      if (!previous.search) {
        const sb = root.querySelector(".db-search");
        if (sb) {
          sb.style.transformOrigin = "right center";
          animateUI(sb, [{ opacity: 0.25, transform: "scaleX(.68) translateX(10px)" }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: "none" }], 195);
        }
      }
    }
    return;
  }
  const switched = previous.id !== tab.dataset.view;
  if (switched && !tab.offsetWidth) reveal(root.querySelector(".mobile-view"), 0, 2, 160);
  if (tab.offsetWidth && (switched || previous.dot)) {
    const x = tab.offsetLeft, w = tab.offsetWidth;
    if (switched) {
      if (x < tabs.scrollLeft) tabs.scrollLeft = x;
      if (x + w > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = x + w - tabs.clientWidth;
    }
    const marker = document.createElement("span");
    marker.className = "view-marker";
    marker.setAttribute("aria-hidden", "true");
    let pair = previous.dot;
    if (!pair) {
      pair = { marker };
      const paint = () => {
        pair.marker.style.transform = "translateX(" + pair.x.value + "px) scaleX(" + Math.max(0.01, pair.w.value / 100) + ")";
      };
      pair.x = spring(previous.left, paint, 32);
      pair.w = spring(previous.width, paint, 32);
    }
    pair.marker = marker;
    indicators.set(tabs, pair);
    tabs.classList.add("in-transit");
    tabs.append(marker);
    let pending = 2;
    const settle = () => {
      if (--pending) return;
      marker.remove();
      tabs.classList.remove("in-transit");
      indicators.delete(tabs);
    };
    pair.x.to(x, settle);
    pair.w.to(w, settle);
    if (marker.isConnected) marker.style.transform = "translateX(" + pair.x.value + "px) scaleX(" + pair.w.value / 100 + ")";
  }
  if (switched || root.className !== previous.layout) {
    const dx = tab.offsetLeft < previous.left ? -6 : 6;
    animateUI(root.querySelector(".db-canvas"), [{ opacity: 0.74, translate: dx + "px 0" }, { opacity: 1, translate: "0 0" }], 175);
  } else {
    reorder(previous.rows, root, "[data-row]", "row");
    if (!previous.search) {
      const sb = root.querySelector(".db-search");
      if (sb) {
        sb.style.transformOrigin = "right center";
        animateUI(sb, [{ opacity: 0.25, transform: "scaleX(.68) translateX(10px)" }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: "none" }], 195);
      }
    }
  }
}
let peekSurface = null;
const peekDrive = spring(0, (v) => {
  if (!peekSurface) return;
  const { panel, overlay, center } = peekSurface;
  const p = Math.max(0, Math.min(1, v));
  if (center) {
    overlay.style.opacity = "1";
    overlay.style.backgroundColor = "color-mix(in srgb,var(--veil) " + Math.round(p * 100) + "%,transparent)";
    panel.style.opacity = String(Math.min(1, p * 2.8));
    panel.style.transform = "translateY(" + (1 - p) * 12 + "px) scale(" + (0.968 + 0.032 * p) + ")";
  } else {
    overlay.style.opacity = "1";
    panel.style.opacity = "";
    panel.style.transform = "translateX(" + 100 * (1 - p) + "%)";
  }
}, 29);
function resetPeekStyle(panel, overlay) {
  panel.style.transform = "";
  panel.style.opacity = "";
  overlay.style.opacity = "";
  overlay.style.backgroundColor = "";
}
function peekIn(overlay, center, id, close, before, dir = 1) {
  const panel = overlay.querySelector(".peek-panel");
  const prior = peekSurface;
  const first = !prior || prior.closing;
  const swap = prior && prior.center !== center && !first;
  if (prior?.closing) prior.overlay.remove();
  peekSurface = { panel, overlay, center, id, rect: panel.getBoundingClientRect() };
  if (first || peekDrive.value !== 1) {
    const v = Math.max(0, Math.min(1, peekDrive.value));
    overlay.style.opacity = "1";
    if (center) {
      overlay.style.backgroundColor = "color-mix(in srgb,var(--veil) " + Math.round(v * 100) + "%,transparent)";
      panel.style.opacity = String(Math.min(1, v * 2.8));
      panel.style.transform = "translateY(" + (1 - v) * 12 + "px) scale(" + (0.968 + 0.032 * v) + ")";
    } else {
      panel.style.transform = "translateX(" + 100 * (1 - v) + "%)";
    }
    peekDrive.to(1, () => resetPeekStyle(panel, overlay));
  } else if (swap) {
    morphSurface(panel, before, 385);
    const veil = getComputedStyle(overlay).getPropertyValue("--veil");
    animateUI(overlay, [{ backgroundColor: center ? "transparent" : veil }, { backgroundColor: center ? veil : "transparent" }], 320, surfaceEase);
  } else if (prior.id !== id) reveal(panel.querySelector(".peek-scroll"), 0, dir < 0 ? -10 : 10, 215);
  const handle = panel.querySelector(".peek-bar");
  const edge = document.createElement("div");
  edge.className = "peek-edge";
  panel.append(edge);
  for (const el of [handle, edge]) dragAxis(el, "x", (e) => matchMedia("(max-width:680px)").matches && !e.target.closest("button"), (dx, speed, final) => {
    if (peekSurface?.panel !== panel) return;
    const width = panel.clientWidth || 1;
    if (moving()) peekDrive.set(1 - Math.min(1, Math.max(0, dx / width)), -Math.max(-4, Math.min(4, speed * 1e3 / width)));
    if (!final) return;
    if (final === "end" && (dx > width * 0.32 || dx > 32 && speed > 0.48)) close();
    else peekDrive.to(1, () => resetPeekStyle(panel, overlay));
  });
}
function peekOut(root, instant = false) {
  const current = peekSurface;
  if (!current) {
    root.replaceChildren();
    return;
  }
  if (current.closing && !instant) return;
  current.closing = true;
  const { overlay, panel } = current;
  endSurface(panel);
  overlay.inert = true;
  overlay.classList.add("leaving");
  for (const media of overlay.querySelectorAll("video,audio")) media.pause();
  const finish = () => {
    if (peekSurface === current) peekSurface = null;
    overlay.remove();
  };
  if (instant || panel.querySelector("iframe")) {
    peekDrive.set(0);
    finish();
  } else peekDrive.to(0, finish);
}
let sideProgress, desktopOffset, sideMobile;
function setupSideMotion(closeSide) {
  const root = document.querySelector("#workspace"), side = document.querySelector("#sidebar");
  const main = document.querySelector("#main"), shade = document.querySelector("#shade");
  sideProgress = spring(root.classList.contains("closed") ? 0 : 1, (v) => {
    side.style.transform = "translateX(" + (v - 1) * 100 + "%)";
    if (sideMobile) shade.style.opacity = String(v);
  }, 27);
  desktopOffset = spring(0, (x) => {
    main.style.translate = x + "px 0";
  }, 27);
  dragAxis(side, "x", (e) => matchMedia("(max-width:760px)").matches && e.pointerType === "touch" && !e.target.closest("input,textarea,select"), (dx, speed, final) => {
    sideMobile = true;
    const w = side.clientWidth || 1;
    if (dx > -7 && sideProgress.value === 1) return;
    if (moving()) sideProgress.set(Math.max(0, Math.min(1, 1 + dx / w)), Math.min(4, Math.max(-4, speed * 1e3 / w)));
    if (!final) return;
    if (final === "end" && (dx < -w * 0.3 || dx < -30 && speed < -0.52)) closeSide();
    else sideProgress.to(1, () => {
      side.style.transform = "";
      shade.style.opacity = "";
    });
  });
}
function slideSidebar(closed, small, instant = false) {
  const root = document.querySelector("#workspace"), side = document.querySelector("#sidebar");
  const main = document.querySelector("#main"), shade = document.querySelector("#shade");
  const was = root.classList.contains("closed"), floating = root.classList.contains("float");
  root.classList.remove("float");
  if (was === closed && !instant) return;
  const anchor = !small && !instant && moving() && main.querySelector(".bl-chat-page .bl-askbox, #scroll > .doc .page-header");
  const origin = anchor && anchor.offsetWidth ? anchor : main;
  const left = origin.getBoundingClientRect().left;
  sideMobile = small;
  if (floating) sideProgress?.set(1);
  root.classList.toggle("closed", closed);
  side.inert = false;
  function clean() {
    root.classList.remove("side-moving");
    side.style.transform = "";
    shade.style.opacity = "";
    side.inert = false;
  }
  if (!sideProgress || instant || !moving()) {
    sideProgress?.set(closed ? 0 : 1);
    desktopOffset?.set(0);
    main.style.translate = "";
    clean();
    return;
  }
  root.classList.add("side-moving");
  side.inert = closed;
  const value = sideProgress.value;
  side.style.transform = "translateX(" + (value - 1) * 100 + "%)";
  if (small) shade.style.opacity = String(value);
  sideProgress.to(closed ? 0 : 1, clean);
  if (!small) {
    const dx = left - origin.getBoundingClientRect().left + desktopOffset.value;
    desktopOffset.set(dx);
    desktopOffset.to(0, () => {
      main.style.translate = "";
    });
  }
}
function zoomImage(box, img, origin) {
  if (!origin || !moving()) return;
  const from = origin.getBoundingClientRect();
  if (!from.width || !from.height) return;
  function target(r) {
    const b = img.getBoundingClientRect();
    if (!b.width || !b.height) return null;
    return {
      translate: r.left - b.left + (r.width - b.width) / 2 + "px " + (r.top - b.top + (r.height - b.height) / 2) + "px",
      scale: String(Math.min(r.width / b.width, r.height / b.height)),
      opacity: 0.6
    };
  }
  const show = () => {
    if (!img.isConnected || box.closest(".leaving")) return;
    const start = target(from);
    if (start) animateUI(img, [start, { scale: "1", translate: "0 0", opacity: 1 }], 355);
  };
  if (img.complete && img.naturalWidth) show();
  else img.addEventListener("load", show, { once: true });
  box.returnImage = () => {
    if (!origin.isConnected || !moving() || !img.naturalWidth || img.style.transform) return false;
    const end = target(origin.getBoundingClientRect());
    if (!end) return false;
    animateUI(img, [{ scale: "1", translate: "0 0", opacity: 1 }, end], 220, "cubic-bezier(.32,0,.52,1)");
    return true;
  };
}
function holdToMove(source, kind, begin, move, release, cancel, menu) {
  source.addEventListener("touchstart", (event) => {
    const target = event.target;
    if (event.touches.length !== 1 || target.closest("a,input,select,textarea,video,audio,.touch-grip,.col-resize,.media-tools,.media-handle,.card-prop,.simple-table")) return;
    if (target.closest("button:not(.row-icon,.page-link)") || target.closest(".selecting-rows")) return;
    if (kind === "block" && (target.closest(".database,.code-block") || target.isContentEditable && source.contains(document.activeElement))) return;
    if (!getSelection()?.isCollapsed) return;
    const finger = event.touches[0], x = finger.clientX, y = finger.clientY;
    const controller = new AbortController(), signal = controller.signal;
    let held = false, moved = false;
    const cleanup = () => {
      clearTimeout(timer);
      controller.abort();
      source.classList.remove("hold-ready");
    };
    const abort = () => {
      cleanup();
      if (held) cancel();
    };
    const timer = setTimeout(() => {
      if (!source.isConnected || !getSelection()?.isCollapsed || !begin(finger)) return abort();
      held = true;
      source.classList.add("hold-ready");
    }, 420);
    const listen = (type, fn, passive = true) => window.addEventListener(type, fn, { capture: true, passive, signal });
    listen("touchstart", abort);
    listen("touchcancel", abort);
    listen("visibilitychange", abort);
    listen("blur", abort);
    listen("scroll", () => {
      if (!held) abort();
    });
    listen("contextmenu", (e) => {
      if (!source.contains(e.target)) return;
      if (!held && target.isContentEditable) return abort();
      e.preventDefault();
      e.stopPropagation();
    }, false);
    listen("touchmove", (e) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.identifier !== finger.identifier || !source.isConnected) return abort();
      if (!held) {
        if (Math.hypot(t.clientX - x, t.clientY - y) > 8) abort();
        return;
      }
      if (!e.cancelable) return abort();
      e.preventDefault();
      moved = move(t) || moved;
    }, false);
    listen("dragstart", (e) => {
      if (source.contains(e.target)) e.preventDefault();
    }, false);
    listen("touchend", (e) => {
      cleanup();
      if (!held) return;
      if (e.cancelable) e.preventDefault();
      const t = e.changedTouches[0];
      if (!source.isConnected || !t || t.identifier !== finger.identifier) return cancel();
      if (moved) release(t);
      else {
        cancel();
        menu(t);
      }
    }, false);
  }, { passive: true });
}
function touchMove(handle, source, kind, start, stop, selector, menu) {
  let down, mark, last, ghost, dragged = false, dragTime = 0, frame = 0, pan;
  const clear = () => {
    mark?.classList.remove("drop-before", "drop-after", "drop-over", "drop-left", "drop-right");
    mark = null;
  };
  const finish = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    pan = null;
    clear();
    ghost?.remove();
    ghost = null;
    last = null;
    down = null;
    if (dragged) {
      dragTime = performance.now();
      source.classList.remove("motion-drag");
      stop();
    }
  };
  handle.classList.add("touch-grip");
  handle.addEventListener("click", (e) => {
    if (dragged && e.detail && performance.now() - dragTime < 350) {
      dragged = false;
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }, true);
  handle.addEventListener("pointerdown", (e) => {
    if (down || !e.isPrimary || e.button !== 0) return;
    dragged = false;
    if (e.pointerType === "mouse") return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (e.isTrusted) handle.setPointerCapture(e.pointerId);
  });
  function move(e) {
    if (!dragged) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) return;
      dragged = true;
      start();
      source.classList.add("motion-drag");
      ghost = document.createElement("div");
      ghost.className = "move-preview";
      ghost.inert = true;
      ghost.textContent = (source.querySelector(".card-name,.row-name,.rich,.page-link-name,.db-title")?.textContent || handle.ariaLabel || "").slice(0, 56);
      if (!ghost.textContent) ghost.append(icon("grip", 16));
      document.body.append(ghost);
      reveal(ghost, 0, 6, 140);
    }
    ghost.style.transform = "translate3d(" + Math.min(innerWidth - ghost.offsetWidth - 6, Math.max(6, e.clientX - 30)) + "px," + Math.max(8, e.clientY - 54) + "px,0)";
    locate(e);
    const canvas = kind === "card" ? source.closest(".db-canvas") : source.closest(".db-vscroll");
    const scroll = source.closest(".db-vscroll,.board-cards-scroll,.scroller");
    const edge = (x, lo, hi) => x < lo + 36 ? Math.max(-1, (x - lo - 36) / 36) : Math.min(1, Math.max(0, (x - hi + 36) / 36));
    const horizontal = canvas?.getBoundingClientRect(), vertical = scroll?.getBoundingClientRect();
    const dx = canvas ? edge(e.clientX, horizontal.left, horizontal.right) : 0;
    const dy = scroll ? edge(e.clientY, vertical.top, vertical.bottom) : 0;
    if (!dx && !dy) {
      cancelAnimationFrame(frame);
      frame = 0;
      pan = null;
      return;
    }
    pan = { canvas, scroll, dx, dy, point: e, time: frame ? pan.time : performance.now() };
    if (!frame) frame = requestAnimationFrame(advance);
  }
  function advance(now) {
    if (!ghost || !source.isConnected) return finish();
    const { canvas, scroll, dx, dy, point, time } = pan;
    const step = Math.max(0, Math.min(32, now - time)) * 0.55;
    pan.time = now;
    const x = canvas?.scrollLeft, y = scroll?.scrollTop;
    if (dx) canvas.scrollLeft += Math.sign(dx) * Math.ceil(Math.abs(dx) * step);
    if (dy) scroll.scrollTop += Math.sign(dy) * Math.ceil(Math.abs(dy) * step);
    if (x === canvas?.scrollLeft && y === scroll?.scrollTop && step > 0) {
      frame = 0;
      return;
    }
    locate(point);
    frame = requestAnimationFrame(advance);
  }
  function locate(e) {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const next = hit?.closest(selector);
    if (mark !== next) clear();
    last = hit;
    if (!next || next === source || !next.isConnected || next.closest(".leaving")) return;
    if (kind === "simple" && next.closest(".simple-table") !== source) return;
    if (kind === "block" && next.closest("[data-doc]") !== source.closest("[data-doc]")) return;
    if (kind !== "block" && next.closest(".database") !== source.closest(".database")) return;
    mark = next;
    if (kind === "card" || kind === "simple") mark.classList.add("drop-over");
    else {
      const r = mark.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      markEdge(mark, before ? "before" : "after");
    }
  }
  function release(e) {
    try {
      if (dragged) locate(e);
      if (!dragged || !mark?.isConnected || !source.isConnected) return;
      const destination = kind === "card" ? last.closest(".record-card,.record-list") || mark : mark;
      destination.dispatchEvent(new MouseEvent("drop", { bubbles: kind === "card", cancelable: true, clientX: e.clientX, clientY: e.clientY }));
    } finally {
      finish();
    }
  }
  handle.addEventListener("pointermove", (e) => {
    if (down?.id === e.pointerId) move(e);
  });
  handle.addEventListener("pointerup", (e) => {
    if (down?.id === e.pointerId) release(e);
  });
  for (const event of ["pointercancel", "lostpointercapture"]) handle.addEventListener(event, (e) => {
    if (down?.id === e.pointerId) finish();
  });
  if (menu) holdToMove(source, kind, (t) => {
    if (down) return false;
    dragged = false;
    down = { x: t.clientX, y: t.clientY, id: null };
    return true;
  }, (t) => {
    move(t);
    return dragged;
  }, release, finish, menu);
}
function tableEdit(root, axis, action, index, from, apply) {
  const area = root.closest("[data-doc]");
  if (!area || !moving()) return apply();
  const host = root.closest("[data-bid]"), id = host?.dataset.bid;
  const container = area.closest(".scroller");
  if (!id || !container || root.querySelectorAll("td").length > 500) return apply();
  const cells = positions(root, "td[data-at]", "at");
  apply();
  const target = [...container.querySelectorAll(".block[data-bid]")].find((el) => el.dataset.bid === id);
  if (!target || !cells) return;
  const mapped = /* @__PURE__ */ new Map();
  for (const [key, data] of cells) {
    let [y, x] = key.split(":").map(Number);
    let i = axis === "row" ? y : x;
    if (action === "delete" && i === index) continue;
    if (action === "insert" && i >= index) i++;
    else if (action === "delete" && i > index) i--;
    else if (action === "move") {
      if (i === from) i = index;
      else if (i > from && i <= index) i--;
      else if (i >= index && i < from) i++;
    }
    mapped.set(axis === "row" ? i + ":" + x : y + ":" + i, data);
  }
  reorder(mapped, target, "td[data-at]", "at", 235);
}
function setupBack(canGo, go) {
  const bar = document.querySelector("#bar"), scroll = document.querySelector("#scroll");
  dragAxis(bar, "x", (e) => matchMedia("(max-width:760px)").matches && canGo() && !e.target.closest("button"), (dx, v, final) => {
    if (!canGo()) {
      scroll.style.translate = "";
      return;
    }
    const distance = moving() ? Math.max(0, Math.min(dx, innerWidth)) * 0.44 : 0;
    if (!final) {
      scroll.style.translate = distance + "px 0";
      return;
    }
    scroll.style.translate = "";
    if (final === "end" && (dx > innerWidth * 0.3 || dx > 30 && v > 0.5)) go();
    else if (distance) animateUI(scroll, [{ translate: distance + "px 0" }, { translate: "0 0" }], 215);
  });
}
export {animateUI, bindSheet, cancelRetired, databaseAfter, databaseBefore, dragAxis, editorMove, editorPositions, flashCopied, initMotion, markEdge, menuIn, modalIn, morphSurface, motionPreference, moving, peekIn, peekOut, positions, pulse, reorder, retire, reveal, setupBack, setupSideMotion, slideSidebar, spring, springStep, surfaceEase, surfaceFrames, surfaceState, tableEdit, touchMove, viewAfter, viewBefore, zoomImage}
