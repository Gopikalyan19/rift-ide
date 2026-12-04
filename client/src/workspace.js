// Opening things from the device: Open File, Open Folder, Import, Save As, Download, Close Folder.
// Desktop Chrome/Edge: real files and folders are edited in place (File System Access API).
// Other browsers / phones: files are copied into the browser workspace instead.
import * as api from "./api.js";
import * as local from "./localFs.js";
import { state, emit, activeTab } from "./store.js";
import { toast, basename } from "./ui.js";
import { refreshTree, closeTab, openFile } from "./files.js";

const canPickFiles = typeof window.showOpenFilePicker === "function";
const canSaveAs = typeof window.showSaveFilePicker === "function";
const MAX_FILE = 5 * 1024 * 1024;

/** Fallback picker for browsers without the File System Access API (phones, Firefox, Safari). */
function pickFiles({ directory = false, multiple = true } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    if (directory) input.webkitdirectory = true;
    input.style.display = "none";
    input.addEventListener("change", () => { resolve([...input.files]); input.remove(); });
    input.addEventListener("cancel", () => { resolve([]); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

const aborted = (e) => e?.name === "AbortError";

// ───────────────────────── switching workspace ─────────────────────────
/** Close every tab (asking to save), then switch to another workspace. Returns false if cancelled. */
async function switchWorkspace(mode, handle = null) {
  for (const t of [...state.tabs]) {
    await closeTab(t.path);
    if (state.tabs.includes(t)) return false; // user pressed Cancel
  }
  if (mode === "local") {
    local.setRoot(handle);
    state.workspaceName = handle.name;
    await local.remember(handle);
  } else {
    state.workspaceName = "workspace";
    await local.forgetLast();
  }
  state.mode = mode;
  state.pendingFolder = null;
  state.expanded.clear();
  state.selectedDir = "";
  emit("mode");
  emit("workspace");
  await refreshTree();
  return true;
}

export async function openFolder() {
  if (local.supported) {
    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: "rift-folder", mode: "readwrite" });
    } catch (e) {
      if (!aborted(e)) toast(e.message, true);
      return;
    }
    if (await switchWorkspace("local", handle)) toast(`Opened folder "${handle.name}". Edits are saved to your device.`);
    return;
  }

  // Fallback: copy the folder's files into the browser workspace
  const files = await pickFiles({ directory: true });
  if (!files.length) return;
  if (state.mode === "local") await switchWorkspace(state.server ? "server" : "demo");
  const count = await importInto("", files);
  toast(`Copied ${count} file${count === 1 ? "" : "s"} into the browser workspace (this browser can't edit folders in place).`);
}

/** Reopen a remembered folder (needs a click, because the browser asks for permission again). */
export async function reopenFolder(handle) {
  try {
    if (!(await local.hasPermission(handle, true))) return toast("Permission to the folder was not granted.", true);
    if (await switchWorkspace("local", handle)) toast(`Reopened "${handle.name}"`);
  } catch (e) {
    toast(`Couldn't reopen the folder: ${e.message}`, true);
  }
}

export async function closeFolder() {
  if (state.mode !== "local") return;
  const name = state.workspaceName;
  // back to the backend's workspace when it's running, otherwise to the browser one
  if (await switchWorkspace(state.server ? "server" : "demo")) toast(`Closed "${name}"`);
}

/** On startup: reopen the last folder automatically if the browser still allows it. */
export async function restoreLastFolder() {
  if (!local.supported || state.mode !== "demo") return;
  const handle = await local.lastFolder();
  if (!handle) return;
  if (await local.hasPermission(handle, false)) {
    local.setRoot(handle);
    state.mode = "local";
    state.workspaceName = handle.name;
    emit("mode");
    emit("workspace");
  } else {
    state.pendingFolder = handle; // the start page offers a "Reopen" button
    emit("workspace");
  }
}

// ───────────────────────── files from outside the workspace ─────────────────────────
function uniqueExternalPath(name) {
  let path = `@external/${name}`;
  for (let i = 2; state.tabs.some((t) => t.path === path); i++) path = `@external/${i}-${name}`;
  return path;
}

async function openExternal(file, handle) {
  if (file.size > MAX_FILE) return toast(`${file.name} is too large to open`, true);
  // already open? just switch to it
  if (handle) {
    for (const t of state.tabs) {
      if (t.external?.handle && (await t.external.handle.isSameEntry(handle))) {
        state.active = t.path;
        emit("tabs"); emit("active");
        return;
      }
    }
  }
  const content = await file.text();
  const path = uniqueExternalPath(file.name);
  state.tabs.push({ path, content, saved: content, external: { handle, name: file.name } });
  state.active = path;
  emit("tabs"); emit("active"); emit("open", path);
}

export async function openFileFromDevice() {
  if (canPickFiles) {
    let handles;
    try {
      handles = await window.showOpenFilePicker({ id: "rift-file", multiple: true });
    } catch (e) {
      if (!aborted(e)) toast(e.message, true);
      return;
    }
    for (const h of handles) await openExternal(await h.getFile(), h);
    return;
  }
  const files = await pickFiles({ multiple: true });
  for (const f of files) await openExternal(f, null);
  if (files.length) toast("Opened a copy. Use Save As or Download to keep your changes.");
}

/** Save a tab that came from outside the workspace. Returns true when saved. */
export async function saveExternal(tab) {
  const { handle } = tab.external;
  if (handle) {
    if (!(await local.hasPermission(handle, true))) throw new Error("Permission to save was not granted");
    const w = await handle.createWritable();
    await w.write(tab.content);
    await w.close();
    return true;
  }
  // no write access (phone / other browsers): offer it as a download
  download(tab.external.name, tab.content);
  return true;
}

// ───────────────────────── import / save as / download ─────────────────────────
async function importInto(dir, files) {
  let count = 0;
  for (const f of files) {
    if (f.size > MAX_FILE) continue;
    const rel = f.webkitRelativePath || f.name;
    const path = dir ? `${dir}/${rel}` : rel;
    try {
      await api.writeFile(path, await f.text());
      count++;
    } catch (e) {
      toast(`Couldn't import ${rel}: ${e.message}`, true);
    }
  }
  await refreshTree();
  return count;
}

export async function importFiles() {
  const files = await pickFiles({ multiple: true });
  if (!files.length) return;
  const dir = state.selectedDir;
  const count = await importInto(dir, files);
  if (count) {
    toast(`Imported ${count} file${count === 1 ? "" : "s"}${dir ? ` into ${dir}/` : ""}`);
    if (count === 1) openFile(dir ? `${dir}/${files[0].name}` : files[0].name);
  }
}

function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadFile() {
  const tab = activeTab();
  if (!tab) return;
  download(tab.external?.name ?? basename(tab.path), tab.content);
  toast(`Downloaded ${basename(tab.path)}`);
}

export async function saveAs() {
  const tab = activeTab();
  if (!tab) return;
  const name = tab.external?.name ?? basename(tab.path);
  if (!canSaveAs) return downloadFile();
  let handle;
  try {
    handle = await window.showSaveFilePicker({ id: "rift-save", suggestedName: name });
  } catch (e) {
    if (!aborted(e)) toast(e.message, true);
    return;
  }
  const w = await handle.createWritable();
  await w.write(tab.content);
  await w.close();
  if (tab.external) {
    // this tab now points at the new file
    tab.external = { handle, name: handle.name };
    tab.saved = tab.content;
    emit("tabs");
  }
  toast(`Saved a copy as ${handle.name}`);
}

