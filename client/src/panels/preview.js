// Preview for the active file: HTML (with its local CSS/JS inlined), Markdown, JSON, SVG.
import { marked } from "marked";
import DOMPurify from "dompurify";
import { state, on, activeTab } from "../store.js";
import * as api from "../api.js";
import { icon } from "../icons.js";
import { esc, extname, dirname, joinPath, basename, toast } from "../ui.js";
import { isLive, liveUrl, goLive } from "../liveServer.js";
import { isEnabled } from "../extensions.js";
import { appUrl, runState } from "../run.js";

let root;
let timer;
let renderId = 0;
let lastHtml = null; // last rendered HTML document, for "open in new tab"

export function initPreview(el) {
  root = el;
  on("active", schedule);
  on("layout", schedule);
  on("saved", schedule);
  on("live", schedule);
  on("extensions", schedule); // switch between Live Server and the built-in renderer
  on("content", (path) => path === state.active && schedule());
  on("run", schedule);
  on("saved", () => appUrl() && setTimeout(() => render(true), 300)); // give the app's server a moment to see the change
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(render, 250);
}

export const reloadPreview = () => render(true);

export function openExternal() {
  if (appUrl()) return window.open(appUrl(), "_blank", "noopener");
  const tab = activeTab();
  if (!tab) return;
  if (isLive() && !tab.external && /^html?$/.test(extname(tab.path))) return goLive();
  if (lastHtml !== null && /^html?$/.test(extname(tab.path))) {
    const url = URL.createObjectURL(new Blob([lastHtml], { type: "text/html" }));
    window.open(url, "_blank", "noopener");
  } else toast("Open in new tab works for HTML files", true);
}

const visible = () => root.offsetParent !== null;

async function render(force = false) {
  if (!visible()) return;
  const id = ++renderId;
  const tab = activeTab();
  document.getElementById("preview-file").textContent = tab ? `· ${basename(tab.path)}` : "";
  lastHtml = null;

  const app = appUrl();
  if (app) {
    // an app started with Run takes over the Preview until it stops
    document.getElementById("preview-file").textContent = `· app :${runState.port}`;
    const old = root.querySelector("iframe[data-app]");
    if (old?.dataset.app === app) return force && (old.src = app);
    const frame = document.createElement("iframe");
    frame.dataset.app = frame.src = app;
    frame.title = "Preview (running app)";
    return root.replaceChildren(frame);
  }

  if (!tab || tab.virtual) return empty("Eye", "Nothing to preview", "Open an HTML or Markdown file.");
  const ext = extname(tab.path);

  if ((ext === "md" || ext === "markdown") && !isEnabled("lang-md")) {
    return empty("Info", "Markdown extension is disabled", "Enable it in Extensions → Markdown to see the rendered preview.");
  }
  if (ext === "md" || ext === "markdown") {
    const scroll = root.scrollTop;
    root.innerHTML = `<article class="md">${DOMPurify.sanitize(marked.parse(tab.content))}</article>`;
    root.querySelectorAll("a[href]").forEach((a) => {
      a.target = "_blank";
      a.rel = "noopener";
    });
    root.scrollTop = scroll;
    return;
  }

  if ((ext === "html" || ext === "htm") && isLive() && !tab.external) {
    // Live Server: a real web server address, so links, images, fetch() and JS modules all work.
    // Edits reload the page through the live-reload channel, so the frame isn't rebuilt here.
    const src = liveUrl(tab.path);
    const old = root.querySelector("iframe[data-live]");
    if (old && old.dataset.live === src) {
      if (force) old.contentWindow?.location.reload();
      return;
    }
    const frame = document.createElement("iframe");
    frame.dataset.live = src;
    frame.title = "Preview (Live Server)";
    frame.src = src;
    root.replaceChildren(frame);
    return;
  }

  if (ext === "html" || ext === "htm") {
    const doc = await inlineAssets(tab.content, tab.path);
    if (id !== renderId) return; // a newer render started meanwhile
    lastHtml = doc;
    const old = root.querySelector("iframe");
    if (old && !force && old.srcdoc === doc) return;
    const frame = document.createElement("iframe");
    // allow-scripts but NOT allow-same-origin: page scripts can't reach Rift
    frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms allow-popups");
    frame.title = "Preview";
    frame.srcdoc = doc;
    root.replaceChildren(frame);
    return;
  }

  if (ext === "json") {
    try {
      root.innerHTML = `<pre class="preview-code">${esc(JSON.stringify(JSON.parse(tab.content), null, 2))}</pre>`;
    } catch (e) {
      empty("Braces", "Invalid JSON", e.message, true);
    }
    return;
  }

  if (tab.binary) return empty("Image", basename(tab.path), "Shown in the editor.");

  if (ext === "csv" || ext === "tsv") {
    const rows = parseCsv(tab.content, ext === "tsv" ? "\t" : ",");
    const shown = rows.slice(0, 1001); // header + first 1,000 rows
    const cells = (r, tag) => r.map((c) => `<${tag}>${esc(c)}</${tag}>`).join("");
    root.innerHTML = `<div class="preview-table"><table>
      <thead><tr>${cells(shown[0] ?? [], "th")}</tr></thead>
      <tbody>${shown.slice(1).map((r) => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody></table>
      ${rows.length > shown.length ? `<div class="preview-note">Showing 1,000 of ${(rows.length - 1).toLocaleString()} rows</div>` : ""}</div>`;
    return;
  }

  if (ext === "svg") {
    const url = URL.createObjectURL(new Blob([tab.content], { type: "image/svg+xml" }));
    root.innerHTML = `<div class="preview-empty"><img style="max-width:100%;max-height:100%" src="${url}" alt=""></div>`;
    return;
  }

  empty("Eye", "No preview", `.${ext || "?"} files can't be previewed yet.`);
}

