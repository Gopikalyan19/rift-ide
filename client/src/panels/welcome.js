// Start page, shown in the editor area when no file is open (like VS Code's Welcome / Cursor's start screen).
// Everything here works: ask the agent, start actions, recent files, templates, tips.
import { state, on, allFiles } from "../store.js";
import * as api from "../api.js";
import { icon, fileIcon } from "../icons.js";
import { logo } from "../brand.js";
import { esc, basename, dirname, toast } from "../ui.js";
import { openFile, refreshTree } from "../files.js";
import { showPanel, toggle, isPhone } from "../layout.js";
import { prefillAgent } from "./ai.js";
import * as local from "../localFs.js";
import { reopenFolder } from "../workspace.js";
import { confirmDanger } from "../dialog.js";

// ───────── recent files (remembered across visits) ─────────
// entries: { path, t } where t = when it was last opened (for "2 min ago")
const RECENT_KEY = "rift.recent.v1";
let recent = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY)) ?? [];
    return raw.map((r) => (typeof r === "string" ? { path: r, t: 0 } : r)); // older format was plain paths
  } catch { return []; }
})();
const saveRecent = () => localStorage.setItem(RECENT_KEY, JSON.stringify(recent));

on("open", (path) => {
  if (path.startsWith("ext:")) return; // extension pages are not files
  recent = [{ path, t: Date.now() }, ...recent.filter((r) => r.path !== path)].slice(0, 8);
  saveRecent();
});
on("renamed", ({ from, to }) => {
  recent = recent.map((r) => (r.path === from ? { ...r, path: to } : r));
  saveRecent();
});

function ago(t) {
  if (!t) return "";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : d < 7 ? `${d} days ago` : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return "Still up?";
  if (h < 12) return "Good morning.";
  if (h < 17) return "Good afternoon.";
  if (h < 22) return "Good evening.";
  return "Late night session.";
}

/** File → Clear Recently Opened: forget recent files and folders (nothing on disk is touched). */
export async function clearRecent() {
  const ok = await confirmDanger(
    "Clear recently opened?",
    "Removes every file and folder from the Recent list. Your files and folders are not deleted.",
    "Clear"
  );
  if (!ok) return;
  recent = [];
  saveRecent();
  if (local.supported) await local.clearRecentFolders();
  state.pendingFolder = null;
  if (el && !state.active) render();
  toast("Recent list cleared");
}

