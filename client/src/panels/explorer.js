// Explorer: "Open Editors" + the workspace tree, like VS Code.
// Click to open; right-click (desktop) or long-press (phone) for actions.
import { state, on, isDirty, tabTitle } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, showMenu, dirname, basename } from "../ui.js";
import { openFile, createEntry, renameEntry, deleteEntry, closeTab, activate } from "../files.js";
import { saveLayout } from "../layout.js";
import { changeOf, folderChange } from "./git.js";

const INDENT = 8;
let root;
let suppressClick = false;

export function initExplorer(el) {
  root = el;
  for (const ev of ["tree", "active", "tabs", "workspace", "git"]) on(ev, render);

  root.addEventListener("click", (e) => {
    if (suppressClick) return (suppressClick = false);
    if (e.target.closest("[data-dismiss-hint]")) {
      localStorage.setItem("rift.hint.longpress", "1");
      return render();
    }
    const head = e.target.closest("[data-section]");
    if (head) {
      state.sections[head.dataset.section] = !state.sections[head.dataset.section];
      saveLayout();
      return render();
    }
    const close = e.target.closest("[data-close]");
    if (close) return closeTab(close.dataset.close);
    const row = e.target.closest(".tree-row");
    if (!row) return (state.selectedDir = "");
    const { path, type, open } = row.dataset;
    if (open) return activate(path);
    if (type === "dir") {
      state.expanded.has(path) ? state.expanded.delete(path) : state.expanded.add(path);
      state.selectedDir = path;
      render();
    } else openFile(path);
  });

  root.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    openMenu(e.target.closest(".tree-row"), e.clientX, e.clientY);
  });

  setupLongPress();
}

export function collapseAll() {
  state.expanded.clear();
  render();
}

function section(key, title, body, extra = "") {
  const open = state.sections[key];
  return `
    <div class="section">
      <div class="section-head" data-section="${key}">
        <span class="chev${open ? " open" : ""}">${icon("ChevronRight", 16)}</span>${title}${extra}
      </div>
      ${open ? `<div class="section-body">${body}</div>` : ""}
    </div>`;
}

function render() {
  const scroll = root.scrollTop;
  const openEditors = state.tabs.length
    ? state.tabs.map((t) => `
        <div class="tree-row${t.path === state.active ? " is-active" : ""}" style="padding-left:22px" data-path="${esc(t.path)}" data-open="1" title="${esc(t.path)}">
          ${t.virtual ? icon(t.virtual.icon, 16, t.virtual.color) : fileIcon(t.path)}
          <span class="tree-name">${esc(tabTitle(t))}</span>
          <span class="tree-desc">${t.virtual ? "" : esc(dirname(t.path))}</span>
          ${isDirty(t) ? `<span class="tree-dirty"></span>` : `<button class="row-close icon-btn xs" data-close="${esc(t.path)}" title="Close">${icon("X", 14)}</button>`}
        </div>`).join("")
    : `<div class="tree-empty" style="padding:4px 22px">No editors open</div>`;

  const tree = state.tree.length
    ? state.tree.map((n) => nodeHtml(n, 0)).join("")
    : `<div class="tree-empty">This folder is empty.
        <div style="display:grid;gap:8px;margin-top:12px">
          <button class="btn primary block" data-command="file.openFolder">Open Folder</button>
          <button class="btn block" data-command="file.new">New File</button>
          <button class="btn block" data-command="file.import">Import Files</button>
        </div></div>`;

  // touch screens: say once that long-press opens the menu (it's otherwise invisible)
  const hint = matchMedia("(hover: none)").matches && !localStorage.getItem("rift.hint.longpress")
    ? `<div class="hint">${icon("Info", 14)}<span>Long-press a file or folder for rename, delete and more.</span><button data-dismiss-hint aria-label="Dismiss tip">${icon("X", 14)}</button></div>`
    : "";
  root.innerHTML = hint +
    section("open", "Open Editors", openEditors) +
    section("workspace", esc(state.mode === "local" ? state.workspaceName : "Workspace"), `<div class="tree">${tree}</div>`);
  root.scrollTop = scroll;
}