/** CSV → rows of cells. Handles quoted fields with commas, "" escapes and line breaks. */
function parseCsv(text, sep) {
  const rows = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[i++];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) rows.at(-1).push(cell), (cell = "");
    else if (ch === "\n") rows.at(-1).push(cell.replace(/\r$/, "")), rows.push([]), (cell = "");
    else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

function empty(ic, title, text, isError = false) {
  root.innerHTML = `
    <div class="preview-empty${isError ? " error" : ""}">
      ${icon(ic, 22)}
      <div style="color:var(--text-2);font-weight:500">${esc(title)}</div>
      <div>${esc(text)}</div>
    </div>`;
}

/**
 * With no web server yet, linked local files (style.css, app.js) are read and pasted
 * into the page. Unsaved edits in open tabs are used too.
 */
async function inlineAssets(html, filePath) {
  const dir = dirname(filePath);
  const read = async (ref) => {
    if (!ref || /^([a-z]+:|\/\/|#)/i.test(ref)) return null; // external URL: leave it alone
    const p = joinPath(dir, ref.split(/[?#]/)[0]);
    if (p === null) return null;
    const open = state.tabs.find((t) => t.path === p);
    if (open) return open.content;
    try { return await api.readFile(p); } catch { return null; }
  };

  const replaceAsync = async (str, regex, fn) => {
    const parts = [];
    let last = 0;
    for (const m of str.matchAll(regex)) {
      parts.push(str.slice(last, m.index), await fn(m));
      last = m.index + m[0].length;
    }
    parts.push(str.slice(last));
    return parts.join("");
  };

  let out = await replaceAsync(html, /<link\b[^>]*>/gi, async (m) => {
    const tag = m[0];
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const cssText = await read(href);
    return cssText === null ? tag : `<style>/* ${href} */\n${cssText.replace(/<\/style/gi, "<\\/style")}</style>`;
  });

  out = await replaceAsync(out, /<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, async (m) => {
    const js = await read(m[2]);
    return js === null ? m[0] : `<script${m[1]}${m[3]}>/* ${m[2]} */\n${js.replace(/<\/script/gi, "<\\/script")}</script>`;
  });

  return out;
}