// ───────── templates ─────────
const TEMPLATES = [
  {
    title: "HTML page", desc: "Blank page with styles and a script", icon: "Code", color: "#e37933",
    path: "page.html", preview: true,
    content: () => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>New page</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 2rem; line-height: 1.6; }
  </style>
</head>
<body>
  <h1>New page</h1>
  <p>Start editing. The preview updates as you type.</p>

  <script>
    console.log("Hello from Rift");
  </script>
</body>
</html>
`,
  },
  {
    title: "Landing page", desc: "Hero, features and a call to action", icon: "Monitor", color: "#9a8cff",
    path: "landing.html", preview: true,
    content: () => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Launch</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; color: #f0f0f6; background: #0d0d12; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 1.25rem 2rem; }
    .logo { font-weight: 800; letter-spacing: -0.03em; }
    nav a { color: #a0a0b4; margin-left: 1.5rem; text-decoration: none; }
    .hero { text-align: center; padding: 6rem 1.5rem 4rem; }
    .hero h1 { font-size: clamp(2.2rem, 6vw, 4rem); letter-spacing: -0.04em; margin: 0 0 1rem; }
    .hero h1 span { background: linear-gradient(90deg, #8b6dff, #2fd3f0); -webkit-background-clip: text; color: transparent; }
    .hero p { color: #a0a0b4; font-size: 1.15rem; max-width: 36rem; margin: 0 auto 2rem; }
    .btn { display: inline-block; padding: .8rem 1.4rem; border-radius: 10px; background: #9a8cff; color: #120e2e; font-weight: 700; text-decoration: none; }
    .features { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; max-width: 960px; margin: 0 auto; padding: 2rem 1.5rem 5rem; }
    .card { background: #16161e; border: 1px solid #22222e; border-radius: 14px; padding: 1.5rem; }
    .card h3 { margin: 0 0 .5rem; }
    .card p { margin: 0; color: #a0a0b4; line-height: 1.5; }
  </style>
</head>
<body>
  <header>
    <div class="logo">launch</div>
    <nav><a href="#">Features</a><a href="#">Pricing</a><a href="#">Docs</a></nav>
  </header>

  <section class="hero">
    <h1>Build something <span>people love</span></h1>
    <p>A clean starting point for your next idea. Edit the text, change the colours, make it yours.</p>
    <a class="btn" href="#">Get started</a>
  </section>

  <section class="features">
    <div class="card"><h3>Fast</h3><p>Loads instantly and works great on any screen.</p></div>
    <div class="card"><h3>Simple</h3><p>Plain HTML and CSS. No build step, no framework.</p></div>
    <div class="card"><h3>Yours</h3><p>Every line is editable. Ask the agent to change anything.</p></div>
  </section>
</body>
</html>
`,
  },
  {
    title: "Markdown note", desc: "A dated note with a checklist", icon: "FileText", color: "#5fd4f0",
    path: "notes/note.md",
    content: () => `# Note: ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}

## Ideas
-

## To do
- [ ]
- [ ]

## Links
-
`,
  },
  {
    title: "JavaScript", desc: "A small script to experiment with", icon: "FileCode", color: "#cbcb41",
    path: "script.js",
    content: () => `// A small script to play with.
// Once the backend is running, try:  node script.js

const greet = (name) => \`Hello, \${name}!\`;

const numbers = [3, 1, 4, 1, 5, 9];
const total = numbers.reduce((sum, n) => sum + n, 0);

console.log(greet("Rift"));
console.log("Total:", total);
`,
  },
];

const TIPS = [
  "Press Ctrl+P to jump to any file by typing a few letters of its name.",
  "Press Ctrl+Shift+P to see every command and its shortcut.",
  "Alt+Z toggles word wrap. Ctrl+Alt+Z enters Zen mode for distraction-free writing.",
  "Right-click a file in the Explorer (or long-press on a phone) to rename or delete it.",
  "Ctrl+Shift+V opens the preview side by side. It updates as you type.",
  "Ctrl+D selects the next occurrence of a word, so you can edit them all at once.",
  "Turn on Auto Save from the status bar and never press Ctrl+S again.",
];

let el;

export function initWelcome(root) {
  el = root;
  render();
  on("tree", () => !state.active && render());
  on("active", () => !state.active && render());
  on("workspace", () => !state.active && render());

  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const { act } = b.dataset;
    if (act === "recent") openFile(b.dataset.path);
    else if (act === "folder") reopenFolder(folderList[Number(b.dataset.i)].handle);
    else if (act === "rm-recent") removeRecent("file", b.dataset.path);
    else if (act === "rm-folder") removeRecent("folder", b.dataset.i);
    else if (act === "clear") clearRecent();
    else if (act === "template") createFromTemplate(TEMPLATES[Number(b.dataset.i)]);
    else if (act === "tip") renderTip();
    else if (act === "idea") {
      const input = el.querySelector(".welcome-ask input");
      input.value = b.dataset.text;
      input.focus();
    }
  });

  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = el.querySelector(".welcome-ask input");
    const text = input.value.trim();
    if (!text) return input.focus();
    showPanel("ai");
    prefillAgent(text);
    input.value = "";
  });
}

// one-click prompts under the ask box: they fill it, so you can edit before sending
const IDEAS = [
  "A landing page for a coffee shop",
  "A to-do app in one HTML file",
  "Explain this project to me",
];

