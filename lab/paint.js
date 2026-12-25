// Auto-generated from lab/paint.ts by ops/web-build.ts. Do not edit directly.
const label = document.createElement("output");
label.setAttribute("aria-label", "\u672C\u673A\u8F93\u5165\u6D4B\u91CF");
Object.assign(label.style, {
  position: "fixed",
  right: "80px",
  bottom: "15px",
  zIndex: "1000",
  font: "12px system-ui",
  color: "var(--label)",
  background: "var(--bg)",
  border: "1px solid var(--border)",
  borderRadius: "9px",
  padding: "7px",
  pointerEvents: "none"
});
document.body.append(label);
const observations = [];
function show() {
  if (!observations.length) {
    label.textContent = "\u672C\u673A\u6D4B\u91CF \xB7 \u7B49\u5F85\u952E\u5165";
    return;
  }
  const ordered = observations.slice().sort((a, b) => a - b);
  const measured = (p) => ordered[Math.ceil(p * ordered.length) - 1].toFixed(1);
  label.textContent = "\u8F93\u5165 " + ordered.length + " \u6B21 \xB7 P50 " + measured(0.5) + " ms \xB7 P95 " + measured(0.95) + " ms";
}
show();
document.addEventListener(
  "beforeinput",
  (e) => {
    const target = e.target;
    if (!e.isTrusted || document.hidden || !target?.closest(".rich,.page-title")) return;
    const start = performance.now();
    requestAnimationFrame(
      () => setTimeout(() => {
        if (document.hidden) return;
        observations.push(performance.now() - start);
        if (observations.length > 400) observations.shift();
        show();
      }, 0)
    );
  },
  true
);
