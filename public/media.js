// Auto-generated from web/media.ts by ops/web-build.ts. Do not edit directly.
import {S, change, typing, title, finishUpload, checkConnection} from './state.js'
import {safeURL, clamp, importedCaption} from './model.js'
import {placeUploads, uploadEntry, findUploads} from './uploads.js'
import {$, $$, h, div, span, btn, ib, item, note, line, grow, icon, input, pop, pos, modal, dismiss, closeModal, promptText, fail, L, stop, download, pickFiles, dragResize, sizeText, focusSoon} from './ui.js'
import {zoomImage, reveal, animateUI} from './motion.js'
const types = { image: ["\u56FE\u7247", "Image", "image/*"], video: ["\u89C6\u9891", "Video", "video/*"], audio: ["\u97F3\u9891", "Audio", "audio/*"], file: ["\u6587\u4EF6", "File", ""] };
const fileIcon = (k) => k === "file" ? "clip" : k;
const kindName = (k) => L(...types[k]);
function mediaKind(m) {
  let type = m?.mime?.split("/")[0] || m?.type?.split("/")[0];
  if (["video", "image", "audio"].includes(type)) return type;
  const path = (m?.url || m?.name || "").split(/[?#]/)[0];
  if (/\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(path)) return "image";
  if (/\.(webm|mp4|mov|m4v|ogv)$/i.test(path) || embedURL(path)) return "video";
  if (/\.(mp3|m4a|ogg|wav|aac|flac)$/i.test(path)) return "audio";
  return "file";
}
function embedURL(text) {
  if (!/^https?:\/\//i.test(text)) return "";
  try {
    const u = new URL(text);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
      const id = host === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v") || u.pathname.match(/^\/(?:embed|shorts)\/([\w-]+)/)?.[1];
      if (/^[\w-]{11}$/.test(id)) return "https://www.youtube-nocookie.com/embed/" + id;
    }
    if (["vimeo.com", "player.vimeo.com"].includes(host)) {
      const id = u.pathname.match(/\/(\d+)(?:\/|$)/)?.[1];
      if (id) return "https://player.vimeo.com/video/" + id;
    }
    if (["bilibili.com", "player.bilibili.com"].includes(host)) {
      const id = u.pathname.match(/\/(BV\w+)/)?.[1] || u.searchParams.get("bvid") || "";
      if (/^BV[A-Za-z0-9]+$/.test(id)) return "https://player.bilibili.com/player.html?bvid=" + id + "&autoplay=0";
    }
  } catch {
  }
  return "";
}
function urlMedia(text, kind) {
  const url = safeURL(text);
  if (!url) throw Error(L("\u8BF7\u8F93\u5165\u6709\u6548\u7684\u7F51\u5740", "Enter a valid URL"));
  const u = new URL(url);
  if (kind !== "file" && u.protocol !== "https:") throw Error(L("\u5D4C\u5165\u5A92\u4F53\u8BF7\u4F7F\u7528 HTTPS \u94FE\u63A5", "Use an HTTPS media link"));
  let name = u.hostname;
  try {
    name = decodeURIComponent(u.pathname.split("/").filter(Boolean).at(-1) || name);
  } catch {
  }
  const media = { url, name, mime: kind === "file" ? "application/octet-stream" : kind + "/*" };
  if (kind === "file") {
    const detected = mediaKind(media);
    if (detected !== "file") media.mime = detected + "/*";
  }
  return media;
}
function linkMedia(text, kind) {
  return urlMedia(text, kind);
}
async function sendFiles(files, callback) {
  if (!files?.length) return;
  const abort = new AbortController();
  const progress = h("progress", { max: 1, value: 0 }), text = span("truncate", ""), pct = span("meta", "");
  const info = div("upload-progress", div("row", icon("upload", 16), text, grow(), pct, ib("x", L("\u53D6\u6D88\u4E0A\u4F20", "Cancel upload"), () => abort.abort(), "tiny", 14)), progress);
  document.body.append(info);
  S.uploads = (S.uploads || 0) + 1;
  const result = [];
  try {
    for (const file of files) {
      if (abort.signal.aborted) break;
      text.textContent = (files.length > 1 ? result.length + 1 + "/" + files.length + " \xB7 " : "") + file.name;
      progress.value = 0;
      pct.textContent = sizeText(file.size);
      const saved = await S.store.upload(file, (n) => {
        progress.value = n;
        pct.textContent = Math.round(n * 100) + "%";
      }, abort.signal);
      result.push(saved);
    }
  } catch (e) {
    fail(e);
  } finally {
    info.remove();
    S.uploads--;
  }
  if (result.length) callback(result);
}
function mediaPicker(target, kind, callback, opts = {}) {
  const r = pos(target);
  const receive = (files) => opts.onFiles ? opts.onFiles(files) : sendFiles(files, callback);
  let tab = opts.tab || "upload";
  function show() {
    const switcher = div(
      "tabs",
      ...[["upload", L("\u4E0A\u4F20", "Upload")], ["url", L("\u5D4C\u5165\u94FE\u63A5", "Embed link")]].map(([key, name]) => btn(null, name, () => {
        tab = key;
        show();
      }, "tab-btn " + (tab === key ? "selected" : "")))
    );
    const body = div("media-picker-body");
    let focus;
    if (tab === "upload") {
      const choose = btn(null, opts.multiple ? L("\u9009\u62E9\u6587\u4EF6", "Choose files") : L("\u9009\u62E9", "Choose ") + kindName(kind), async () => {
        const files = await pickFiles(types[kind][2], opts.multiple);
        if (!files.length) return;
        dismiss();
        await receive(files);
      }, "btn primary wide-btn");
      const hint = note(L("\u6216\u5C06\u6587\u4EF6\u62D6\u5230\u8FD9\u91CC", "Or drag a file here") + (S.store.config.maxFile ? " \xB7 " + sizeText(S.store.config.maxFile) : S.store.private ? L("\u3002\u5927\u6587\u4EF6\u4E2D\u65AD\u540E\uFF0C\u91CD\u9009\u540C\u4E00\u6587\u4EF6\u53EF\u7EED\u4F20\u3002", ". Re-select an interrupted large file to resume.") : ""));
      body.append(choose, hint);
      body.ondragover = (e) => {
        stop(e);
        body.classList.add("drop-over");
      };
      body.ondragleave = () => body.classList.remove("drop-over");
      body.ondrop = (e) => {
        stop(e);
        dismiss();
        receive([...e.dataTransfer.files].slice(0, opts.multiple ? void 0 : 1));
      };
    } else {
      const save = () => {
        try {
          const media = urlMedia(field2.value, kind);
          dismiss();
          callback([media]);
        } catch (e) {
          fail(e);
        }
      };
      const field2 = input("", L("\u7C98\u8D34\u94FE\u63A5\u2026", "Paste a link\u2026"), null, { onkeydown: (e) => {
        if (e.key === "Enter") {
          stop(e);
          save();
        }
      } });
      focus = field2;
      body.append(field2, btn(null, L("\u5D4C\u5165", "Embed ") + kindName(kind), save, "btn primary wide-btn"));
      if (kind === "video") body.append(note(L("\u652F\u6301\u89C6\u9891\u76F4\u94FE\u3001\u54D4\u54E9\u54D4\u54E9\u3001YouTube \u548C Vimeo\u3002", "Use a direct video URL, Bilibili, YouTube or Vimeo.")));
    }
    pop(r, [switcher, body, opts.footer], { width: 410, focus, align: opts.align || "center" });
  }
  show();
}
async function saveMedia(m) {
  if (m.url) {
    const url = safeURL(m.url);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  } else if (m.asset) {
    const url = await S.store.url(m);
    download(url, m.name || "attachment");
  }
}
const pendingPreviews = /* @__PURE__ */ new Map();
let retryTimer = null, retryDelay = 1e3;
function resumePreviews() {
  clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = 1e3;
  const jobs2 = [...pendingPreviews.values()];
  pendingPreviews.clear();
  for (const job of jobs2) job.retry();
}
function schedulePreviews() {
  if (retryTimer || !pendingPreviews.size) return;
  retryTimer = setTimeout(async () => {
    for (const item2 of pendingPreviews.keys()) if (!item2.isConnected) pendingPreviews.delete(item2);
    if (!pendingPreviews.size) {
      retryTimer = null;
      retryDelay = 1e3;
      return;
    }
    if (await checkConnection()) {
      resumePreviews();
    } else {
      for (const { label: label2 } of pendingPreviews.values()) label2.textContent = L("\u8FDE\u63A5\u5DF2\u65AD\u5F00\uFF0C\u7B49\u5F85\u91CD\u8FDE", "Waiting for the private connection");
      retryTimer = null;
      retryDelay = Math.min(12e3, retryDelay * 2);
      schedulePreviews();
    }
  }, retryDelay);
}
if (typeof document !== "undefined") document.addEventListener("ink:reconnected", resumePreviews);
function previewNode(m, kind = mediaKind(m), options = {}) {
  const alt = options.alt || m.name || "";
  const external = kind === "video" && embedURL(m.url);
  if (external && !options.thumb) {
    return h("iframe", { class: "video-embed", loading: "lazy", src: external, title: alt, allow: "fullscreen; picture-in-picture; encrypted-media", allowfullscreen: "", referrerpolicy: "no-referrer", sandbox: "allow-scripts allow-same-origin allow-presentation" });
  }
  if (kind === "file" || external) return btn(fileIcon(kind), m.name || L("\u9644\u4EF6", "Attachment"), () => saveMedia(m).catch(fail), "file-preview");
  const node = kind === "image" ? h("img", { alt, draggable: false, loading: options.eager ? "eager" : "lazy", decoding: "async", referrerpolicy: "no-referrer" }) : h(kind, { controls: !options.thumb, preload: "metadata", playsinline: "", muted: !!options.thumb, "aria-label": alt });
  node.className = "media-object " + (options.thumb ? "thumbnail" : "");
  if (!options.thumb && ["image", "video"].includes(kind) && Number.isFinite(m.ratio) && m.ratio > 0) node.style.aspectRatio = "auto " + m.ratio;
  let attempts = 0, card = null;
  const load = async () => {
    try {
      const url = await S.store.url(m);
      if (!url) {
        unavailable();
        return;
      }
      node.src = url;
    } catch {
      unavailable();
    }
  };
  const retry = () => {
    if (!card) return;
    pendingPreviews.delete(card);
    if (!card.isConnected) return;
    card.replaceWith(node);
    card = null;
    load();
  };
  function unavailable() {
    if (card || !node.parentNode) return;
    const auto = S.store.private && m.asset && !m.url && attempts++ < 3;
    const label2 = span("", auto ? L("\u6B63\u5728\u91CD\u8BD5\u52A0\u8F7D", "Retrying preview") : L("\u9884\u89C8\u52A0\u8F7D\u5931\u8D25", "Preview unavailable"));
    const manual = () => {
      attempts = 0;
      retry();
    };
    card = options.thumb ? btn(fileIcon(kind), "", manual, "tiny", L("\u91CD\u65B0\u52A0\u8F7D", "Retry")) : div(
      "media-error",
      icon("alert", 18),
      label2,
      btn("refresh", L("\u91CD\u8BD5", "Retry"), manual, "btn border small"),
      btn("download", L("\u6253\u5F00\u539F\u6587\u4EF6", "Open original"), () => saveMedia(m).catch(fail), "btn border small")
    );
    node.replaceWith(card);
    if (auto) {
      pendingPreviews.set(card, { retry, label: label2 });
      schedulePreviews();
    }
  }
  node.addEventListener("error", unavailable);
  node.addEventListener(kind === "image" ? "load" : "loadedmetadata", () => {
    attempts = 0;
  });
  if (kind !== "image" && !options.thumb) {
    const key = "play:" + String(m.asset || m.url);
    node.addEventListener("loadedmetadata", () => {
      try {
        const saved = Number(sessionStorage.getItem(key));
        if (saved > 1 && saved < node.duration - 1) node.currentTime = saved;
      } catch {
      }
    });
    node.addEventListener("timeupdate", () => {
      try {
        if (!node.paused) sessionStorage.setItem(key, String(node.currentTime));
      } catch {
      }
    });
    node.addEventListener("ended", () => {
      try {
        sessionStorage.removeItem(key);
      } catch {
      }
    });
  }
  load();
  return node;
}
function lightbox(media, index = 0, kind, origin = null) {
  const items = Array.isArray(media) ? media : [media];
  const m = items[index], type = kind || mediaKind(m);
  const content = previewNode(m, type, { eager: true });
  let zoom = 1, rotation = 0, dx = 0, dy = 0;
  const scale = span("zoom-display", "100%");
  const draw = () => {
    content.style.transform = "translate(" + dx + "px," + dy + "px) rotate(" + rotation + "deg) scale(" + zoom + ")";
    scale.textContent = Math.round(zoom * 100) + "%";
  };
  const zoomBy = (n) => {
    zoom = clamp(zoom + n, 0.25, 6);
    if (zoom <= 1) {
      dx = dy = 0;
    }
    draw();
  };
  const navigate = (n) => lightbox(items, (index + n + items.length) % items.length);
  const imageTools = type === "image" ? [ib("minus", L("\u7F29\u5C0F", "Zoom out"), () => zoomBy(-0.25)), btn(null, scale, () => {
    zoom = 1;
    dx = dy = 0;
    rotation = 0;
    draw();
  }, "btn small"), ib("plus", L("\u653E\u5927", "Zoom in"), () => zoomBy(0.25)), ib("refresh", L("\u65CB\u8F6C", "Rotate"), () => {
    rotation += 90;
    draw();
  })] : null;
  if (type === "image") {
    content.ondblclick = () => zoomBy(zoom > 1 ? 1 - zoom : 1);
    content.onwheel = (e) => {
      stop(e);
      zoomBy(e.deltaY < 0 ? 0.15 : -0.15);
    };
    const endPan = () => {
      content.onpointermove = null;
      content.onpointerup = null;
      content.onpointercancel = null;
      content.onlostpointercapture = null;
    };
    content.onpointerdown = (e) => {
      if (e.button !== 0) return;
      const x = e.clientX - dx, y = e.clientY - dy;
      content.setPointerCapture?.(e.pointerId);
      content.onpointermove = (ev) => {
        dx = ev.clientX - x;
        dy = ev.clientY - y;
        draw();
      };
      content.onpointerup = endPan;
      content.onpointercancel = endPan;
      content.onlostpointercapture = endPan;
    };
  }
  const onKey = (e) => {
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (type === "image") {
      if (["+", "=", "-"].includes(e.key)) {
        stop(e);
        zoomBy(e.key === "-" ? -0.25 : 0.25);
        return;
      }
      if (e.key === "0") {
        stop(e);
        zoom = 1;
        dx = dy = 0;
        rotation = 0;
        draw();
        return;
      }
      if (e.key === "r" || e.key === "R") {
        stop(e);
        rotation += 90;
        draw();
        return;
      }
    }
    if (items.length > 1 && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
      stop(e);
      navigate(e.key === "ArrowLeft" ? -1 : 1);
    }
  };
  const stage = div("lightbox-stage", content);
  stage.onclick = (e) => {
    if (e.target === stage) closeModal();
  };
  const counter = items.length > 1 ? span("meta", `${index + 1} / ${items.length}`) : null;
  const box = modal([
    div(
      "lightbox-bar",
      span("truncate", m.name),
      counter,
      grow(),
      imageTools,
      ib(m.url ? "external" : "download", L("\u6253\u5F00\u539F\u6587\u4EF6", "Open original"), () => saveMedia(m).catch(fail)),
      ib("x", L("\u5173\u95ED", "Close"), closeModal)
    ),
    stage,
    items.length > 1 ? [ib("left", L("\u4E0A\u4E00\u4E2A", "Previous"), () => navigate(-1), "prev"), ib("right", L("\u4E0B\u4E00\u4E2A", "Next"), () => navigate(1), "next")] : null
  ], { cls: "lightbox", width: innerWidth, focus: false, title: m.name, close: () => document.removeEventListener("keydown", onKey) });
  document.addEventListener("keydown", onKey);
  if (type === "image") zoomImage(box, content, origin);
}
function fileList(media, changeList) {
  const files = media || [];
  return div("file-list", files.map((m, i) => {
    const kind = mediaKind(m);
    return div(
      "file-row",
      btn(null, [kind === "image" ? previewNode(m, kind, { thumb: true }) : icon(fileIcon(kind), 18), span("truncate", m.name)], (e, t) => lightbox(files, i, kind, $("img", t)), "file-name"),
      grow(),
      ib(m.url ? "external" : "download", L("\u4E0B\u8F7D", "Download"), () => saveMedia(m).catch(fail), "tiny", 16),
      changeList ? ib("x", L("\u79FB\u9664", "Remove"), () => changeList(files.filter((_, j) => i !== j)), "tiny", 16) : null
    );
  }));
}
function pickBlockMedia(target, p, b) {
  const locate = () => {
    const page = S.doc.pages[p.id], slot = page?.blocks.find((x) => x.id === b.id);
    if (slot && !page.locked && slot.type === b.type) return { page, slot };
  };
  mediaPicker(target, b.type, ([file]) => {
    const match = locate();
    if (!match) return;
    const { page, slot } = match;
    change(title(page), () => {
      delete slot.upload;
      slot.media = file;
      if (slot.type !== "file" && mediaKind(file) !== "file") slot.type = mediaKind(file);
    }, true, page);
  }, { onFiles: (files) => {
    const match = locate();
    if (match) insertMedia(match.page, match.page.blocks.indexOf(match.slot), files, { target: b.id });
  } });
}
function mediaBlock(p, b, locked) {
  const m = b.media, kind = b.type;
  if (b.upload) return uploadSlot(p, b, locked);
  const replace = (target) => pickBlockMedia(target, p, b);
  if (!m) return btn(fileIcon(kind), L("\u6DFB\u52A0", "Add ") + kindName(kind), (e, t) => !locked && replace(t), "upload-btn");
  const view = div("media-wrap align-" + (b.align || "center"));
  const figure = h("figure", { class: "media-figure media-" + kind, style: { width: clamp(+b.width || 100, 12, 100) + "%" } });
  const following = p.blocks[p.blocks.indexOf(b) + 1];
  const generated = p.notionLayout && importedCaption(b, following);
  let caption = h("figcaption", {
    contenteditable: locked ? "false" : "plaintext-only",
    "data-placeholder": L("\u6DFB\u52A0\u8BF4\u660E\u2026", "Write a caption\u2026"),
    hidden: !b.caption || !!generated,
    oninput: () => typing(p, b.id + "caption", () => b.caption = caption.innerText),
    onkeydown: (e) => {
      if (!e.isComposing && e.key === "Enter" && !e.shiftKey) {
        stop(e);
        caption.blur();
      }
    },
    onblur: () => {
      caption.hidden = !caption.innerText;
    }
  }, generated ? "" : b.caption || "");
  function menu(target) {
    pop(target, [
      !locked && ["image", "video"].includes(kind) ? [div("choices", ...["Left", "Center", "Right"].map((x, i) => btn("align" + x, [L("\u9760\u5DE6", "Left"), L("\u5C45\u4E2D", "Center"), L("\u9760\u53F3", "Right")][i], () => {
        dismiss();
        change(title(p), () => b.align = x.toLowerCase(), true, p);
      }, "btn " + ((b.align || "center") === x.toLowerCase() ? "active" : "")))), line()] : null,
      item("maximize", L("\u67E5\u770B\u539F\u4EF6", "View original"), () => lightbox(m, 0, kind, $("img", figure))),
      item(m.url ? "external" : "download", m.url ? L("\u6253\u5F00\u94FE\u63A5", "Open link") : L("\u4E0B\u8F7D", "Download"), () => saveMedia(m).catch(fail)),
      !locked ? [
        item("refresh", L("\u66FF\u6362", "Replace"), () => replace(pos(figure))),
        item("text", L("\u6DFB\u52A0\u8BF4\u660E", "Caption"), () => {
          if (generated === "paragraph" || following?.mediaCaption) return S.focusBlock(p, following, "end");
          caption.hidden = false;
          focusSoon(caption);
        }),
        kind === "image" ? item("link", L("\u6DFB\u52A0\u94FE\u63A5", "Add link"), () => promptText(L("\u56FE\u7247\u94FE\u63A5", "Image link"), b.href || "", (url) => change(title(p), () => b.href = safeURL(url), true, p))) : null,
        kind === "image" ? item("pen", L("\u66FF\u4EE3\u6587\u5B57", "Alt text"), () => promptText(L("\u66FF\u4EE3\u6587\u5B57", "Alt text"), b.alt || "", (text) => change(title(p), () => b.alt = text, true, p))) : null,
        line(),
        item("trash", L("\u5220\u9664", "Delete"), () => S.removeBlock(p, b), null, "danger")
      ] : null
    ], { align: "right", width: 225 });
  }
  if (kind === "file") {
    figure.append(btn("clip", [span("truncate", m.name), span("meta", m.size ? sizeText(m.size) : "")], () => saveMedia(m).catch(fail), "upload-btn file-link"));
  } else {
    const obj = previewNode(m, kind, { alt: b.alt || b.caption });
    if (kind === "image") obj.onclick = (e) => {
      e.stopPropagation();
      if (safeURL(b.href)) window.open(safeURL(b.href), "_blank", "noopener,noreferrer");
      else lightbox(m, 0, kind, obj);
    };
    figure.append(obj);
    if (!locked && kind !== "audio") for (const side of [-1, 1]) {
      const handle = div("media-handle " + (side === 1 ? "right" : "left"));
      handle.onpointerdown = (e) => {
        const w = pos(figure).width, container = pos(view).width;
        let next = b.width || 100;
        dragResize(e, (dx) => {
          next = clamp(Math.round((w + dx * side * ((b.align || "center") === "center" ? 2 : 1)) * 100 / container), Math.min(100, 12e3 / container), 100);
          figure.style.width = next + "%";
        }, () => change(title(p), () => b.width = next, false, p));
      };
      handle.ondblclick = () => change(title(p), () => b.width = 100, true, p);
      figure.append(handle);
    }
  }
  const actions = div(
    "media-tools",
    kind !== "file" ? ib("maximize", L("\u67E5\u770B", "View"), () => lightbox(m, 0, kind, $("img", figure)), "", 16) : null,
    ib(m.url ? "external" : "download", L("\u6253\u5F00\u539F\u6587\u4EF6", "Open original"), () => saveMedia(m).catch(fail), "", 16),
    ib("more", L("\u66F4\u591A", "More"), (e, t) => menu(t), "", 16)
  );
  figure.append(actions, caption);
  view.append(figure);
  return view;
}
const jobs = /* @__PURE__ */ new Map();
function releaseJob(job, completed = false) {
  jobs.delete(job.marker.id);
  if (!completed) job.controller.abort();
  if (!completed) job.dock?.remove();
  if (job.url) URL.revokeObjectURL(job.url);
}
function reconcileUploads() {
  if (!jobs.size) return;
  const live = new Set(findUploads(S.doc).map(({ b }) => b.upload.id));
  for (const [id, job] of jobs) if (!live.has(id)) releaseJob(job);
  queueMicrotask(() => {
    for (const job of jobs.values()) if (job.dock) paintUpload(job);
  });
}
function jobNodes(id) {
  return $$(".upload-slot").filter((el) => el.dataset.transfer === id);
}
function paintUpload(job) {
  const waiting = job.phase === "queued";
  const finalizing = job.progress >= 1;
  const phase = waiting ? L("\u7B49\u5F85\u4E0A\u4F20", "Queued") : finalizing ? L("\u6B63\u5728\u4FDD\u5B58\u2026", "Saving\u2026") : S.store.private ? L("\u6B63\u5728\u4E0A\u4F20", "Uploading") : L("\u6B63\u5728\u4FDD\u5B58", "Saving");
  const percent = Math.min(99, Math.floor(job.progress * 100)) + "%";
  const nodes = jobNodes(job.marker.id);
  const visible = nodes.some((el) => {
    const rect = pos(el), frame = pos(el.closest(".scroller") || document.documentElement);
    return rect.bottom > frame.top && rect.top < frame.bottom;
  });
  if (job.dock) {
    job.dock.hidden = visible;
    nodes.push(job.dock);
  }
  for (const el of nodes) {
    const progress = $("progress", el);
    if (!progress) continue;
    progress.value = job.progress;
    $(".transfer-state", el).textContent = phase;
    $(".transfer-pct", el).textContent = waiting || finalizing ? "" : percent;
  }
}
function refreshSlot(p, b, id) {
  for (const slot of jobNodes(id)) {
    const el = slot.closest(".block");
    if (el?.dataset.bid !== b.id || el.closest("[data-doc]")?.dataset.doc !== p.id) continue;
    el.classList.remove("b-video", "b-image", "b-audio", "b-file");
    el.classList.add("b-" + b.type);
    const next = mediaBlock(p, b, p.locked);
    slot.replaceWith(next);
    const media = next.querySelector("video,img,audio");
    if (!media) reveal(next, 0, 4);
    else media.addEventListener(media.tagName === "IMG" ? "load" : "loadedmetadata", () => reveal(media, 0, 3, 270), { once: true });
  }
}
function cancelSlot(p, b) {
  if (p.locked || !b.upload) return;
  const id = b.upload.id;
  if (!b.media) {
    const at = p.blocks.indexOf(b);
    if (at < 0) return;
    if (p.blocks.length === 1 || b.columns || p.blocks[at + 1]?.type !== "text") return S.removeBlock(p, b);
    change(title(p), () => p.blocks.splice(at, 1), false, p);
    for (const node of jobNodes(id)) {
      const row = node.closest(".block");
      if (row?.dataset.bid === b.id && row.closest("[data-doc]")?.dataset.doc === p.id) row.remove();
    }
  } else {
    change(title(p), () => delete b.upload, false, p);
    refreshSlot(p, b, id);
  }
  reconcileUploads();
}
function uploadSlot(p, b, locked) {
  const { id, name, size } = b.upload, job = jobs.get(id);
  const kind = job?.kind || b.type;
  const visual = kind === "video" || kind === "image";
  const failed = !job || job.phase === "failed";
  const shell = h("div", { class: "upload-slot align-" + (b.align || "center"), "data-transfer": id });
  const card = h("div", {
    class: "upload-card" + (visual ? " visual" : "") + (failed ? " failed" : ""),
    style: { width: clamp(+b.width || 100, 12, 100) + "%" },
    "aria-busy": String(!failed)
  });
  if (visual) {
    card.style.aspectRatio = String(job?.ratio || 16 / 9);
    card.append(icon(kind, 36));
    if (job?.url) {
      const video = kind === "video";
      const preview = video ? h("video", { preload: "metadata", muted: true, playsinline: "" }) : h("img", { alt: "" });
      preview.className = "upload-preview";
      preview.draggable = false;
      preview.setAttribute("aria-hidden", "true");
      preview.addEventListener(video ? "loadedmetadata" : "load", () => {
        const ratio = video ? preview.videoWidth / preview.videoHeight : preview.naturalWidth / preview.naturalHeight;
        if (!Number.isFinite(ratio) || ratio <= 0 || !card.isConnected) return;
        const focused = document.activeElement;
        const writing = focused?.matches(".rich") && card.closest("[data-doc]") === focused.closest("[data-doc]") && !!(card.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING);
        const y = writing ? pos(focused).top : 0;
        job.ratio = ratio;
        card.style.aspectRatio = String(ratio);
        if (writing) {
          const scroll = focused.closest(".scroller");
          if (scroll) scroll.scrollTop += pos(focused).top - y;
        }
        preview.classList.add("ready");
      }, { once: true });
      preview.src = job.url;
      card.append(preview);
    }
  }
  const cancel = locked ? null : ib("x", failed ? L("\u79FB\u9664\u5360\u4F4D", "Remove placeholder") : L("\u53D6\u6D88\u4E0A\u4F20", "Cancel upload"), () => cancelSlot(p, b), "tiny", 16);
  const details = div("upload-details", div("row", icon(fileIcon(kind), 17), span("truncate grow", name), span("upload-size", sizeText(size)), cancel));
  if (failed) {
    const retry = () => {
      if (job) runUpload(job);
      else pickBlockMedia(card, p, b);
    };
    details.append(div(
      "row",
      span("grow upload-reason", job?.error || L("\u4E0A\u4F20\u4E2D\u65AD\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u539F\u6587\u4EF6", "Interrupted. Select the original file to resume.")),
      !locked ? btn("refresh", job ? L("\u91CD\u8BD5", "Retry") : L("\u91CD\u65B0\u9009\u62E9", "Select file"), retry, "btn small border") : null
    ));
  } else {
    details.append(div("row", span("transfer-state"), h("progress", { max: 1, value: job.progress, "aria-label": name }), span("transfer-pct")));
    queueMicrotask(() => {
      if (shell.isConnected) paintUpload(job);
    });
  }
  card.append(details);
  details.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) e.preventDefault();
  });
  shell.append(card);
  return shell;
}
async function runUpload(job) {
  const { id, name } = job.marker;
  if (!jobs.has(id) || job.phase === "sending") return;
  const retry = job.phase === "failed";
  job.phase = "sending";
  job.progress = 0;
  if (retry) {
    for (const { p, b } of findUploads(S.doc)) if (b.upload.id === id) refreshSlot(p, b, id);
  }
  const cancel = () => {
    for (const { p, b } of findUploads(S.doc)) if (b.upload.id === id) cancelSlot(p, b);
  };
  const dock = div(
    "upload-progress",
    div(
      "row",
      icon("upload", 16),
      span("truncate grow", name),
      span("transfer-state meta"),
      span("transfer-pct meta"),
      ib("x", L("\u53D6\u6D88\u4E0A\u4F20", "Cancel upload"), cancel, "tiny", 14)
    ),
    h("progress", { max: 1, value: 0, "aria-label": name })
  );
  job.dock = dock;
  const holder = $(".upload-stack") || div("upload-stack");
  if (!holder.isConnected) document.body.append(holder);
  holder.append(dock);
  const onScroll = () => paintUpload(job);
  document.addEventListener("scroll", onScroll, true);
  S.uploads = (S.uploads || 0) + 1;
  let updated;
  try {
    paintUpload(job);
    const media = await S.store.upload(job.file, (n) => {
      job.progress = n;
      paintUpload(job);
    }, job.controller.signal);
    if (!jobs.has(id) || job.controller.signal.aborted) return;
    if (job.ratio) media.ratio = job.ratio;
    updated = finishUpload(id, { kind: job.kind, media });
    releaseJob(job, true);
  } catch (err) {
    if (job.controller.signal.aborted) return;
    job.phase = "failed";
    job.error = err.name === "QuotaExceededError" ? L("\u6B64\u6D4F\u89C8\u5668\u7684\u5B58\u50A8\u7A7A\u95F4\u4E0D\u8DB3", "Browser storage is full") : err.message || L("\u4E0A\u4F20\u5931\u8D25", "Upload failed");
    for (const { p, b } of findUploads(S.doc)) if (b.upload.id === id) refreshSlot(p, b, id);
  } finally {
    document.removeEventListener("scroll", onScroll, true);
    job.dock = null;
    S.uploads--;
    dock.inert = true;
    animateUI(dock, [{ opacity: 1 }, { translate: "0 8px", opacity: 0 }], 145, "ease-in", () => {
      dock.remove();
      if (!holder.childElementCount) holder.remove();
    });
  }
  for (const { p, b } of updated || []) refreshSlot(p, b, id);
}
async function insertMedia(p, at, files, opts = {}) {
  if (p.locked || !files?.length || p !== S.doc.pages[p.id] || S.status === "conflict") return;
  const anchor = p.blocks[at];
  const target = opts.target || (files.length === 1 && anchor && !anchor.media && !anchor.upload && Object.hasOwn(types, anchor.type) ? anchor.id : null);
  const batch = Array.from(files, (file) => {
    const kind = target && anchor.type === "file" ? "file" : mediaKind(file);
    return { ...uploadEntry(file, kind), file, phase: "queued", progress: 0, controller: new AbortController() };
  });
  let line2;
  change(title(p), () => {
    line2 = placeUploads(p, at, batch, { ...opts, target });
    for (const job of batch) {
      jobs.set(job.marker.id, job);
      if (["video", "image"].includes(job.kind)) job.url = URL.createObjectURL(job.file);
    }
  }, true, p);
  if (line2) S.focusBlock(p, line2, 0);
  for (const job of batch) await runUpload(job);
}
export {embedURL, fileList, insertMedia, lightbox, linkMedia, mediaBlock, mediaKind, mediaPicker, pickBlockMedia, previewNode, reconcileUploads, saveMedia, sendFiles}