function render() {
  const files = allFiles();
  const existing = new Set(files);
  const recentFiles = recent.filter((r) => existing.has(r.path)).slice(0, 5);
  const unsaved = state.tabs.filter((t) => t.content !== t.saved).length;
  const where = state.mode === "local" ? esc(state.workspaceName) : state.mode === "server" ? "Rift workspace" : "Demo workspace";
  const label = (text, extra = "") => `<div class="w-label-row"><h4 class="w-label">${text}</h4>${extra}</div>`;
  const row = (cmd, ic, text, keys = "") =>
    `<button class="w-link" data-command="${cmd}">${icon(ic, 15)}<span class="nm">${text}</span>${keys ? `<kbd class="desk">${keys}</kbd>` : ""}</button>`;

  el.innerHTML = `
    <div class="welcome-inner">
      <header class="w-head">
        <div class="w-mark">${logo(18)}<span>Rift</span></div>
        <div class="w-meta" title="${state.mode === "server" ? esc(state.serverRoot) : ""}">
          <span class="w-dot ${state.mode}"></span>${where}<i></i>${files.length} file${files.length === 1 ? "" : "s"}${unsaved ? `<i></i><span class="w-unsaved">${unsaved} unsaved</span>` : ""}
        </div>
      </header>

      <div class="w-hello">
        <h1>${greeting()}</h1>
        <p>${recentFiles.length ? "Pick up where you left off, or start something new." : "Open a folder, start a file, or describe what you want to build."}</p>
        ${state.ephemeral ? `<p class="w-note w-warn">${icon("Warning", 13)} This server's files are deleted when it sleeps or restarts. Commit and push your changes to GitHub (Source Control or <code>git push</code> in the terminal).</p>` : ""}
        ${state.mode === "demo" ? `<p class="w-note">${icon("Info", 13)} Demo files live only in this browser. <button data-command="file.downloadZip">Download a backup</button> or <button data-command="file.openFolder">open a real folder</button>.</p>` : ""}
      </div>

      <form class="welcome-ask">
        ${icon("Sparkles", 16)}
        <input placeholder="Describe what you want to build…" autocomplete="off" spellcheck="false" aria-label="Ask the agent" />
        <button class="w-send" type="submit" title="Send to the agent (Enter)" aria-label="Send">${icon("ArrowUp", 15)}</button>
      </form>
      <div class="w-ideas">
        ${IDEAS.map((t) => `<button class="w-idea" data-act="idea" data-text="${esc(t)}">${esc(t)}</button>`).join("")}
      </div>

      <div class="welcome-cols">
        <section>
          ${label("Start")}
          ${row("file.new", "FilePlus", "New file", "Alt N")}
          ${row("file.openFile", "File", "Open file…", "Ctrl O")}
          ${row("file.openFolder", "FolderOpen", "Open folder…", "Ctrl Alt O")}
          ${row("file.import", "Download", "Import files…")}
          ${state.mode === "local" ? row("file.closeFolder", "X", `Close <em>${esc(state.workspaceName)}</em>`) : ""}
        </section>
        <section>
          ${label("Recent", `<button class="h-action" data-act="clear" ${recentFiles.length ? "" : "hidden"}>Clear</button>`)}
          <div class="recent-folders"></div>
          ${recentFiles.length
            ? recentFiles.map((r) => `
                <div class="w-row">
                  <button class="w-link" data-act="recent" data-path="${esc(r.path)}" title="${esc(r.path)}">
                    ${fileIcon(r.path, 15)}<span class="nm">${esc(basename(r.path))}</span>${dirname(r.path) ? `<span class="sub">${esc(dirname(r.path))}</span>` : ""}
                    <span class="when">${ago(r.t)}</span>
                  </button>
                  <button class="w-remove" data-act="rm-recent" data-path="${esc(r.path)}" title="Remove from Recent" aria-label="Remove ${esc(basename(r.path))} from Recent">${icon("X", 13)}</button>
                </div>`).join("")
            : `<p class="w-empty">Nothing yet. Files and folders you open show up here.</p>`}
        </section>
      </div>

      <section class="w-templates">
        ${label("New from a template")}
        <div class="w-tpl-grid">
          ${TEMPLATES.map((t, i) => `
            <button class="w-tpl" data-act="template" data-i="${i}" title="Create ${esc(t.path)}">
              <span class="w-tpl-icon" style="color:${t.color}">${icon(t.icon, 16)}</span>
              <span class="name">${esc(t.title)}</span>
              <span class="desc">${esc(t.desc)}</span>
            </button>`).join("")}
        </div>
      </section>

      <button class="welcome-tip" data-act="tip" title="Show another tip">${icon("Lightbulb", 13)}<span></span></button>
    </div>`;
  renderTip();
  renderFolders();
}

// ───────── recent folders (stored in IndexedDB, reopened with one click) ─────────
let folderList = [];
async function renderFolders() {
  const box = el.querySelector(".recent-folders");
  if (!box || !local.supported) return;
  folderList = (await local.recentFolders()).slice(0, 4);
  const current = state.mode === "local" ? state.workspaceName : null;
  box.innerHTML = folderList
    .filter((f) => f.name !== current)
    .map((f) => {
      const i = folderList.indexOf(f);
      const pending = state.pendingFolder && f.name === state.pendingFolder.name;
      return `
        <div class="w-row">
          <button class="w-link" data-act="folder" data-i="${i}" title="Reopen folder ${esc(f.name)}">
            ${icon("Folder", 15, "#8a8fa0")}<span class="nm">${esc(f.name)}</span><span class="sub">folder on this device</span>
            <span class="when">${pending ? "reopen" : ""}</span>
          </button>
          <button class="w-remove" data-act="rm-folder" data-i="${i}" title="Remove from Recent" aria-label="Remove ${esc(f.name)} from Recent">${icon("X", 13)}</button>
        </div>`;
    })
    .join("");
  // once folders exist: hide the "nothing yet" hint and show "Clear"
  if (box.children.length) {
    el.querySelector(".w-empty")?.remove();
    el.querySelector('[data-act="clear"]')?.removeAttribute("hidden");
  }
}

/** Remove one entry from the Recent list. Only the list changes; nothing is deleted. */
async function removeRecent(kind, key) {
  if (kind === "file") {
    recent = recent.filter((r) => r.path !== key);
    saveRecent();
    toast(`Removed ${basename(key)} from Recent`);
  } else {
    const item = folderList[Number(key)];
    if (!item) return;
    await local.forgetFolder(item.handle);
    if (state.pendingFolder && (await state.pendingFolder.isSameEntry(item.handle))) state.pendingFolder = null;
    toast(`Removed folder "${item.name}" from Recent`);
  }
  render();
}

let tipIndex = Math.floor(Math.random() * TIPS.length);
function renderTip() {
  tipIndex = (tipIndex + 1) % TIPS.length;
  const tip = el.querySelector(".welcome-tip");
  if (tip) tip.querySelector("span").textContent = TIPS[tipIndex];
}

/** Pick a free file name: page.html → page-2.html → page-3.html … */
function uniquePath(path) {
  const files = new Set(allFiles());
  if (!files.has(path)) return path;
  const dot = path.lastIndexOf(".");
  const [base, ext] = dot > path.lastIndexOf("/") ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  for (let i = 2; ; i++) if (!files.has(`${base}-${i}${ext}`)) return `${base}-${i}${ext}`;
}

async function createFromTemplate(t) {
  const path = uniquePath(t.path);
  try {
    await api.create(path, "file");
    await api.writeFile(path, t.content());
    await refreshTree();
    await openFile(path);
    if (t.preview && !isPhone() && !state.showPreview) toggle("preview");
    toast(`Created ${path}`);
  } catch (e) {
    toast(e.message, true);
  }
}
