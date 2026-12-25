// Auto-generated from tests/browser-uploads.ts by ops/web-build.ts. Do not edit directly.
import { S } from "./state.js";
import { insertMedia } from "./media.js";
async function clip() {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d"), stream = canvas.captureStream(15);
  const recorder = new MediaRecorder(stream), chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise((resolve) => recorder.onstop = resolve);
  recorder.start();
  for (let i = 0; i < 12; i++) {
    const gradient = ctx.createLinearGradient(0, 0, 640, 360);
    gradient.addColorStop(0, "#34547d");
    gradient.addColorStop(1, "#9886a9");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = "#ffffff";
    ctx.font = "28px sans-serif";
    ctx.fillText("Boundless \xB7 " + (i + 1), 52, 92);
    await new Promise((resolve) => setTimeout(resolve, 70));
  }
  recorder.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  const type = recorder.mimeType.split(";")[0];
  return new File(chunks, "\u793A\u4F8B\u89C6\u9891 \xB7 \u7F16\u8F91\u6D4B\u8BD5." + type.split("/")[1], { type });
}
const controls = document.createElement("div");
window.addEventListener("pointerdown", (e) => {
  if (controls.contains(e.target)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
controls.style.cssText = "position:fixed;top:55px;right:14px;background:var(--pop);color:var(--text);border:1px solid var(--border);border-radius:6px;z-index:300;padding:6px;font:13px system-ui";
const report = document.createElement("span");
function action(name, fn) {
  const button = document.createElement("button");
  button.textContent = name;
  button.style.cssText = "padding:6px";
  button.onclick = fn;
  controls.append(button);
}
async function setup() {
  const video = await clip();
  if (!S.store || !S.doc) throw Error("Open an isolated test workspace first");
  const send = S.store.upload.bind(S.store);
  let release;
  S.store.upload = async (file, progress, signal) => {
    progress(0.37);
    report.textContent = "37% held";
    await new Promise((resolve, reject) => {
      release = (ok) => ok ? resolve() : reject(Error("\u6A21\u62DF\u7F51\u7EDC\u4E2D\u65AD"));
      signal.addEventListener("abort", () => {
        report.textContent = "Cancelled";
        reject(new DOMException("Abort", "AbortError"));
      }, { once: true });
    });
    const media = await send(file, progress, signal);
    report.textContent = "Sent";
    return media;
  };
  function sendEvent(method) {
    const input = document.querySelector(".media-picker-body") || Array.from(document.querySelectorAll("#main .rich")).at(-1);
    const dt = new DataTransfer();
    dt.items.add(video);
    const event = method === "paste" ? new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true });
    input.dispatchEvent(event);
  }
  action("Drop clip", () => sendEvent("drop"));
  action("Paste clip", () => sendEvent("paste"));
  action("Two clips", () => {
    const p = S.doc.pages[S.pageId];
    insertMedia(p, p.blocks.length - 1, [video, video]);
  });
  action("Send", () => release?.(true));
  action("Fail", () => release?.(false));
  controls.append(report);
  document.body.append(controls);
}
setup().catch((error) => {
  controls.textContent = error.message;
  document.body.append(controls);
});
