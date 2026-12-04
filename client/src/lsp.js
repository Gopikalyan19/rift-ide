// Language servers in the editor (build guide step 12): autocomplete, hover, errors, go to definition.
// One WebSocket per language to /ws/lsp/<language> (server/src/lsp.js runs the real servers). Rift keeps one
// EditorView and swaps each tab's state in, so documents are tracked here by path: opened once, kept in sync with
// full-text changes, closed with the tab. Errors come either pushed (HTML, CSS, JSON) or pulled (TypeScript, Python).
import { ViewPlugin, hoverTooltip, keymap, EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { setDiagnostics } from "@codemirror/lint";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { state, on, emit } from "./store.js";
import { openFile } from "./files.js";
import { toast, extname } from "./ui.js";

// file type → which server, and the LSP language id; complete: use the server's completions (the CodeMirror
// language packs already complete HTML / CSS / JSON well, so those servers give hover and errors only)
const LANGS = {
  js: ["typescript", "javascript", true], mjs: ["typescript", "javascript", true], cjs: ["typescript", "javascript", true],
  jsx: ["typescript", "javascriptreact", true], ts: ["typescript", "typescript", true], mts: ["typescript", "typescript", true],
  cts: ["typescript", "typescript", true], tsx: ["typescript", "typescriptreact", true],
  py: ["python", "python", true],
  html: ["html", "html", false], htm: ["html", "html", false],
  css: ["css", "css", false], scss: ["css", "scss", false], less: ["css", "less", false],
  json: ["json", "json", false], jsonc: ["json", "jsonc", false],
};
const langOf = (path) => LANGS[extname(path)];

/** Does a language server cover this file right now? (backend workspace, on this computer) */
export const lspCovers = (path) => !!langOf(path) && state.mode === "server" && state.server && !unavailable.has(langOf(path)[0]);

// ───────── paths ↔ URIs ─────────
const rootPath = () => state.serverRoot.replace(/\\/g, "/").replace(/\/$/, "");
const toUri = (p) => `file:///${rootPath().replace(/^\//, "").split("/").map(encodeURIComponent).join("/").replace(/^([a-z])%3A/i, "$1:")}${p ? `/${p.split("/").map(encodeURIComponent).join("/")}` : ""}`;
/** A server's URI → workspace-relative path, or null when it's outside the workspace (a library, typeshed…). */
function toPath(uri) {
  let p = decodeURIComponent(new URL(uri).pathname);
  if (/^\/[a-z]:/i.test(p)) p = p.slice(1); // /c:/… → c:/…
  const root = rootPath();
  const win = /^[a-z]:/i.test(root);
  const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!same(p.slice(0, root.length), root) || p[root.length] !== "/") return null;
  return p.slice(root.length + 1);
}

// ───────── one client per language server ─────────
const clients = new Map(); // server name → client
const unavailable = new Set(); // servers that refused (another device) or aren't installed
const docs = new Map(); // path → { server, version, uri }
const diagnostics = new Map(); // path → [LSP diagnostic]

