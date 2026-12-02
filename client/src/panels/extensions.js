// Extensions: the side-bar list, and a VS Code-style details page that opens as an editor tab
// (header with Enable/Disable, then Details / Features / Changelog, plus a "More info" sidebar).
import { marked } from "marked";
import DOMPurify from "dompurify";
import { state, on, activeTab } from "../store.js";
import { icon } from "../icons.js";
import { esc } from "../ui.js";
import { EXTENSIONS, getExtension, isEnabled, setEnabled } from "../extensions.js";
import { live, goLive } from "../liveServer.js";
import { openVirtual, registerVirtual } from "../files.js";
import { registerPage } from "./editor.js";

const PREFIX = "ext:";
const pageTab = new Map(); // extension id -> selected tab on its page

// ───────────────────────── side-bar list ─────────────────────────
export function initExtensionsView(el) {
  el.innerHTML = `
    <div class="ext-search"><label class="field">${icon("Search", 14)}<input placeholder="Search Extensions" spellcheck="false"></label></div>
    <div class="section">
      <div class="section-head">${icon("ChevronDown", 16)}Installed<span class="badge">${EXTENSIONS.length}</span></div>
      <div class="ext-list"></div>
    </div>
    <div class="view-welcome"><p class="muted">Click an extension to see its details. Your own plugin system arrives in step 15 of the build guide.</p></div>`;

  const list = el.querySelector(".ext-list");
  const input = el.querySelector("input");

  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const selected = activeTab()?.virtual?.id;
    list.innerHTML = EXTENSIONS
      .filter((x) => !q || `${x.name} ${x.description} ${x.categories.join(" ")}`.toLowerCase().includes(q))
      .map((x) => {
        const on = isEnabled(x.id);
        return `
          <div class="ext-item${on ? "" : " is-disabled"}${selected === x.id ? " is-selected" : ""}" data-ext="${x.id}" tabindex="0" role="button" title="Show details for ${esc(x.name)}">
            <div class="ext-icon" style="color:${x.color}">${icon(x.icon, 20)}</div>
            <div class="ext-body">
              <div class="ext-name">${esc(x.name)}${statusPill(x)}</div>
              <div class="ext-desc">${esc(x.description)}</div>
              <div class="ext-meta">
                <span>${esc(x.publisher)}</span>
                <button class="ext-toggle" data-toggle-ext="${x.id}" title="${on ? "Disable" : "Enable"} this extension">${on ? "Disable" : "Enable"}</button>
              </div>
            </div>
          </div>`;
      })
      .join("") || `<p class="tree-empty">No extensions match “${esc(q)}”.</p>`;
  };

  list.addEventListener("click", (e) => {
    const toggle = e.target.closest("[data-toggle-ext]");
    if (toggle) {
      e.stopPropagation();
      const id = toggle.dataset.toggleExt;
      return setEnabled(id, !isEnabled(id));
    }
    const item = e.target.closest("[data-ext]");
    if (item) openExtension(item.dataset.ext);
  });
  list.addEventListener("keydown", (e) => {
    const item = e.target.closest("[data-ext]");
    if (item && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openExtension(item.dataset.ext);
    }
  });
  input.addEventListener("input", draw);
  for (const ev of ["extensions", "live", "active"]) on(ev, draw);
  draw();
}

function statusPill(x) {
  if (x.id === "live-server") {
    if (!live.supported) return `<span class="ext-pill off">unavailable here</span>`;
    return live.enabled ? `<span class="ext-pill on">running</span>` : `<span class="ext-pill off">stopped</span>`;
  }
  return isEnabled(x.id) ? "" : `<span class="ext-pill off">disabled</span>`;
}

// ───────────────────────── details page (editor tab) ─────────────────────────
export function openExtension(id) {
  const x = getExtension(id);
  if (!x) return;
  openVirtual(`${PREFIX}${id}`, `Extension: ${x.name}`, { kind: "extension", id, icon: x.icon, color: x.color });
}

registerVirtual(PREFIX, (path) => openExtension(path.slice(PREFIX.length)));

let current = null; // { el, id } of the page on screen

registerPage(PREFIX, (el, tab) => {
  current = { el, id: tab.virtual.id };
  renderPage();
});
for (const ev of ["extensions", "live"]) on(ev, () => current && activeTab()?.virtual?.id === current.id && renderPage());

const md = (text) => DOMPurify.sanitize(marked.parse(text.trim()));

