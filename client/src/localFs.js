// A real folder on this device, opened with the File System Access API (desktop Chrome / Edge).
// Every edit, create, rename and delete happens directly on disk.
import { idbGet, idbSet } from "./idb.js";

export const supported = typeof window.showDirectoryPicker === "function";

const IGNORED = new Set(["node_modules", ".git", "dist", "build", ".next", ".cache", "__pycache__", ".venv"]);
const MAX_ENTRIES = 5000;      // stop walking huge folders
const MAX_FILE = 5 * 1024 * 1024; // refuse to open files larger than 5 MB as text

let root = null;
export const setRoot = (handle) => (root = handle);
export const rootName = () => root?.name ?? "";

// ───────── permissions + remembered folders ─────────
export async function hasPermission(handle, ask = false) {
  const opts = { mode: "readwrite" };
  if ((await handle.queryPermission?.(opts)) === "granted") return true;
  if (!ask) return false;
  return (await handle.requestPermission(opts)) === "granted";
}

export async function recentFolders() {
  return (await idbGet("recentFolders").catch(() => null)) ?? [];
}

export async function remember(handle) {
  const list = [{ name: handle.name, handle }];
  for (const item of await recentFolders()) {
    if (list.length >= 5) break;
    if (!(await item.handle.isSameEntry(handle))) list.push(item);
  }
  await idbSet("recentFolders", list);
  await idbSet("lastFolder", handle);
}

export const forgetLast = () => idbSet("lastFolder", null);

/** Remove one folder from the recent list (the folder itself is not touched). */
export async function forgetFolder(handle) {
  const kept = [];
  for (const item of await recentFolders()) if (!(await item.handle.isSameEntry(handle))) kept.push(item);
  await idbSet("recentFolders", kept);
  const last = await lastFolder();
  if (last && (await last.isSameEntry(handle))) await forgetLast();
}

export async function clearRecentFolders() {
  await idbSet("recentFolders", []);
  await forgetLast();
}
export const lastFolder = () => idbGet("lastFolder").catch(() => null);

// ───────── helpers ─────────
function parts(path) {
  const p = String(path).split("/").filter(Boolean);
  if (p.some((s) => s === "." || s === "..")) throw new Error(`Invalid path: ${path}`);
  return p;
}

async function dirAt(path, create = false) {
  let h = root;
  for (const name of parts(path)) h = await h.getDirectoryHandle(name, { create });
  return h;
}

async function parentAndName(path, create = false) {
  const p = parts(path);
  const name = p.pop();
  if (!name) throw new Error("Invalid path");
  return [await dirAt(p.join("/"), create), name];
}

async function getEntry(path) {
  const [dir, name] = await parentAndName(path);
  try { return await dir.getFileHandle(name); } catch { /* not a file */ }
  try { return await dir.getDirectoryHandle(name); } catch { /* not a folder either */ }
  return null;
}

const sortNodes = (a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1);

// ───────── file system API (same shape as demoFs / server) ─────────
export async function tree() {
  let count = 0;
  async function walk(dir, prefix) {
    const nodes = [];
    for await (const [name, child] of dir.entries()) {
      if (IGNORED.has(name) || ++count > MAX_ENTRIES) continue;
      const path = prefix ? `${prefix}/${name}` : name;
      if (child.kind === "directory") nodes.push({ name, path, type: "dir", children: await walk(child, path) });
      else nodes.push({ name, path, type: "file" });
    }
    return nodes.sort(sortNodes);
  }
  return walk(root, "");
}

export async function readFile(path) {
  const [dir, name] = await parentAndName(path);
  const file = await (await dir.getFileHandle(name)).getFile();
  if (file.size > MAX_FILE) throw new Error(`${name} is too large to open (${(file.size / 1048576).toFixed(1)} MB)`);
  return file.text();
}

/** The raw file (images, fonts…), used by the Live Server. */
export async function readBlob(path) {
  const [dir, name] = await parentAndName(path);
  return (await dir.getFileHandle(name)).getFile();
}

export async function writeFile(path, content) {
  const [dir, name] = await parentAndName(path, true);
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writable.write(content);
  await writable.close();
}

export async function create(path, type) {
  if (await getEntry(path)) throw new Error(`${path} already exists`);
  if (type === "dir") await dirAt(path, true);
  else await writeFile(path, "");
}

export async function remove(path) {
  const [dir, name] = await parentAndName(path);
  await dir.removeEntry(name, { recursive: true });
}

async function copyEntry(entry, toPath) {
  if (entry.kind === "file") {
    const [dir, name] = await parentAndName(toPath, true);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(await entry.getFile());
    await w.close();
  } else {
    await dirAt(toPath, true);
    for await (const [name, child] of entry.entries()) await copyEntry(child, `${toPath}/${name}`);
  }
}

export async function rename(from, to) {
  if (from === to) return;
  if (await getEntry(to)) throw new Error(`${to} already exists`);
  const entry = await getEntry(from);
  if (!entry) throw new Error(`Not found: ${from}`);
  // Chrome can move in place; elsewhere copy + delete
  const [toDir, toName] = await parentAndName(to, true);
  if (typeof entry.move === "function") {
    try { await entry.move(toDir, toName); return; } catch { /* fall back to copy */ }
  }
  await copyEntry(entry, to);
  await remove(from);
}

const TEXT_EXT = /\.(html?|css|m?js|cjs|jsx|tsx?|json|md|txt|py|java|c|cpp|h|cs|go|rs|rb|php|sh|ya?ml|toml|xml|svg|ini|env|sql|vue|svelte)$/i;

export async function search(query, limit = 300) {
  const q = query.toLowerCase();
  const results = [];
  const files = [];
  (function collect(nodes) { for (const n of nodes) n.type === "dir" ? collect(n.children) : files.push(n.path); })(await tree());
  for (const path of files) {
    if (!TEXT_EXT.test(path)) continue;
    let text;
    try { text = await readFile(path); } catch { continue; }
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        results.push({ path, line: i + 1, text: lines[i] });
        if (results.length >= limit) return results;
      }
    }
  }
  return results;
}
