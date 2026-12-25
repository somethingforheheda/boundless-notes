// Auto-generated from web/panels.ts by ops/web-build.ts. Do not edit directly.
function panelViewport() {
  const v = window.visualViewport;
  return { left: v?.offsetLeft || 0, top: v?.offsetTop || 0, width: v?.width || innerWidth, height: v?.height || innerHeight };
}
const fit = (x, min, max) => Math.max(min, Math.min(x, max));
function panelPosition(r, view, width, height, opts = {}) {
  const pad = 8, gap = opts.gap ?? 5;
  const minX = view.left + pad, minY = view.top + pad;
  const right = view.left + view.width - pad, bottom = view.top + view.height - pad;
  const maxWidth = Math.max(0, right - minX);
  width = Math.min(width, maxWidth);
  let maxHeight = Math.max(0, bottom - minY);
  const roomBelow = bottom - r.bottom - gap, roomAbove = r.top - gap - minY;
  const leftFits = r.left - gap - width >= minX, rightFits = r.right + gap + width <= right;
  const oversize = height > Math.max(roomBelow, roomAbove);
  const side = !!opts.side || !!opts.beside && rightFits || !opts.over && oversize && (leftFits || rightFits);
  let left = opts.align === "right" ? r.right - width : opts.align === "center" ? r.left + (r.width - width) / 2 : r.left;
  let top = r.bottom + gap;
  if (side) {
    left = rightFits && (!leftFits || opts.side || opts.beside || opts.align !== "right") ? r.right + gap : r.left - width - gap;
    top = r.top + (opts.sideOffset || 0);
  } else if (opts.over) top = r.top;
  else {
    if (oversize && opts.reserve && Math.max(roomBelow, roomAbove) >= 132) maxHeight = Math.min(maxHeight, Math.max(roomBelow, roomAbove));
    if (opts.above && height <= roomAbove || height > roomBelow && roomAbove > roomBelow)
      top = r.top - Math.min(height, maxHeight) - gap;
  }
  return {
    left: fit(left + (opts.x || 0), minX, right - width),
    top: fit(top + (opts.y || 0), minY, bottom - Math.min(maxHeight, height)),
    maxWidth,
    maxHeight
  };
}
const panels = [];
const frozen = /* @__PURE__ */ new Set();
function guard(event) {
  const front = panels.at(-1);
  if (!front || event.ctrlKey || event.metaKey || event.touches?.length > 1 || !event.cancelable) return;
  const target = event.target;
  if (target instanceof Node && front.contains(target)) return;
  if (event.type === "keydown") {
    if (event.isComposing || !["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "].includes(event.key)) return;
    const el = target instanceof Element ? target : target?.parentElement;
    if (el?.closest?.("input,textarea,[contenteditable=true],[contenteditable=plaintext-only]") || event.key === " " && el?.closest?.("button,[role=button]")) return;
  }
  event.preventDefault();
}
const guarded = ["wheel", "touchmove", "keydown"];
function lockPanel(panel) {
  if (!panels.length) {
    for (const type of guarded) window.addEventListener(type, guard, { capture: true, passive: false });
    const nodes = document.querySelectorAll(".scroller,.side-list,.peek-scroll,.bl-draft-body,.bl-pane-body");
    const active = Array.from(nodes).filter((el) => !panel.contains(el) && el.scrollHeight > el.clientHeight);
    for (const el of active) {
      el.dataset.panelLock = el.offsetWidth > el.clientWidth ? "gutter" : "overlay";
      frozen.add(el);
    }
  }
  panels.push(panel);
  return () => {
    const i = panels.indexOf(panel);
    if (i < 0) return;
    panels.splice(i, 1);
    if (panels.length) return;
    for (const type of guarded) window.removeEventListener(type, guard, true);
    for (const el of frozen) delete el.dataset.panelLock;
    frozen.clear();
  };
}
export {lockPanel, panelPosition, panelViewport}