function client(server) {
  if (clients.has(server) || unavailable.has(server)) return clients.get(server) ?? null;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws/lsp/${server}`);
  const c = { ws, id: 0, pending: new Map(), caps: {}, ready: null };
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify({ jsonrpc: "2.0", ...m }));
  c.request = (method, params) => new Promise((resolve, reject) => {
    const id = ++c.id;
    c.pending.set(id, { resolve, reject });
    send({ id, method, params });
    setTimeout(() => c.pending.delete(id) && resolve(null), 15000);
  });
  c.notify = (method, params) => send({ method, params });

  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method && m.id != null) { // the server asks us something: answer simply
      const result = m.method === "workspace/configuration" ? (m.params?.items ?? []).map(() => null)
        : m.method === "workspace/workspaceFolders" ? [{ uri: toUri(""), name: "workspace" }] : null;
      return send({ id: m.id, result });
    }
    if (m.method === "textDocument/publishDiagnostics") return gotDiagnostics(m.params.uri, m.params.diagnostics);
    const p = c.pending.get(m.id);
    if (p) { c.pending.delete(m.id); m.error ? p.resolve(null) : p.resolve(m.result); }
  };
  ws.onclose = (e) => {
    clients.delete(server);
    for (const [path, d] of docs) if (d.server === server) docs.delete(path);
    for (const p of c.pending.values()) p.resolve(null);
    if (e.code === 4003 || e.code === 4004 || e.code === 4005) unavailable.add(server); // another device / not installed
    emit("lsp", { server, ready: false });
  };
  c.ready = new Promise((resolve) => {
    ws.onopen = async () => {
      const init = await c.request("initialize", {
        processId: null, rootUri: toUri(""), workspaceFolders: [{ uri: toUri(""), name: "workspace" }],
        clientInfo: { name: "Rift" },
        capabilities: {
          general: { positionEncodings: ["utf-16"] },
          workspace: { workspaceFolders: true }, // no "configuration": servers then use their defaults (CSS validation stays on)
          textDocument: {
            synchronization: { didSave: true },
            completion: { completionItem: { snippetSupport: false, documentationFormat: ["markdown", "plaintext"] }, contextSupport: true },
            hover: { contentFormat: ["markdown", "plaintext"] },
            definition: { linkSupport: true },
            publishDiagnostics: { relatedInformation: false },
            diagnostic: { dynamicRegistration: false },
          },
        },
      });
      c.caps = init?.capabilities ?? {};
      c.notify("initialized", {});
      emit("lsp", { server, ready: true });
      resolve(c);
    };
  });
  clients.set(server, c);
  return c;
}

// ───────── documents ─────────
async function open(path, text) {
  if (!lspCovers(path) || docs.has(path)) return;
  const [server, languageId] = langOf(path);
  const c = client(server);
  if (!c) return;
  const d = { server, version: 1, uri: toUri(path) };
  docs.set(path, d);
  await c.ready;
  if (docs.get(path) !== d) return;
  c.notify("textDocument/didOpen", { textDocument: { uri: d.uri, languageId, version: 1, text } });
  pull(path);
}

const timers = new Map();
/** Send the new text soon (or now, before a request that needs it). */
function change(path, text, now = false) {
  const d = docs.get(path);
  if (!d) return open(path, text);
  clearTimeout(timers.get(path));
  const go = () => {
    timers.delete(path);
    const c = clients.get(d.server);
    if (!c) return;
    d.version++;
    c.notify("textDocument/didChange", { textDocument: { uri: d.uri, version: d.version }, contentChanges: [{ text }] });
    d.sent = text;
    pull(path);
  };
  if (now) return go();
  timers.set(path, setTimeout(go, 250));
}
/** Before asking about a document, make sure the server has its latest text. */
function flush(path, view) {
  if (timers.has(path)) change(path, view.state.doc.toString(), true);
}

function close(path) {
  const d = docs.get(path);
  if (!d) return;
  docs.delete(path);
  clearTimeout(timers.get(path));
  clients.get(d.server)?.notify("textDocument/didClose", { textDocument: { uri: d.uri } });
  if (diagnostics.delete(path)) emit("lsp-diagnostics");
}

/** TypeScript and Pyright wait to be asked for errors (pull diagnostics). */
async function pull(path) {
  const d = docs.get(path);
  const c = d && clients.get(d.server);
  if (!c?.caps.diagnosticProvider) return;
  const version = d.version;
  const res = await c.request("textDocument/diagnostic", { textDocument: { uri: d.uri } });
  if (res && docs.get(path) === d && d.version === version && Array.isArray(res.items)) gotDiagnostics(d.uri, res.items);
}

// ───────── errors: underlines in the editor and rows in Problems ─────────
const SEVERITY = { 1: "error", 2: "warning", 3: "info", 4: "hint" };
let activeView = null;
let activePath = null;

function gotDiagnostics(uri, list) {
  const path = toPath(uri);
  if (path == null) return;
  diagnostics.set(path, list ?? []);
  emit("lsp-diagnostics");
  if (path === activePath && activeView) paint(activeView, path);
}

const offset = (doc, pos) => {
  const line = doc.line(Math.min(Math.max(1, pos.line + 1), doc.lines));
  return Math.min(line.from + pos.character, line.to);
};

function paint(view, path) {
  const doc = view.state.doc;
  const list = (diagnostics.get(path) ?? []).map((d) => {
    const from = offset(doc, d.range.start);
    const to = Math.max(from, offset(doc, d.range.end));
    return { from, to, severity: SEVERITY[d.severity] ?? "error", message: d.message, source: d.source ?? undefined };
  });
  view.dispatch(setDiagnostics(view.state, list));
}

/** Language-server errors for the Problems panel → [{ path, line, col, severity, message }] */
export function lspProblems() {
  const out = [];
  for (const [path, list] of diagnostics) {
    for (const d of list) {
      const severity = SEVERITY[d.severity] ?? "error";
      if (severity === "hint") continue; // e.g. "unused variable" fades in the editor; too noisy for Problems
      out.push({ path, line: d.range.start.line + 1, col: d.range.start.character + 1, severity, message: d.message, source: d.source });
    }
  }
  return out;
}

// ───────── completion, hover, go to definition ─────────
const KIND = { 1: "text", 2: "method", 3: "function", 4: "function", 5: "property", 6: "variable", 7: "class", 8: "interface", 9: "namespace", 10: "property", 11: "keyword", 12: "constant", 13: "enum", 14: "keyword", 15: "text", 17: "text", 18: "text", 20: "constant", 21: "constant", 22: "class", 23: "keyword", 25: "type" };
const lspPos = (doc, pos) => { const line = doc.lineAt(pos); return { line: line.number - 1, character: pos - line.from }; };
const plain = (doc) => (typeof doc === "string" ? doc : doc?.value ?? "");

function completionSource(path) {
  return async (ctx) => {
    const d = docs.get(path);
    const c = d && clients.get(d.server);
    if (!c?.caps.completionProvider) return null;
    const word = ctx.matchBefore(/[\w$]*/);
    const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 1), ctx.pos);
    const triggers = c.caps.completionProvider.triggerCharacters ?? ["."];
    const triggered = triggers.includes(before) && word.from === ctx.pos;
    if (!ctx.explicit && !triggered && word.from === word.to) return null;
    flush(path, { state: ctx.state });
    const res = await c.request("textDocument/completion", {
      textDocument: { uri: d.uri }, position: lspPos(ctx.state.doc, ctx.pos),
      context: triggered ? { triggerKind: 2, triggerCharacter: before } : { triggerKind: 1 },
    });
    if (ctx.aborted || !res) return null;
    // the server's own order (sortText) decides between equally good matches
    const items = (Array.isArray(res) ? res : res.items ?? []).slice().sort((a, b) => (a.sortText ?? a.label).localeCompare(b.sortText ?? b.label));
    return {
      from: word.from,
      validFor: /^[\w$]*$/,
      options: items.slice(0, 500).map((it, i) => ({
        label: it.label,
        apply: it.textEdit?.newText ?? it.insertText ?? it.label,
        type: KIND[it.kind] ?? "text",
        detail: it.detail ?? it.labelDetails?.description ?? undefined,
        info: it.documentation ? () => { const el = document.createElement("div"); el.className = "lsp-doc"; el.innerHTML = DOMPurify.sanitize(marked.parse(plain(it.documentation))); return el; } : undefined,
        boost: it.preselect ? 99 : -Math.min(99, Math.floor(i / 25)),
      })),
    };
  };
}

function hover(path) {
  return hoverTooltip(async (view, pos) => {
    const d = docs.get(path);
    const c = d && clients.get(d.server);
    if (!c?.caps.hoverProvider) return null;
    flush(path, view);
    const res = await c.request("textDocument/hover", { textDocument: { uri: d.uri }, position: lspPos(view.state.doc, pos) });
    const contents = res?.contents;
    const text = Array.isArray(contents)
      ? contents.map((x) => (typeof x === "string" ? x : `\`\`\`${x.language ?? ""}\n${x.value}\n\`\`\``)).join("\n\n")
      : typeof contents === "object" && contents?.language ? `\`\`\`${contents.language}\n${contents.value}\n\`\`\`` : plain(contents);
    if (!text.trim()) return null;
    const start = res.range ? offset(view.state.doc, res.range.start) : pos;
    return {
      pos: start, end: res.range ? offset(view.state.doc, res.range.end) : pos, above: true,
      create: () => { const dom = document.createElement("div"); dom.className = "lsp-hover md"; dom.innerHTML = DOMPurify.sanitize(marked.parse(text)); return { dom }; },
    };
  }, { hideOnChange: true });
}

