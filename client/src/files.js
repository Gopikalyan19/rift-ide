// File actions: everything that changes files or tabs goes through here.
import * as api from "./api.js";
import { state, emit, isDirty } from "./store.js";
import { toast, basename, dirname } from "./ui.js";
import { ask, choose, confirmDanger } from "./dialog.js";
import { saveExternal } from "./workspace.js";
import { isBinary } from "./panels/viewer.js";

const under = (p, dir) => p === dir || p.startsWith(dir + "/");
const validName = (v) => (/[\\:*?"<>|]/.test(v) ? 'Names can\'t contain \\ : * ? " < > |' : v.split("/").some((s) => s === ".." || s === ".") ? "Names can't contain . or .. segments" : null);

export async function refreshTree() {
  try {
    state.tree = await api.tree();
  } catch (e) {
    toast(`Couldn't load files: ${e.message}`, true);
  }
  emit("tree");
}

/** Open a file in a tab. `line` (1-based) jumps to that line. */
// ───────── virtual tabs: pages that aren't files (e.g. an extension's details page) ─────────
const virtualOpeners = new Map(); // path prefix → function(path) that opens it

export function registerVirtual(prefix, opener) {
  virtualOpeners.set(prefix, opener);
}

/** Open (or focus) a page tab. `data` describes the page: { kind, id, icon, color }. */
export function openVirtual(path, title, data) {
  if (!state.tabs.some((t) => t.path === path)) state.tabs.push({ path, title, content: "", saved: "", virtual: data });
  state.active = path;
  emit("tabs");
  emit("active");
  emit("open", path);
}

/** Open a file; with `line` scroll to it, with `sel` ({ col, len }) also select that range on the line. */
export async function openFile(path, line, sel) {
  for (const [prefix, opener] of virtualOpeners) if (path.startsWith(prefix)) return opener(path);
  try {
    if (!state.tabs.some((t) => t.path === path)) {
      // images, PDFs, audio, video: shown in a viewer (panels/viewer.js), never loaded as text
      const binary = isBinary(path);
      const content = binary ? "" : await api.readFile(path);
      state.tabs.push({ path, content, saved: content, binary });
    }
    state.active = path;
    state.selectedDir = dirname(path);
    // make sure its folders are expanded so it shows in the tree
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join("/"));
    emit("tabs");
    emit("active");
    emit("open", path);
    if (line) emit("reveal", { path, line, ...sel });
  } catch (e) {
    toast(e.message, true);
  }
}

export function activate(path) {
  state.active = path;
  emit("tabs");
  emit("active");
}

function removeTab(path) {
  const i = state.tabs.findIndex((t) => t.path === path);
  if (i < 0) return;
  state.tabs.splice(i, 1);
  emit("closed", path);
  if (state.active === path) {
    state.active = (state.tabs[i] ?? state.tabs[i - 1])?.path ?? null;
    emit("active");
  }
  emit("tabs");
}

export async function closeTab(path = state.active) {
  const tab = state.tabs.find((t) => t.path === path);
  if (!tab) return;
  if (isDirty(tab)) {
    const choice = await choose({
      title: `Save changes to ${basename(path)}?`,
      message: "Your changes will be lost if you don't save them.",
      buttons: [
        { id: "discard", label: "Don't save" },
        { id: "cancel", label: "Cancel" },
        { id: "save", label: "Save", variant: "primary" },
      ],
    });
    if (!choice || choice === "cancel") return;
    if (choice === "save" && !(await saveFile(path))) return;
  }
  removeTab(path);
}

export async function closeOthers(path) {
  for (const t of [...state.tabs]) if (t.path !== path) await closeTab(t.path);
}

let autoSaveTimer;
/** Called by the editor on every change. Only re-renders tabs when the dirty state flips. */
export function updateContent(path, content) {
  const tab = state.tabs.find((t) => t.path === path);
  if (!tab) return;
  const wasDirty = isDirty(tab);
  tab.content = content;
  if (wasDirty !== isDirty(tab)) emit("tabs");
  emit("content", path);
  if (state.autoSave) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => saveFile(path, { quiet: true }), 900);
  }
}

/** Returns true when saved. */
export async function saveFile(path = state.active, { quiet = false } = {}) {
  const tab = state.tabs.find((t) => t.path === path);
  if (!tab) return false;
  if (tab.virtual || tab.binary) return true; // pages and viewers have nothing to save (and must never write "" over an image)
  if (!isDirty(tab) && quiet) return true;
  try {
    const content = tab.content;
    // files opened from outside the workspace (File → Open File…) save back to where they came from
    if (tab.external) await saveExternal(tab);
    else await api.writeFile(path, content);
    tab.saved = content;
    emit("tabs");
    emit("saved", path);
    if (!quiet) toast(`Saved ${basename(path)}`);
    return true;
  } catch (e) {
    toast(`Save failed: ${e.message}`, true);
    return false;
  }
}

export async function saveAll() {
  const dirty = state.tabs.filter(isDirty);
  for (const t of dirty) await saveFile(t.path, { quiet: true });
  toast(dirty.length ? `Saved ${dirty.length} file${dirty.length > 1 ? "s" : ""}` : "Nothing to save");
}

export async function createEntry(type, inDir = state.selectedDir) {
  const kind = type === "dir" ? "folder" : "file";
  const name = await ask({
    title: `New ${kind}`,
    message: inDir ? `Inside ${inDir}/` : "At the top of the workspace",
    placeholder: type === "dir" ? "components" : "index.html",
    confirmText: "Create",
    validate: validName,
  });
  if (!name) return;
  const path = inDir ? `${inDir}/${name}` : name;
  try {
    await api.create(path, type);
    if (inDir) state.expanded.add(inDir);
    if (type === "dir") state.expanded.add(path);
    await refreshTree();
    if (type === "file") await openFile(path);
    else state.selectedDir = path;
  } catch (e) {
    toast(e.message, true);
  }
}

export async function renameEntry(path) {
  const name = await ask({ title: "Rename", value: basename(path), confirmText: "Rename", selectStem: true, validate: validName });
  if (!name || name === basename(path)) return;
  const dir = dirname(path);
  const to = dir ? `${dir}/${name}` : name;
  try {
    await api.rename(path, to);
    for (const tab of state.tabs) {
      if (under(tab.path, path)) {
        const from = tab.path;
        tab.path = to + tab.path.slice(path.length);
        emit("renamed", { from, to: tab.path });
        if (state.active === from) state.active = tab.path;
      }
    }
    state.expanded = new Set([...state.expanded].map((p) => (under(p, path) ? to + p.slice(path.length) : p)));
    await refreshTree();
    emit("tabs");
    emit("active");
  } catch (e) {
    toast(e.message, true);
  }
}

export async function deleteEntry(path, type) {
  const ok = await confirmDanger(
    `Delete ${basename(path)}?`,
    type === "dir" ? "This folder and everything inside it will be permanently deleted." : "This file will be permanently deleted."
  );
  if (!ok) return;
  try {
    await api.remove(path);
    for (const tab of [...state.tabs]) if (under(tab.path, path)) removeTab(tab.path);
    await refreshTree();
    toast(`Deleted ${basename(path)}`);
  } catch (e) {
    toast(e.message, true);
  }
}

export async function resetDemoFiles() {
  if (!(await confirmDanger("Reset demo files?", "All files in this browser go back to the samples. Your edits will be lost.", "Reset"))) return;
  api.resetDemo();
  for (const t of [...state.tabs]) removeTab(t.path);
  state.expanded.clear();
  await refreshTree();
  await openFile("README.md");
}