function renderPage() {
  const { el, id } = current;
  const x = getExtension(id);
  if (!x) return (el.innerHTML = "");
  const on = isEnabled(id);
  const tab = pageTab.get(id) ?? "details";

  const actions = [];
  if (id === "live-server" && !live.supported) {
    actions.push(`<button class="btn" disabled title="Needs localhost or https">Unavailable on this address</button>`);
  } else {
    actions.push(on
      ? `<button class="btn" data-x="disable">${icon("Power", 13)} Disable</button>`
      : `<button class="btn primary" data-x="enable">${icon("Power", 13)} Enable</button>`);
    if (id === "live-server" && on) actions.unshift(`<button class="btn primary" data-x="open">${icon("ExternalLink", 13)} Open in Browser</button>`);
  }

  el.innerHTML = `
    <div class="xd">
      <header class="xd-head">
        <div class="xd-icon" style="color:${x.color}">${icon(x.icon, 52)}</div>
        <div class="xd-info">
          <h1>${esc(x.name)}<span class="xd-id">rift.${esc(id)}</span></h1>
          <div class="xd-sub">
            <span class="xd-pub">${icon("CircleUser", 13)} ${esc(x.publisher)}</span><i></i>
            <span>v${esc(x.version)}</span><i></i>
            <span>Built-in</span><i></i>
            <span class="${on ? "xd-on" : "xd-off"}">${on ? (id === "live-server" ? "Running" : "Enabled") : (id === "live-server" ? "Stopped" : "Disabled")}</span>
          </div>
          <p class="xd-desc">${esc(x.description)}</p>
          <div class="xd-actions">${actions.join("")}</div>
        </div>
      </header>

      <nav class="xd-tabs" role="tablist">
        ${["details", "features", "changelog"].map((t) =>
          `<button role="tab" data-xtab="${t}" aria-selected="${t === tab}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}
      </nav>

      <div class="xd-body">
        <div class="xd-main">${tabContent(x, tab)}</div>
        <aside class="xd-side">
          <h4>Categories</h4>
          <div class="xd-chips">${x.categories.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
          <h4>More info</h4>
          <dl>
            <dt>Identifier</dt><dd><code>rift.${esc(id)}</code></dd>
            <dt>Version</dt><dd>${esc(x.version)}</dd>
            <dt>Last updated</dt><dd>${new Date(x.updated).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd>
            <dt>Size</dt><dd>${esc(x.size)}</dd>
            <dt>Source</dt><dd>Built into Rift</dd>
          </dl>
        </aside>
      </div>
    </div>`;

  el.onclick = (e) => {
    const t = e.target.closest("[data-xtab]");
    if (t) { pageTab.set(id, t.dataset.xtab); return renderPage(); }
    const a = e.target.closest("[data-x]");
    if (!a) return;
    if (a.dataset.x === "enable") setEnabled(id, true);
    if (a.dataset.x === "disable") setEnabled(id, false);
    if (a.dataset.x === "open") goLive();
  };
}

function tabContent(x, tab) {
  if (tab === "changelog") return `<article class="md">${md(x.changelog)}</article>`;
  if (tab === "features") {
    const sections = [];
    if (x.commands?.length) sections.push(`
      <h3>Commands <span class="badge">${x.commands.length}</span></h3>
      <table><thead><tr><th>Command</th><th>Keyboard shortcut</th></tr></thead><tbody>
        ${x.commands.map((c) => `<tr><td>${esc(c.title)}</td><td>${c.keys ? `<kbd>${esc(c.keys)}</kbd>` : "<span class='muted'>none</span>"}</td></tr>`).join("")}
      </tbody></table>`);
    if (x.settings?.length) sections.push(`
      <h3>Settings <span class="badge">${x.settings.length}</span></h3>
      <table><thead><tr><th>Setting</th><th>Description</th><th>Default</th></tr></thead><tbody>
        ${x.settings.map((s) => `<tr><td><code>${esc(s.key)}</code></td><td>${esc(s.desc)}</td><td><code>${esc(s.value)}</code></td></tr>`).join("")}
      </tbody></table>`);
    if (x.languages?.length) sections.push(`
      <h3>Languages <span class="badge">${x.languages.length}</span></h3>
      <table><thead><tr><th>Language</th><th>File extensions</th></tr></thead><tbody>
        ${x.languages.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.ext.map((e) => `<code>.${esc(e)}</code>`).join(" ")}</td></tr>`).join("")}
      </tbody></table>`);
    return `<div class="md xd-features">${sections.join("") || "<p class='muted'>This extension doesn't add commands, settings or languages.</p>"}</div>`;
  }
  return `<article class="md">${md(x.readme)}</article>`;
}
