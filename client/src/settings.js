// Settings: theme, editor font size, code font, plus a VS Code-style Settings page (opens as a tab).
// Values are remembered in localStorage and applied live.
import { zipSync, strToU8 } from "fflate";
import * as api from "./api.js";
import { state, emit, on, activeTab, allFiles } from "./store.js";
import { icon } from "./icons.js";
import { esc, toast } from "./ui.js";
import { run } from "./commands.js";
import { openVirtual, registerVirtual } from "./files.js";
import { registerPage } from "./panels/editor.js";
import { live } from "./liveServer.js";
import { isEnabled, setEnabled } from "./extensions.js";

const KEY = "rift.settings.v1";
export const settings = {
  theme: "dark",            // "dark" | "light" | "system"
  editorFontSize: "auto",   // "auto" | number (px)
  codeFont: "martian",      // "martian" | "martian-narrow" | "system"
  ...(() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })(),
};

const systemLight = matchMedia("(prefers-color-scheme: light)");
export const isLightTheme = () => (settings.theme === "system" ? systemLight.matches : settings.theme === "light");

/** Apply everything to the page. Safe to call any time. */
export function applySettings() {
  const root = document.documentElement;
  const light = isLightTheme();
  if (light) root.dataset.theme = "light";
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f4f4f7" : "#0d0d12");

  if (settings.editorFontSize === "auto") root.style.removeProperty("--code-size");
  else root.style.setProperty("--code-size", `${settings.editorFontSize}px`);

  if (settings.codeFont === "system") {
    root.style.setProperty("--font-mono", '"Cascadia Code", Consolas, "SF Mono", Menlo, monospace');
    root.style.setProperty("--code-stretch", "100%");
  } else {
    root.style.removeProperty("--font-mono");
    if (settings.codeFont === "martian-narrow") root.style.setProperty("--code-stretch", "87.5%");
    else root.style.removeProperty("--code-stretch"); // default: normal width (narrow on phones)
  }
  emit("theme");
  emit("layout"); // the editor re-measures for the new font
}

export function setSetting(key, value) {
  settings[key] = value;
  localStorage.setItem(KEY, JSON.stringify({ theme: settings.theme, editorFontSize: settings.editorFontSize, codeFont: settings.codeFont }));
  applySettings();
  emit("settings");
}

export function toggleTheme() {
  setSetting("theme", isLightTheme() ? "dark" : "light");
  toast(`${isLightTheme() ? "Light" : "Dark"} theme`);
}

systemLight.addEventListener("change", () => settings.theme === "system" && applySettings());

// ───────────────────────── download the whole workspace ─────────────────────────
export async function downloadWorkspaceZip() {
  const files = allFiles();
  if (!files.length) return toast("The workspace is empty", true);
  toast(`Packing ${files.length} files…`);
  const entries = {};
  for (const path of files) {
    try {
      const open = state.tabs.find((t) => t.path === path && !t.external);
      entries[path] = open ? strToU8(open.content) : new Uint8Array(await (await api.readBlob(path)).arrayBuffer());
    } catch { /* skip unreadable files */ }
  }
  const zip = zipSync(entries, { level: 6 });
  const name = `${state.mode === "local" ? state.workspaceName : "rift-workspace"}.zip`;
  const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  toast(`Downloaded ${name}`);
}

// ───────────────────────── Settings page (editor tab) ─────────────────────────
const PATH = "settings:";
export const openSettings = () => openVirtual(PATH, "Settings", { kind: "settings", icon: "Settings", color: "#a2a2b4" });
registerVirtual(PATH, openSettings);

let pageEl = null;
let query = "";
registerPage(PATH, (el) => {
  pageEl = el;
  render();
});
for (const ev of ["settings", "live", "extensions", "mode"]) on(ev, () => pageEl && activeTab()?.path === PATH && render());

const seg = (key, value, options) => `
  <div class="seg" role="radiogroup">
    ${options.map(([v, label]) => `<button role="radio" aria-checked="${String(value) === String(v)}" data-set="${key}" data-value="${v}">${label}</button>`).join("")}
  </div>`;
const toggle = (id, on, label) =>
  `<button class="switch" role="switch" aria-checked="${on}" data-toggle-setting="${id}" aria-label="${esc(label)}"><span></span></button>`;
const select = (key, value, options) => `
  <select class="select" data-set="${key}">
    ${options.map(([v, label]) => `<option value="${v}" ${String(value) === String(v) ? "selected" : ""}>${label}</option>`).join("")}
  </select>`;

