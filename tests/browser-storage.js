// Auto-generated from tests/browser-storage.ts by ops/web-build.ts. Do not edit directly.
import { NotebookStore, workspaceDelta } from "./storage.js";
import { workspace, newPage, block, validateDoc, display, delimited, pages } from "./model.js";
import { readZip, writeZip } from "./archive.js";
import { exportEntries, prepareMigration, saveMigration } from "./migration.js";
import { fileInput } from "./ui.js";
import { parseMarkdown } from "./rich.js";
import { toMarkdown } from "./transfer.js";
import { sendFiles, previewNode } from "./media.js";
import { S } from "./state.js";
const report = document.querySelector("#report");
const start = document.querySelector("#start");
function check(condition, description) {
  if (!condition) throw Error(description);
  report.textContent += "PASS  " + description + "\n";
}
start.onclick = async () => {
  start.disabled = true;
  try {
    const store = await NotebookStore.open();
    const head = await store.load();
    report.textContent = store.config.mode + " \xB7 Browser file and workspace checks\n";
    if (head.doc && head.doc.name !== "Boundless QA") throw Error("Existing workspace \u2014 choose another isolated test port");
    const doc = workspace();
    doc.name = "Boundless QA";
    const p = newPage("Browser test");
    doc.pages[p.id] = p;
    doc.home = p.id;
    const bytes = new Uint8Array(9 * 1024 * 1024 + 137);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + i % 13) % 239;
    const binary = new File([bytes], "sample.bin", { type: "application/octet-stream" });
    let progress = 0;
    const file = await store.upload(binary, (n) => progress = n);
    check(progress === 1 && file.size === binary.size, "9 MiB upload and progress");
    const blob = await store.blob(file.asset), got = new Uint8Array(await blob.arrayBuffer());
    check(got.length === bytes.length && bytes.every((v, i) => got[i] === v), "binary round trip");
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#3399ff";
    ctx.fillRect(0, 0, 32, 24);
    const png = new File([await new Promise((resolve) => canvas.toBlob(resolve, "image/png"))], "test.png", { type: "image/png" });
    S.store = store;
    const transfer = new DataTransfer();
    transfer.items.add(png);
    let selected = null, cancelled = null;
    const control = fileInput("image/*", false, false, (files) => selected = files);
    document.body.append(control);
    control.files = transfer.files;
    control.dispatchEvent(new Event("change"));
    const other = fileInput("", true, false, (files) => cancelled = files);
    document.body.append(other);
    other.dispatchEvent(new Event("cancel"));
    check(!control.isConnected && !other.isConnected && selected[0].name === "test.png" && !cancelled.length, "file input change and cancellation with generated files");
    let image;
    await sendFiles(selected, (files) => image = files[0]);
    check(!!image?.asset && !document.querySelector(".upload-progress") && !S.uploads, "file picker callback, upload queue and progress cleanup");
    const photo = new Image();
    photo.src = await store.url(image);
    await photo.decode();
    check(photo.naturalWidth === 32 && photo.naturalHeight === 24, "PNG upload and decode");
    const inline = previewNode(image, "image", { eager: true });
    await new Promise((resolve, reject) => {
      inline.onload = resolve;
      inline.onerror = () => reject(Error("inline image load"));
      document.body.append(inline);
    });
    check(inline.naturalWidth === 32 && inline.naturalHeight === 24, "editor inline image renderer");
    inline.remove();
    if (store.private) {
      const url = store.url.bind(store), revision = store.revision.bind(store);
      let checks = 0;
      try {
        store.url = async (m) => checks < 2 ? "/missing-preview.png" : url(m);
        store.revision = async () => {
          if (++checks === 1) throw Error("simulated tunnel interruption");
          return revision();
        };
        const images = Array.from({ length: 3 }, () => previewNode(image, "image", { eager: true }));
        await Promise.all(images.map((node) => new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("Preview recovery timeout")), 14e3);
          node.onload = () => {
            clearTimeout(timeout);
            resolve();
          };
          document.body.append(node);
        })));
        check(checks === 2 && !S.disconnected && images.every((node) => node.naturalWidth === 32) && !document.querySelector(".media-error"), "three previews recover after one shared probe and reconnect");
        images.forEach((node) => node.remove());
      } finally {
        store.url = url;
        store.revision = revision;
      }
    }
    p.blocks = [block("image", "", { media: image }), block("file", "", { media: file })];
    const saved = await store.commit(head.rev, doc, "QA initial save");
    check(saved.rev === head.rev + 1, "initial workspace save");
    const restored = await store.load();
    check(restored.doc.pages[p.id].blocks[0].media.asset === image.asset, "attachment survives load");
    const next = structuredClone(doc);
    next.pages[p.id].title = "Edited";
    const changed = await store.commit(saved.rev, next, "QA edit", doc);
    check(changed.rev === saved.rev + 1 && Object.keys(workspaceDelta(doc, next)).length === 1, "incremental edit");
    check((await store.commit(saved.rev, doc, "stale")).conflict, "stale writes rejected");
    check((await store.load(saved.rev)).doc.pages[p.id].title === "Browser test", "version history");
    const archive = await store.backup(next);
    const imported = validateDoc(await store.importBackup(archive));
    check(imported.pages[p.id].blocks.length === 2, "portable .ink import");
    const restoredBinary = await store.blob(imported.pages[p.id].blocks[1].media.asset);
    check(restoredBinary.size === binary.size, "attachment restored from .ink");
    const readable = exportEntries(next, pages(next), toMarkdown, display, delimited, (key) => store.blob(key));
    const zip = await writeZip(readable);
    const staged = await prepareMigration(await readZip(zip), "Test import", parseMarkdown);
    check(staged.notes === 1 && staged.media.length === 2 && !staged.unresolved, "Markdown and media ZIP export, parse and preview");
    const copy = await saveMigration(staged, store);
    const recovered = copy.pages[staged.root.blocks[0].page];
    check(recovered.title === "Edited" && recovered.blocks[0].type === "image" && (await store.blob(recovered.blocks[1].media.asset)).size === binary.size, "ZIP media restore and storage verification");
    const table = parseMarkdown("| Heading | Cell |\n| --- | --- |\n| A\\|B | One<br>Two |")[0];
    check(table.cells[1].length === 2 && table.cells[1][0] === "A|B" && table.cells[1][1] === "One<br>Two", "Markdown escaped table delimiters and multiline cells");
    store.release();
    document.querySelector("h1").textContent = "All storage checks passed";
  } catch (error) {
    document.querySelector("h1").textContent = "Check failed";
    report.textContent += "FAIL  " + error.message;
  } finally {
    start.disabled = false;
  }
};
