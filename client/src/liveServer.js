// Live Server extension: serve the workspace at /live/… with live reload, like VS Code's "Live Server".
// The service worker (public/sw.js) is the web server; this module answers its file requests,
// tells open pages to reload when you edit, and draws the extension's UI.
import * as api from "./api.js";
import { state, on, emit, activeTab, allFiles } from "./store.js";
import { icon } from "./icons.js";
import { esc, toast, extname, debounce } from "./ui.js";

const KEY = "rift.live.enabled";
export const live = {
  supported: "serviceWorker" in navigator && window.isSecureContext,
  enabled: localStorage.getItem(KEY) !== "0", // on by default
  ready: false, // the service worker is active
};

const channel = "BroadcastChannel" in window ? new BroadcastChannel("rift-live") : null;
const reloadPages = debounce(() => live.enabled && channel?.postMessage("reload"), 350);

export async function initLiveServer() {
  if (!live.supported) return emit("live");

  navigator.serviceWorker.addEventListener("message", onRequest);
  navigator.serviceWorker.startMessages?.();
  try {
    const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: `${import.meta.env.BASE_URL}live/` });
    const worker = reg.active ?? reg.installing ?? reg.waiting;
    if (reg.active) live.ready = true;
    else worker?.addEventListener("statechange", () => {
      if (worker.state === "activated") { live.ready = true; emit("live"); }
    });
  } catch (e) {
    console.warn("Live Server could not start:", e);
    live.supported = false;
  }

  // any edit or save reloads the pages that are open in the browser
  on("content", reloadPages);
  on("saved", reloadPages);
  on("tree", reloadPages);
  emit("live");
}

/** The service worker asks for a file → answer with the open tab's text (unsaved edits too) or the stored file. */
async function onRequest(event) {
  if (event.data?.type !== "rift-live-read") return;
  const port = event.ports[0];
  const path = event.data.path;
  if (!live.enabled) return port.postMessage({ ok: false, status: 403 });
  try {
    const tab = state.tabs.find((t) => t.path === path && !t.external);
    port.postMessage({ ok: true, body: tab ? tab.content : await api.readBlob(path) });
  } catch (e) {
    port.postMessage({ ok: false, status: 404, error: e.message });
  }
}

export const isLive = () => live.supported && live.ready && live.enabled;
export const liveUrl = (path = "") =>
  `${location.origin}${import.meta.env.BASE_URL}live/${path.split("/").map(encodeURIComponent).join("/")}`;

/** Which page to open: the active HTML file, else index.html, else the first HTML file. */
function startPage() {
  const tab = activeTab();
  if (tab && !tab.external && /^html?$/.test(extname(tab.path))) return tab.path;
  const files = allFiles();
  return files.find((p) => p === "index.html") ?? files.find((p) => /\.html?$/i.test(p)) ?? "";
}

export function setLive(on) {
  live.enabled = on;
  localStorage.setItem(KEY, on ? "1" : "0");
  emit("live");
  channel?.postMessage("reload"); // open pages show the new state right away
  toast(on ? "Live Server started" : "Live Server stopped");
}

export function goLive() {
  if (!live.supported) {
    return toast("Live Server needs localhost or https. On this device, use the Preview panel instead.", true);
  }
  if (!live.enabled) setLive(true);
  const page = startPage();
  if (!page) return toast("Add an .html file first. Try a template on the start page.", true);
  window.open(liveUrl(page), "_blank");
}

/** The extension card in the Extensions view. */
export function renderLiveCard(el) {
  const draw = () => {
    const status = !live.supported
      ? `<span class="ext-pill off">unavailable here</span>`
      : live.enabled
        ? `<span class="ext-pill on">${live.ready ? "running" : "starting…"}</span>`
        : `<span class="ext-pill off">stopped</span>`;
    el.innerHTML = `
      <div class="ext-item ext-live">
        <div class="ext-icon" style="color:#9a8cff">${icon("Radio", 20)}</div>
        <div style="min-width:0;flex:1">
          <div class="ext-name">Live Server ${status}</div>
          <div class="ext-desc">Serve the workspace as a real website with live reload</div>
          <div class="ext-meta">Built-in · Rift</div>
          ${live.supported
            ? `<div class="ext-actions">
                 ${live.enabled
                   ? `<button class="btn primary" data-live="open">${icon("ExternalLink", 13)} Open in Browser</button>
                      <button class="btn" data-live="stop">Stop</button>`
                   : `<button class="btn primary" data-live="start">${icon("Radio", 13)} Go Live</button>`}
               </div>
               ${live.enabled ? `<div class="ext-url" title="Your site's address">${esc(liveUrl(""))}</div>` : ""}`
            : `<div class="ext-note">Browsers only allow this on <b>localhost</b> or <b>https</b>. On this device the Preview panel is used instead.</div>`}
        </div>
      </div>`;
  };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-live]");
    if (!b) return;
    if (b.dataset.live === "open") goLive();
    if (b.dataset.live === "start") goLive();
    if (b.dataset.live === "stop") setLive(false);
  });
  on("live", draw);
  draw();
}