function rows() {
  const sizes = [["auto", "Auto (13 px, 12.5 on phones)"], ...[11, 12, 13, 14, 15, 16, 18, 20].map((n) => [n, `${n} px`])];
  return [
    { section: "Appearance", id: "theme", title: "Color Theme", desc: "Dark is Rift's original look. Light (“Rift Dawn”) is easier in bright rooms. System follows your device.",
      control: seg("theme", settings.theme, [["dark", "Dark"], ["light", "Light"], ["system", "System"]]) },
    { section: "Appearance", id: "zoom", title: "Interface Size", desc: "Use your browser's zoom to make everything bigger or smaller: Ctrl + / Ctrl − (pinch on phones).",
      control: `<span class="muted">Ctrl + / Ctrl −</span>` },
    { section: "Editor", id: "editorFontSize", title: "Font Size", desc: "Size of the code in the editor.",
      control: select("editorFontSize", settings.editorFontSize, sizes) },
    { section: "Editor", id: "codeFont", title: "Code Font", desc: "Martian Mono is Rift's wide, sci-fi code font. Narrow fits more on each line; System uses your device's coding font.",
      control: select("codeFont", settings.codeFont, [["martian", "Martian Mono"], ["martian-narrow", "Martian Mono Narrow"], ["system", "System monospace"]]) },
    { section: "Editor", id: "wordWrap", title: "Word Wrap", desc: "Wrap long lines to fit the screen instead of scrolling sideways. Shortcut: Alt+Z.",
      control: toggle("wordWrap", state.wordWrap, "Word wrap") },
    { section: "Files", id: "autoSave", title: "Auto Save", desc: "Save files automatically a moment after you stop typing.",
      control: toggle("autoSave", state.autoSave, "Auto save") },
    { section: "Extensions", id: "liveServer", title: "Live Server", desc: live.supported ? "Serve the workspace as a website with live reload (Alt+L opens it)." : "Needs localhost or https, so it's unavailable on this address.",
      control: live.supported ? toggle("liveServer", isEnabled("live-server"), "Live Server") : `<span class="muted">Unavailable</span>` },
    { section: "Data", id: "zip", title: "Download Workspace", desc: state.mode === "demo" ? "Demo files live only in this browser. Download a backup as a .zip." : "Download every file in the workspace as a .zip.",
      control: `<button class="btn" data-action="zip">${icon("Download", 13)} Download .zip</button>` },
    { section: "Data", id: "recent", title: "Recently Opened", desc: "Forget the recent files and folders shown on the start page. Nothing on disk is deleted.",
      control: `<button class="btn" data-action="clearRecent">Clear…</button>` },
    ...(state.mode === "demo" ? [{ section: "Data", id: "reset", title: "Demo Files", desc: "Put the sample files back the way they started. Your edits to them are lost.",
      control: `<button class="btn danger" data-action="reset">Reset…</button>` }] : []),
    { section: "Help", id: "keys", title: "Keyboard Shortcuts", desc: "Every command and its shortcut is listed in the command palette.",
      control: `<button class="btn" data-action="palette">${icon("Command", 13)} Show all commands</button>` },
  ];
}

function render() {
  if (!pageEl) return;
  const q = query.trim().toLowerCase();
  const list = rows().filter((r) => !q || `${r.section} ${r.title} ${r.desc}`.toLowerCase().includes(q));
  const sections = [...new Set(list.map((r) => r.section))];
  pageEl.innerHTML = `
    <div class="st">
      <header class="st-head">
        <h1>Settings</h1>
        <label class="field st-search">${icon("Search", 14)}<input placeholder="Search settings" value="${esc(query)}" spellcheck="false"></label>
      </header>
      <div class="st-body">
        <nav class="st-nav">${[...new Set(rows().map((r) => r.section))].map((s) => `<a href="#st-${s}" data-jump="${s}">${s}</a>`).join("")}</nav>
        <div class="st-list">
          ${sections.map((s) => `
            <section id="st-${s}">
              <h2>${s}</h2>
              ${list.filter((r) => r.section === s).map((r) => `
                <div class="st-row">
                  <div class="st-text"><div class="st-title"><span class="muted">${s}:</span> ${r.title}</div><p>${r.desc}</p></div>
                  <div class="st-control">${r.control}</div>
                </div>`).join("")}
            </section>`).join("") || `<p class="muted">No settings match “${esc(query)}”.</p>`}
        </div>
      </div>
    </div>`;

  const input = pageEl.querySelector(".st-search input");
  input.oninput = () => {
    query = input.value;
    const pos = input.selectionStart;
    render();
    const again = pageEl.querySelector(".st-search input");
    again.focus();
    again.setSelectionRange(pos, pos);
  };
  pageEl.onclick = (e) => {
    const jump = e.target.closest("[data-jump]");
    if (jump) {
      e.preventDefault();
      pageEl.querySelector(`#st-${jump.dataset.jump}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const b = e.target.closest("button[data-set]");
    if (b) return setSetting(b.dataset.set, b.dataset.value);
    const t = e.target.closest("[data-toggle-setting]");
    if (t) {
      const id = t.dataset.toggleSetting;
      if (id === "wordWrap") run("view.wordWrap");
      if (id === "autoSave") run("settings.autoSave");
      if (id === "liveServer") setEnabled("live-server", !isEnabled("live-server"));
      return;
    }
    const a = e.target.closest("[data-action]");
    if (!a) return;
    if (a.dataset.action === "zip") downloadWorkspaceZip();
    if (a.dataset.action === "clearRecent") run("file.clearRecent");
    if (a.dataset.action === "reset") run("demo.reset");
    if (a.dataset.action === "palette") run("palette.commands");
  };
  pageEl.onchange = (e) => {
    const sel = e.target.closest("select[data-set]");
    if (!sel) return;
    const v = sel.value;
    setSetting(sel.dataset.set, sel.dataset.set === "editorFontSize" && v !== "auto" ? Number(v) : v);
  };
}
