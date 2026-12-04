// One API for the whole app. Three kinds of workspace:
//   "server": the Node backend (real files on the laptop; build guide step 2+)
//   "local":  a folder on this device opened with "Open Folder…" (desktop Chrome/Edge)
//   "demo":   files kept in this browser's storage
import * as demo from "./demoFs.js";
import * as local from "./localFs.js";
import { state, emit } from "./store.js";
import { checkSession, showLogin } from "./access.js";

export async function initApi() {
  // another device that isn't logged in yet: show the login screen (the app behind it stays empty)
  const session = await checkSession();
  state.local = session?.local ?? true;
  if (session && !session.trusted) {
    showLogin();
    state.server = false;
    state.mode = "demo";
    emit("mode");
    return state.mode;
  }
  try {
    const res = await fetch("/api/info", { signal: AbortSignal.timeout(4000) });
    const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
    state.server = res.ok && isJson;
    if (state.server) {
      const info = await res.json();
      state.serverRoot = info.root ?? "";
      state.ephemeral = !!info.ephemeral;
    }
  } catch {
    state.server = false;
  }
  state.mode = state.server ? "server" : "demo";
  emit("mode");
  return state.mode;
}

async function http(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.login) showLogin(); // the login ran out on this device
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}

const q = (p) => encodeURIComponent(p);
/** Pick the implementation for the current workspace. */
const via = (server, localFn, demoFn) => (state.mode === "server" ? server() : state.mode === "local" ? localFn() : demoFn());

export const tree = async () => via(() => http("/api/fs/tree"), () => local.tree(), () => demo.tree());

export const readFile = async (path) =>
  via(async () => (await http(`/api/fs/file?path=${q(path)}`)).content, () => local.readFile(path), () => demo.readFile(path));

export const writeFile = async (path, content) =>
  via(() => http("/api/fs/file", { method: "PUT", body: JSON.stringify({ path, content }) }), () => local.writeFile(path, content), () => demo.writeFile(path, content));

export const create = async (path, type) =>
  via(() => http("/api/fs/create", { method: "POST", body: JSON.stringify({ path, type }) }), () => local.create(path, type), () => demo.create(path, type));

export const rename = async (from, to) =>
  via(() => http("/api/fs/rename", { method: "POST", body: JSON.stringify({ from, to }) }), () => local.rename(from, to), () => demo.rename(from, to));

export const remove = async (path) =>
  via(() => http(`/api/fs/file?path=${q(path)}`, { method: "DELETE" }), () => local.remove(path), () => demo.remove(path));

/** Full-text search → [{ path, line, text }] */
export const search = async (query) =>
  via(() => http(`/api/search?q=${q(query)}`), () => local.search(query), () => demo.search(query));

/** A file as a Blob (works for images and other binary files). Used by the Live Server. */
export const readBlob = async (path) =>
  via(
    async () => {
      const res = await fetch(`/api/fs/raw?path=${q(path)}`);
      if (!res.ok) throw new Error(`Not found: ${path}`);
      return res.blob();
    },
    () => local.readBlob(path),
    async () => new Blob([demo.readFile(path)])
  );

/** Demo mode only: restore the sample files. */
export const resetDemo = () => demo.reset();