function guides(depth) {
  let out = "";
  for (let i = 1; i <= depth; i++) out += `<span class="guide" style="left:${16 + (i - 1) * INDENT + 8}px"></span>`;
  return out;
}

function nodeHtml(node, depth) {
  const pad = `padding-left:${8 + depth * INDENT}px`;
  if (node.type === "dir") {
    const open = state.expanded.has(node.path);
    const kids = open ? node.children.map((c) => nodeHtml(c, depth + 1)).join("") : "";
    const dirColor = folderChange(node.path);
    return `
      <div class="tree-row" style="${pad}" data-path="${esc(node.path)}" data-type="dir" title="${esc(node.path)}">
        ${guides(depth)}
        <span class="chev${open ? " open" : ""}">${icon("ChevronRight", 16)}</span>
        <span class="tree-name"${dirColor ? ` style="color:${dirColor}"` : ""}>${esc(node.name)}</span>
        ${dirColor ? `<span class="git-dot" style="background:${dirColor}" title="Contains changes"></span>` : ""}
      </div>${kids}`;
  }
  const tab = state.tabs.find((t) => t.path === node.path);
  const active = node.path === state.active ? " is-active" : "";
  const change = changeOf(node.path); // Git status (panels/git.js)
  return `
    <div class="tree-row${active}" style="${pad}" data-path="${esc(node.path)}" data-type="file" title="${esc(node.path)}${change ? ` · ${change.label}` : ""}">
      ${guides(depth)}
      <span style="width:16px;flex-shrink:0"></span>
      ${fileIcon(node.path)}
      <span class="tree-name"${change ? ` style="color:${change.color}"` : ""}>${esc(node.name)}</span>
      ${tab && isDirty(tab) ? `<span class="tree-dirty" title="Unsaved changes"></span>` : ""}
      ${change ? `<span class="git-badge" style="color:${change.color}">${change.code}</span>` : ""}
    </div>`;
}

function openMenu(row, x, y) {
  if (!row || row.dataset.open) {
    if (row?.dataset.open) {
      const path = row.dataset.path;
      return showMenu(x, y, [
        { label: "Close", keys: "Alt+W", run: () => closeTab(path) },
        { label: "Copy Path", run: () => navigator.clipboard?.writeText(path) },
      ]);
    }
    return showMenu(x, y, [
      { label: "New File…", run: () => createEntry("file", "") },
      { label: "New Folder…", run: () => createEntry("dir", "") },
    ]);
  }
  const { path, type } = row.dataset;
  const dir = type === "dir" ? path : dirname(path);
  const items = [
    { label: "New File…", run: () => createEntry("file", dir) },
    { label: "New Folder…", run: () => createEntry("dir", dir) },
    "-",
    { label: "Copy Path", run: () => navigator.clipboard?.writeText(path) },
    "-",
    { label: "Rename…", keys: "F2", run: () => renameEntry(path) },
    { label: "Delete", keys: "Delete", danger: true, run: () => deleteEntry(path, type) },
  ];
  showMenu(x, y, items);
}

// ───────── long-press = right-click on touch screens ─────────
function setupLongPress() {
  let timer = null, startX = 0, startY = 0;
  root.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    startX = e.clientX;
    startY = e.clientY;
    const row = e.target.closest(".tree-row");
    timer = setTimeout(() => {
      suppressClick = true;
      navigator.vibrate?.(12);
      openMenu(row, startX, startY);
    }, 480);
  });
  const cancel = () => clearTimeout(timer);
  root.addEventListener("pointerup", cancel);
  root.addEventListener("pointercancel", cancel);
  root.addEventListener("pointermove", (e) => {
    if (Math.abs(e.clientX - startX) > 8 || Math.abs(e.clientY - startY) > 8) cancel();
  });
}