/** F12 / Ctrl+click: open where the symbol under the cursor is defined. */
async function goToDefinition(view, path, pos = view.state.selection.main.head) {
  const d = docs.get(path);
  const c = d && clients.get(d.server);
  if (!c?.caps.definitionProvider) return false;
  flush(path, view);
  const res = await c.request("textDocument/definition", { textDocument: { uri: d.uri }, position: lspPos(view.state.doc, pos) });
  const first = Array.isArray(res) ? res[0] : res;
  if (!first) { toast("No definition found"); return true; }
  const uri = first.targetUri ?? first.uri;
  const range = first.targetSelectionRange ?? first.range;
  const target = toPath(uri);
  if (target == null) {
    toast(`Defined in ${decodeURIComponent(uri).split("/").slice(-2).join("/")} (outside the workspace)`);
    return true;
  }
  openFile(target, range.start.line + 1, { col: range.start.character, len: Math.max(0, range.end.line === range.start.line ? range.end.character - range.start.character : 0) });
  return true;
}

// ───────── the extension each editor state gets ─────────
/** Extensions for one file: keeps it open on its language server and adds completion, hover, errors, F12. */
export function lspExtension(path) {
  const lang = langOf(path);
  if (!lang) return [];
  const sync = ViewPlugin.define((view) => {
    // a tab's state was put into the view (opened or switched to)
    activeView = view;
    activePath = path;
    if (lspCovers(path)) {
      open(path, view.state.doc.toString());
      if (diagnostics.has(path)) queueMicrotask(() => activePath === path && paint(view, path));
    }
    return {
      update(u) { if (u.docChanged && lspCovers(path)) change(path, u.state.doc.toString()); },
    };
  });
  // one source per file: CodeMirror recognises a source by identity, and a new one each time makes it ask again forever
  const source = lang[2] ? completionSource(path) : null;
  return [
    sync,
    hover(path),
    ...(source ? [EditorState.languageData.of(() => [{ autocomplete: source }])] : []),
    keymap.of([{ key: "F12", run: (view) => { goToDefinition(view, path); return true; } }]),
    EditorView.domEventHandlers({
      mousedown: (e, view) => {
        if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null) return false;
        e.preventDefault();
        goToDefinition(view, path, pos);
        return true;
      },
    }),
  ];
}

// files change on disk (agent, git, other editors) or get closed / renamed: keep servers in step
on("closed", (path) => close(path));
on("renamed", ({ from }) => close(from));
on("reloaded", (path) => { const t = state.tabs.find((x) => x.path === path); if (t && docs.has(path)) change(path, t.content, true); });
on("saved", (path) => { const d = docs.get(path); if (d) clients.get(d.server)?.notify("textDocument/didSave", { textDocument: { uri: d.uri } }); });
on("mode", () => { for (const c of clients.values()) c.ws.close(); docs.clear(); diagnostics.clear(); unavailable.clear(); emit("lsp-diagnostics"); });
