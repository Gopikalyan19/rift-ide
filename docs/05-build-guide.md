# 5. Build guide: step by step

This is the main document. Each step has:

- **Goal:** what you're building
- **Concepts:** what you'll learn
- **Tasks:** what to do, with the key code
- **✅ Done when:** a test that proves it works
- **Commit:** the message to commit with

The code here is the *important core*. You'll write the surrounding glue yourself, which is where most of the learning
happens. If you get stuck, see [09-troubleshooting-and-glossary.md](09-troubleshooting-and-glossary.md).

**Rule:** finish one step before starting the next, and commit after every step.

---

## Step 0: Environment

Follow [04-environment-setup.md](04-environment-setup.md) sections 4.1–4.4.

✅ **Done when:** `node -v`, `git --version` and `rg --version` all work inside Ubuntu.

---

## Step 1: Project skeleton

**Goal:** an empty server and an empty client that start and can talk to each other.
**Concepts:** monorepo layout, TypeScript config, the Vite dev proxy.

### 1.1 Create folders
```bash
mkdir -p ~/myide/{server/src,workspace,plugins}
cd ~/myide && git init
printf "node_modules\ndist\n.env\n.myide/\n" > .gitignore
echo "# Dev log" > DEVLOG.md
echo "<h1>Hello from workspace</h1>" > workspace/index.html
```

### 1.2 Server
```bash
cd ~/myide/server
npm init -y
npm pkg set type=module
npm pkg set scripts.dev="tsx watch src/index.ts"
npm pkg set scripts.test="vitest run"
npm i express ws node-pty chokidar openai dotenv
npm i -D typescript tsx vitest supertest @types/node @types/express @types/ws @types/supertest
npx tsc --init
```

Edit `server/tsconfig.json` so it contains these key options:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src"
  }
}
```

`server/src/config.ts`:
```ts
import "dotenv/config";
import path from "node:path";

export const PORT = Number(process.env.PORT ?? 4000);
export const HOST = process.env.HOST ?? "127.0.0.1";          // localhost only until auth exists
export const ROOT = path.resolve(process.env.WORKSPACE ?? "../workspace");
export const TOKEN = process.env.MYIDE_TOKEN ?? "";            // used from step 14
```

`server/src/index.ts`:
```ts
import express from "express";
import http from "node:http";
import { PORT, HOST, ROOT } from "./config.js";

const app = express();
app.use(express.json({ limit: "10mb" }));

app.get("/api/info", (_req, res) => res.json({ root: ROOT, version: "0.1.0" }));

// Express 5: errors thrown in async handlers arrive here
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(400).json({ error: err.message });
});

export const server = http.createServer(app);
server.listen(PORT, HOST, () => console.log(`MyIDE server on http://${HOST}:${PORT}  root=${ROOT}`));
```

### 1.3 Client
```bash
cd ~/myide
npm create vite@latest client -- --template react-ts
cd client
npm i
npm i zustand @uiw/react-codemirror @codemirror/lang-javascript @codemirror/lang-html \
  @codemirror/lang-css @codemirror/lang-json @codemirror/lang-markdown @codemirror/lang-python \
  @codemirror/merge @xterm/xterm @xterm/addon-fit react-markdown remark-gfm papaparse
npm i -D @types/papaparse
```

`client/vite.config.ts`:
```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,                 // allow phone access (step 14)
    proxy: {
      "/api":     "http://localhost:4000",
      "/preview": "http://localhost:4000",
      "/ws":      { target: "ws://localhost:4000", ws: true },
    },
  },
});
```

Test the connection in `App.tsx`: `fetch("/api/info").then(r => r.json()).then(console.log)`.

✅ **Done when:** `npm run dev` in both folders works, and the browser console shows `{ root: ".../workspace" }`.
**Commit:** `chore: project skeleton (server + client)`

---

## Step 2: File system API

**Goal:** the server can list, read, write, create, rename and delete files *safely*.
**Concepts:** REST APIs, path traversal attacks, async file I/O.

### 2.1 `safePath`, the most important function in the project
`server/src/lib/safePath.ts`:
```ts
import path from "node:path";
import { ROOT } from "../config.js";

/** Turn a workspace-relative path into an absolute path, refusing anything outside ROOT. */
export function safePath(rel: string = ""): string {
  if (typeof rel !== "string" || rel.includes("\0")) throw new Error("Invalid path");
  const full = path.resolve(ROOT, rel);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error("Path escapes workspace");
  return full;
}

export const toRel = (abs: string) => path.relative(ROOT, abs).split(path.sep).join("/");
```

Write a test straight away, in `server/src/test/safePath.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { safePath } from "../lib/safePath.js";

describe("safePath", () => {
  it("allows normal paths", () => expect(safePath("a/b.txt")).toMatch(/workspace[\/\\]a[\/\\]b\.txt$/));
  it("blocks ../ escapes", () => expect(() => safePath("../../etc/passwd")).toThrow());
  it("blocks absolute paths", () => expect(() => safePath("/etc/passwd")).toThrow());
  it("blocks sibling-prefix trick", () => expect(() => safePath("../workspace-evil/x")).toThrow());
});
```
Run it with `npm test`.

### 2.2 Routes
`server/src/routes/fs.ts`:
```ts
import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { safePath } from "../lib/safePath.js";

export const fsRouter = Router();
const IGNORED = new Set(["node_modules", ".git", ".myide", "dist"]);

type Node = { name: string; path: string; type: "file" | "dir"; children?: Node[] };

async function readTree(abs: string, rel: string): Promise<Node[]> {
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const nodes: Node[] = [];
  for (const e of entries) {
    if (IGNORED.has(e.name)) continue;
    const childRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      nodes.push({ name: e.name, path: childRel, type: "dir", children: await readTree(path.join(abs, e.name), childRel) });
    } else {
      nodes.push({ name: e.name, path: childRel, type: "file" });
    }
  }
  return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
}

fsRouter.get("/tree", async (_req, res) => res.json(await readTree(safePath(""), "")));

fsRouter.get("/file", async (req, res) => {
  const p = safePath(String(req.query.path));
  res.json({ path: req.query.path, content: await fs.readFile(p, "utf8") });
});

fsRouter.get("/raw", async (req, res) => res.sendFile(safePath(String(req.query.path))));   // images, pdf

fsRouter.put("/file", async (req, res) => {
  await fs.writeFile(safePath(req.body.path), req.body.content ?? "", "utf8");
  res.json({ ok: true });
});

fsRouter.post("/create", async (req, res) => {
  const p = safePath(req.body.path);
  if (req.body.type === "dir") await fs.mkdir(p, { recursive: true });
  else {
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, "", { flag: "wx" });          // wx = fail if it already exists
  }
  res.json({ ok: true });
});

fsRouter.post("/rename", async (req, res) => {
  await fs.rename(safePath(req.body.from), safePath(req.body.to));
  res.json({ ok: true });
});

fsRouter.delete("/file", async (req, res) => {
  await fs.rm(safePath(String(req.query.path)), { recursive: true, force: true });
  res.json({ ok: true });
});
```
Register it in `index.ts` with `app.use("/api/fs", fsRouter);`, placed **before** the error handler.

### 2.3 Test with curl
```bash
curl localhost:4000/api/fs/tree
curl "localhost:4000/api/fs/file?path=index.html"
curl -X PUT localhost:4000/api/fs/file -H "content-type: application/json" \
     -d '{"path":"test.txt","content":"hello"}'
curl "localhost:4000/api/fs/file?path=../../etc/passwd"     # must return an error
```

> **Large-project note:** reading the whole tree at once is fine for small projects. Later, you can
> switch to lazy loading (`GET /tree?dir=src` returns one level, loaded when a folder expands).

✅ **Done when:** all curl commands work, and the path traversal attempt is rejected. `npm test` passes.
**Commit:** `feat(server): file system API with safePath`

---

## Step 3: Editor UI

**Goal:** an explorer, tabs and an editor with saving. After this step you have a working (basic) code editor.
**Concepts:** React state, controlled editors, dirty tracking, keyboard shortcuts.

### 3.1 API helper: `client/src/api.ts`
```ts
export async function api<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}
```

### 3.2 Store: `client/src/stores/editor.ts`
```ts
import { create } from "zustand";
import { api } from "../api";

type Tab = { path: string; content: string; saved: string };
type State = {
  tabs: Tab[]; active: string | null;
  open(path: string): Promise<void>;
  close(path: string): void;
  update(path: string, content: string): void;
  save(path?: string): Promise<void>;
};

export const useEditor = create<State>((set, get) => ({
  tabs: [], active: null,
  async open(path) {
    if (!get().tabs.find(t => t.path === path)) {
      const { content } = await api(`/api/fs/file?path=${encodeURIComponent(path)}`);
      set(s => ({ tabs: [...s.tabs, { path, content, saved: content }] }));
    }
    set({ active: path });
  },
  close(path) {
    set(s => {
      const tabs = s.tabs.filter(t => t.path !== path);
      return { tabs, active: s.active === path ? tabs.at(-1)?.path ?? null : s.active };
    });
  },
  update(path, content) {
    set(s => ({ tabs: s.tabs.map(t => (t.path === path ? { ...t, content } : t)) }));
  },
  async save(path = get().active ?? "") {
    const tab = get().tabs.find(t => t.path === path);
    if (!tab) return;
    await api("/api/fs/file", { method: "PUT", body: JSON.stringify({ path, content: tab.content }) });
    set(s => ({ tabs: s.tabs.map(t => (t.path === path ? { ...t, saved: tab.content } : t)) }));
  },
}));
```

### 3.3 Language by extension: `client/src/components/Editor/language.ts`
```ts
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";

export function languageFor(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "js": case "mjs": case "cjs": return [javascript()];
    case "jsx": return [javascript({ jsx: true })];
    case "ts":  return [javascript({ typescript: true })];
    case "tsx": return [javascript({ jsx: true, typescript: true })];
    case "html": case "htm": return [html()];
    case "css": return [css()];
    case "json": return [json()];
    case "md": return [markdown()];
    case "py": return [python()];
    default: return [];
  }
}
```

### 3.4 Editor pane
```tsx
import CodeMirror from "@uiw/react-codemirror";
import { useEditor } from "../../stores/editor";
import { languageFor } from "./language";

export function EditorPane() {
  const { tabs, active, update } = useEditor();
  const tab = tabs.find(t => t.path === active);
  if (!tab) return <div className="empty">Open a file</div>;
  return (
    <CodeMirror
      key={tab.path}                 // new editor instance per file
      value={tab.content}
      height="100%"
      theme="dark"
      extensions={languageFor(tab.path)}
      onChange={v => update(tab.path, v)}
    />
  );
}
```

### 3.5 Everything else to build
- **Explorer:** fetch `/api/fs/tree` and render it recursively. Folders toggle open. Clicking a file calls `open(path)`.
- **Tabs:** show `●` when `content !== saved`, and an `×` button to close. Confirm before closing unsaved tabs.
- **Ctrl+S:** add a `keydown` listener on `window` that checks `(e.ctrlKey || e.metaKey) && e.key === "s"`, then calls `e.preventDefault()` and `save()`.
- **Save button:** needed for phones.
- **New, rename and delete:** a context menu on tree items (right-click now, long-press in step 14) calling `/api/fs/create`, `/rename` and `DELETE /file`, then refreshing the tree.
- **Layout:** CSS grid with the sidebar on the left (250px) and the main area on the right (tabs on top, editor below).

✅ **Done when:** you can open three files in tabs, edit them, see the ● marker, save with Ctrl+S, see the change
on disk (`cat workspace/...`), and create, rename and delete a file from the UI.
**Commit:** `feat(client): explorer, tabs, editor, save` → **tag `v0.1`** 🎉

---

## Step 4: Terminal

**Goal:** a real bash terminal in the browser.
**Concepts:** pseudo-terminals (PTY), WebSockets, terminal resize.

### 4.1 WebSocket routing: `server/src/lib/wsHub.ts`
```ts
import type { Server, IncomingMessage } from "node:http";
import { WebSocketServer, WebSocket } from "ws";

type Handler = (ws: WebSocket, req: IncomingMessage, url: URL) => void;
const routes = new Map<string, Handler>();

export function onWs(path: string, handler: Handler) { routes.set(path, handler); }

export function attachWs(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handler = [...routes].find(([p]) => url.pathname === p || url.pathname.startsWith(p + "/"))?.[1];
    if (!handler) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => handler(ws, req, url));
  });
}

// broadcast helper for /ws/events (step 7)
const listeners = new Set<WebSocket>();
export const addListener = (ws: WebSocket) => { listeners.add(ws); ws.on("close", () => listeners.delete(ws)); };
export const broadcast = (msg: unknown) => { const s = JSON.stringify(msg); listeners.forEach(ws => ws.readyState === 1 && ws.send(s)); };
```
In `index.ts`, call `attachWs(server)` after creating the server.

### 4.2 Terminal service: `server/src/services/terminal.ts`
```ts
import pty from "node-pty";
import { onWs } from "../lib/wsHub.js";
import { ROOT } from "../config.js";

onWs("/ws/terminal", ws => {
  const shell = pty.spawn("bash", ["-l"], {
    name: "xterm-256color", cols: 80, rows: 24, cwd: ROOT,
    env: { ...process.env, TERM: "xterm-256color" } as Record<string, string>,
  });
  shell.onData(d => ws.readyState === 1 && ws.send(JSON.stringify({ t: "out", d })));
  shell.onExit(() => ws.close());
  ws.on("message", raw => {
    const m = JSON.parse(raw.toString());
    if (m.t === "in") shell.write(m.d);
    if (m.t === "resize") shell.resize(Math.max(m.cols, 2), Math.max(m.rows, 2));
  });
  ws.on("close", () => shell.kill());
});
```
Import it once in `index.ts` with `import "./services/terminal.js";`.

### 4.3 Terminal component: `client/src/components/Terminal/TerminalView.tsx`
```tsx
import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

export function TerminalView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const term = new Terminal({ cursorBlink: true, fontSize: 14, convertEol: false });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(ref.current!);
    fit.fit();

    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws/terminal`);
    const sendResize = () => ws.readyState === 1 && ws.send(JSON.stringify({ t: "resize", cols: term.cols, rows: term.rows }));
    ws.onopen = sendResize;
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === "out") term.write(m.d); };
    const sub = term.onData(d => ws.readyState === 1 && ws.send(JSON.stringify({ t: "in", d })));

    const ro = new ResizeObserver(() => { fit.fit(); sendResize(); });
    ro.observe(ref.current!);
    return () => { ro.disconnect(); sub.dispose(); ws.close(); term.dispose(); };
  }, []);
  return <div ref={ref} style={{ height: "100%", width: "100%" }} />;
}
```
> React StrictMode runs effects twice in development, so you'll see two connections open and one close.
> That's normal, and the cleanup function handles it.

**Extra:** support multiple terminals by rendering several `<TerminalView/>` components with a terminal tab bar.

✅ **Done when:** `ls`, `cd`, `node -v`, `python3`, `npm init -y` and even `htop` and `vim` work, and resizing the panel
re-wraps the text.
**Commit:** `feat: integrated terminal (node-pty + xterm.js)`

---

## Step 5: Run, Stop and live preview

**Goal:** a Run button that starts a dev server, plus a preview pane showing the result.
**Concepts:** child processes, process groups, HTTP proxying, iframes.

### 5.1 Run manager: `server/src/services/runManager.ts`
```ts
import { spawn, ChildProcess } from "node:child_process";
import { ROOT } from "../config.js";
import { onWs } from "../lib/wsHub.js";
import type { WebSocket } from "ws";

let proc: ChildProcess | null = null;
const viewers = new Set<WebSocket>();
const emit = (m: unknown) => viewers.forEach(ws => ws.send(JSON.stringify(m)));

onWs("/ws/run", ws => { viewers.add(ws); ws.on("close", () => viewers.delete(ws)); });

export function start(command: string) {
  if (proc) throw new Error("Already running. Stop first.");
  proc = spawn("bash", ["-lc", command], { cwd: ROOT, detached: true, env: { ...process.env, FORCE_COLOR: "1" } });
  emit({ type: "started", command, pid: proc.pid });
  proc.stdout!.on("data", d => emit({ type: "out", d: d.toString() }));
  proc.stderr!.on("data", d => emit({ type: "out", d: d.toString() }));
  proc.on("exit", code => { emit({ type: "exit", code }); proc = null; });
}

export function stop() {
  if (!proc?.pid) return;
  try { process.kill(-proc.pid, "SIGTERM"); }   // minus = whole process group (npm → vite → esbuild)
  catch { proc.kill("SIGTERM"); }
}

export const isRunning = () => proc !== null;
```
Routes (`routes/run.ts`): `POST /api/run/start {command}`, `POST /api/run/stop` and `GET /api/run/status`.

Store a default command per project in `workspace/.myide.json`, for example
`{ "run": "npm run dev", "previewPort": 5173 }`. A plain HTML project can use
`{ "run": "python3 -m http.server 5500", "previewPort": 5500 }`.

### 5.2 Preview proxy: `server/src/routes/preview.ts`
```ts
import http from "node:http";
import type { Express } from "express";

export function mountPreview(app: Express) {
  app.use("/preview/:port", (req, res) => {
    const port = Number(req.params.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return res.status(400).send("bad port");
    const upstream = http.request(
      { host: "127.0.0.1", port, path: req.url, method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${port}` } },
      up => { res.writeHead(up.statusCode ?? 502, up.headers); up.pipe(res); }
    );
    upstream.on("error", () => res.status(502).send(`Nothing is running on port ${port}. Press Run first.`));
    req.pipe(upstream);
  });
}
```
⚠️ Call `mountPreview(app)` **before** `app.use(express.json())`. Otherwise the JSON parser consumes POST bodies before they can be forwarded.

> **Subpath gotcha:** tools like Vite generate absolute URLs (`/@vite/client`, `/src/main.tsx`) that don't
> include `/preview/5173/`. Fix it by starting Vite with a base path: `npx vite --base /preview/5173/`.
> Plain HTML with *relative* links (`href="style.css"`) works without changes. Alternatively, open the dev server
> port directly (`http://<laptop>:5173`), which works over Tailscale.

### 5.3 Client
- **Run bar:** a ▶ Run or ■ Stop button, plus the command text (editable).
- **Output panel:** reuse xterm in read-only mode, or use a `<pre>`, fed by `/ws/run`.
- **Preview pane:** `<iframe key={reloadKey} src={`/preview/${port}/`} />` with Reload and "open in new tab" buttons.
- **Auto-reload:** bump `reloadKey` after every save (in step 7, after every file change event).

✅ **Done when:** with `workspace/index.html` and `python3 -m http.server 5500` as the run command, you press Run, the
preview shows the page, you edit the heading and save, and the preview updates. Stop kills the server.
**Commit:** `feat: run/stop manager and live preview proxy` → **tag `v0.2` after step 6**

---

## Step 6: File viewers

**Goal:** a Preview toggle that renders each file type properly.

| Type | Implementation |
|---|---|
| `.md` | `<ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>` + CSS for headings, tables and code |
| `.html` | iframe → `/preview/<port>/<path>` if a server is running, otherwise `<iframe srcDoc={content} sandbox="allow-scripts">` |
| `.png .jpg .gif .webp` | `<img src={`/api/fs/raw?path=${encodeURIComponent(path)}`} />` |
| `.svg` | Same as images (an `<img>` tag doesn't run scripts inside the SVG, which is safer) |
| `.pdf` | `<iframe src="/api/fs/raw?path=…">`. Android Chrome often downloads it instead, so render pages with `pdfjs-dist` on `<canvas>`. |
| `.json` | `JSON.stringify(JSON.parse(content), null, 2)` in a read-only CodeMirror, and show the parse error if it's invalid |
| `.csv` | `Papa.parse(content, { header: true })` → `<table>`, limited to the first 1,000 rows |

Binary files (images, PDF) must **not** be opened as text tabs. Decide by file extension in `open()`.

✅ **Done when:** each type in the table previews correctly. Markdown updates as you type.
**Commit:** `feat: file viewers (md, images, svg, pdf, json, csv)` → **tag `v0.2`** 🎉

---

## Step 7: File watching

**Goal:** changes made outside the editor (terminal, `git checkout`, AI) show up immediately.
**Concepts:** file system events, the observer pattern, debouncing.

`server/src/services/watcher.ts`:
```ts
import chokidar from "chokidar";
import { ROOT } from "../config.js";
import { toRel } from "../lib/safePath.js";
import { onWs, addListener, broadcast } from "../lib/wsHub.js";

onWs("/ws/events", ws => addListener(ws));

chokidar
  .watch(ROOT, {
    ignored: (p: string) => /(^|[\/\\])(node_modules|\.git|\.myide|dist)([\/\\]|$)/.test(p),
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 150 },
  })
  .on("all", (event, abs) => broadcast({ type: "fs", event, path: toRel(abs) }));
```
Client: connect to `/ws/events`. On `add`, `addDir`, `unlink` or `unlinkDir`, refresh the tree (debounced by 200 ms).
On `change` for an open tab:
- with no unsaved edits: reload its content silently
- with unsaved edits: show "File changed on disk. Reload or keep mine?"

✅ **Done when:** running `touch a.js` or `rm a.js` in the terminal updates the tree, and `echo hi >> index.html` updates the
open tab and the preview.
**Commit:** `feat: file watcher with live tree and tab refresh`

---

## Step 8: Search and find/replace

**Goal:** search across all files, and find and replace in the current file.

### 8.1 Helper: `server/src/lib/exec.ts`
```ts
import { execFile } from "node:child_process";
import { ROOT } from "../config.js";

export function run(cmd: string, args: string[], opts: { cwd?: string; timeout?: number } = {}) {
  return new Promise<{ stdout: string; stderr: string; code: number }>(resolve => {
    execFile(cmd, args, { cwd: opts.cwd ?? ROOT, timeout: opts.timeout ?? 30_000, maxBuffer: 20 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ stdout, stderr, code: err ? (typeof err.code === "number" ? err.code : 1) : 0 }));
  });
}
```
`execFile` passes arguments as an array with **no shell**, so a search query like `"; rm -rf /"` is harmless.

### 8.2 Search route
```ts
searchRouter.get("/", async (req, res) => {
  const q = String(req.query.q ?? "");
  if (!q) return res.json([]);
  const { stdout } = await run("rg", ["--json", "-n", "--max-count", "50", "--max-columns", "300", "--", q, "."]);
  // rg exits with code 1 when nothing matches. That is not an error.
  const results = stdout.split("\n").filter(Boolean).map(l => JSON.parse(l))
    .filter(e => e.type === "match")
    .map(e => ({ path: e.data.path.text.replace(/^\.\//, ""), line: e.data.line_number, text: e.data.lines.text.trimEnd() }));
  res.json(results.slice(0, 500));
});
```
ripgrep respects `.gitignore` automatically, so `node_modules` is skipped.

### 8.3 Client
- **Search panel:** an input (debounced by 300 ms) and results grouped by file. Tapping a result opens the file and jumps to the line
  with `view.dispatch({ selection: { anchor: view.state.doc.line(n).from }, scrollIntoView: true })`.
  Get `view` from `@uiw/react-codemirror`'s `onCreateEditor` callback.
- **Find and replace in a file:** already included. CodeMirror's basic setup includes `@codemirror/search` (Ctrl+F).
  Add a 🔍 button for phones that calls `openSearchPanel(view)`.

✅ **Done when:** searching a word lists matches across files, tapping one jumps to the line, and Ctrl+F replace works.
**Commit:** `feat: workspace search (ripgrep) and find/replace`

---

## Step 9: Git panel

**Goal:** see changes, view diffs, commit and switch branches without typing git commands.
**Concepts:** how Git reports status, and running command-line tools safely.

`server/src/routes/git.ts` (all through `run("git", [...])`):

| Endpoint | Command |
|---|---|
| `GET /api/git/status` | `git status --porcelain=v1 -b` → parse `XY path` lines |
| `GET /api/git/diff?path=` | `git diff -- <path>` (unstaged) or `git diff --cached -- <path>` |
| `GET /api/git/show?path=&ref=HEAD` | `git show HEAD:<path>` (original content for a side-by-side diff) |
| `POST /api/git/stage {paths}` | `git add -- ...paths` |
| `POST /api/git/unstage {paths}` | `git restore --staged -- ...paths` |
| `POST /api/git/commit {message}` | `git commit -m <message>` |
| `GET /api/git/log` | `git log --pretty=format:%h%x09%an%x09%ar%x09%s -n 50` |
| `GET /api/git/branches` | `git branch --format=%(refname:short)%x09%(HEAD)` |
| `POST /api/git/checkout {branch, create?}` | `git switch <branch>` or `git switch -c <branch>` |
| `POST /api/git/init` | `git init` |

Parsing `git status --porcelain`:
```ts
const files = stdout.split("\n").filter(l => l && !l.startsWith("##")).map(l => ({
  index: l[0],          // staged state:   M A D R ?
  worktree: l[1],       // unstaged state: M D ?
  path: l.slice(3),
}));
```

Client Git panel:
- A "Staged" list and a "Changes" list, with +/− buttons to stage or unstage.
- Tapping a file opens a diff view. Use `@codemirror/merge`, with `git show HEAD:path` on the left and the current file on the right.
- A commit message box and a Commit button.
- A branch dropdown at the top. Show a dot next to changed files in the explorer.

> Push and pull need credentials. For now, do them in the terminal (`git push`). A GitHub personal access token
> or SSH key set up in WSL works for both.

✅ **Done when:** you edit a file, it appears under Changes, the diff is shown, you stage and commit, and `git log` shows the commit.
You can create and switch branches from the UI.
**Commit:** `feat: git panel (status, diff, stage, commit, branches, log)` → **tag `v0.3`** 🎉

---

## Step 10: AI chat

**Goal:** a chat panel that streams answers from a local or free cloud model.
**Concepts:** LLM chat APIs, streaming, context windows, prompt construction.

Install Ollama first ([04-environment-setup.md §4.5](04-environment-setup.md)).

`server/.env`:
```env
AI_URL=http://localhost:11434/v1
AI_KEY=ollama
AI_MODEL=qwen2.5-coder:7b
```

`server/src/ai/client.ts`:
```ts
import OpenAI from "openai";
export const ai = new OpenAI({ baseURL: process.env.AI_URL, apiKey: process.env.AI_KEY ?? "none" });
export const MODEL = process.env.AI_MODEL ?? "qwen2.5-coder:7b";
```

`server/src/ai/chat.ts`, a streaming chat over `/ws/agent` (step 11 extends this same socket):
```ts
import { ai, MODEL } from "./client.js";
import type { WebSocket } from "ws";

export async function streamChat(ws: WebSocket, messages: OpenAI.ChatCompletionMessageParam[]) {
  const stream = await ai.chat.completions.create({ model: MODEL, messages, stream: true });
  let full = "";
  for await (const chunk of stream) {
    const d = chunk.choices[0]?.delta?.content;
    if (d) { full += d; ws.send(JSON.stringify({ type: "token", d })); }
  }
  ws.send(JSON.stringify({ type: "done" }));
  return full;
}
```
(Add `import type OpenAI from "openai";` at the top.)

Client chat panel:
- A message list that renders the assistant's Markdown with `react-markdown`, plus a **Copy** button on code blocks.
- An input and a Send button. Disable Send while streaming, and add a Stop button that closes or aborts the request.
- An **"Include current file"** toggle that adds `File: <path>\n\`\`\`\n<content>\n\`\`\`` to the user message.
- A model selector (Local or Gemini) that switches which `.env` profile the server uses. You can start with
  a server restart and add live switching later.

**Context limits:** small local models have small context windows. Truncate files over ~400 lines, or send only
the selected text.

✅ **Done when:** "explain this file" streams an answer word by word, and switching to Gemini also works.
**Commit:** `feat(ai): streaming chat with local/free models`

---

## Step 11: AI agent (the core of Claude Code and Codex)

**Goal:** an agent that reads your project, proposes multi-file edits, asks before running commands, and lets you
accept, reject and undo.
**Concepts:** tool or function calling, agent loops, human-in-the-loop safety, snapshots.

### 11.1 How the loop works
```
messages = [system, user task]
repeat (max 20 times):
    reply = model(messages, tools)
    if reply has no tool calls → show final answer, stop
    for each tool call:
        result = run the tool (safely)
        append result to messages
```
The model never touches your files directly. It only *asks* to call tools, and your code decides what actually happens.

### 11.2 Tools: `server/src/ai/tools.ts`
```ts
const fn = (name: string, description: string, properties: Record<string, any>, required = Object.keys(properties)) =>
  ({ type: "function" as const, function: { name, description, parameters: { type: "object", properties, required } } });

export const TOOLS = [
  fn("list_files",  "List files under a directory (workspace-relative).", { dir: { type: "string" } }),
  fn("read_file",   "Read a text file.", { path: { type: "string" } }),
  fn("search",      "Search all files for text or regex. Returns path:line:text.", { query: { type: "string" } }),
  fn("write_file",  "Create or fully replace a file. The user will review it before it is saved.",
                    { path: { type: "string" }, content: { type: "string" } }),
  fn("run_command", "Run a shell command in the workspace. The user must approve it first.", { command: { type: "string" } }),
];
```

### 11.3 Agent session: `server/src/ai/agent.ts` (core)
```ts
import fs from "node:fs/promises";
import type { WebSocket } from "ws";
import { ai, MODEL } from "./client.js";
import { TOOLS } from "./tools.js";
import { safePath } from "../lib/safePath.js";
import { run } from "../lib/exec.js";

const SYSTEM = `You are a coding agent inside MyIDE. Work only inside the workspace.
Always read a file before changing it. Use write_file with the COMPLETE new file content.
Keep changes minimal. When finished, summarise what you changed.`;

type Pending = { path: string; before: string | null; after: string };

export class AgentSession {
  pending = new Map<string, Pending>();
  private approvals = new Map<string, (ok: boolean) => void>();
  constructor(private ws: WebSocket) {}

  send(m: unknown) { this.ws.send(JSON.stringify(m)); }

  // called when the client answers an approval request
  answer(id: string, ok: boolean) { this.approvals.get(id)?.(ok); this.approvals.delete(id); }

  private ask(command: string) {
    const id = crypto.randomUUID();
    this.send({ type: "approval", id, command });
    return new Promise<boolean>(resolve => this.approvals.set(id, resolve));
  }

  private async readCurrent(path: string) {
    if (this.pending.has(path)) return this.pending.get(path)!.after;         // agent sees its own pending edits
    return fs.readFile(safePath(path), "utf8");
  }

  private async tool(name: string, args: any): Promise<string> {
    switch (name) {
      case "list_files": {
        const { stdout } = await run("rg", ["--files", args.dir || "."]);
        return stdout.split("\n").slice(0, 300).join("\n");
      }
      case "read_file": {
        const text = await this.readCurrent(args.path);
        return text.length > 20_000 ? text.slice(0, 20_000) + "\n…[truncated]" : text;
      }
      case "search": {
        const { stdout } = await run("rg", ["-n", "--max-count", "20", "--", args.query, "."]);
        return stdout.slice(0, 10_000) || "No matches.";
      }
      case "write_file": {
        safePath(args.path);                                                   // validate
        const before = this.pending.get(args.path)?.before
          ?? await fs.readFile(safePath(args.path), "utf8").catch(() => null);
        this.pending.set(args.path, { path: args.path, before, after: args.content });
        this.send({ type: "pending", path: args.path, before, after: args.content });
        return "Staged for user review.";
      }
      case "run_command": {
        if (!(await this.ask(args.command))) return "User rejected this command.";
        const r = await run("bash", ["-lc", args.command], { timeout: 120_000 });
        return `exit ${r.code}\n${(r.stdout + r.stderr).slice(-8_000)}`;
      }
      default: return `Unknown tool ${name}`;
    }
  }

  async runTask(task: string) {
    const messages: any[] = [{ role: "system", content: SYSTEM }, { role: "user", content: task }];
    for (let step = 0; step < 20; step++) {
      const res = await ai.chat.completions.create({ model: MODEL, messages, tools: TOOLS });
      const msg = res.choices[0].message;
      messages.push(msg);
      if (msg.content) this.send({ type: "assistant", text: msg.content });
      if (!msg.tool_calls?.length) break;

      for (const call of msg.tool_calls) {
        let result: string;
        try {
          const args = JSON.parse(call.function.arguments || "{}");
          this.send({ type: "tool", name: call.function.name, args });
          result = await this.tool(call.function.name, args);
        } catch (e: any) {
          result = `Error: ${e.message}`;                       // errors go back to the model, which can retry
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: result });
      }
    }
    this.send({ type: "done" });
  }
}
```

### 11.4 Accept, reject and undo: `server/src/ai/history.ts`
```ts
import fs from "node:fs/promises";
import path from "node:path";
import { ROOT } from "../config.js";
import { safePath } from "../lib/safePath.js";

const HIST = path.join(ROOT, ".myide", "history");

/** Save the current file state, then write the new content. Returns a snapshot id for undo. */
export async function applyChange(rel: string, after: string) {
  const id = `${Date.now()}`;
  const abs = safePath(rel);
  const before = await fs.readFile(abs, "utf8").catch(() => null);
  await fs.mkdir(HIST, { recursive: true });
  await fs.writeFile(path.join(HIST, `${id}.json`), JSON.stringify({ path: rel, before }));
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, after, "utf8");
  return id;
}

export async function undo(id: string) {
  const snap = JSON.parse(await fs.readFile(path.join(HIST, `${id}.json`), "utf8"));
  const abs = safePath(snap.path);
  if (snap.before === null) await fs.rm(abs, { force: true });   // the file was newly created → delete it
  else await fs.writeFile(abs, snap.before, "utf8");
}
```

### 11.5 Wiring `/ws/agent`
```ts
onWs("/ws/agent", ws => {
  const session = new AgentSession(ws);
  ws.on("message", async raw => {
    const m = JSON.parse(raw.toString());
    if (m.type === "task")     session.runTask(m.text).catch(e => session.send({ type: "error", message: e.message }));
    if (m.type === "chat")     streamChat(ws, m.messages);
    if (m.type === "approve")  session.answer(m.id, m.ok);
    if (m.type === "accept") {
      const p = session.pending.get(m.path);
      if (p) { const id = await applyChange(p.path, p.after); session.pending.delete(m.path); session.send({ type: "applied", path: m.path, snapshot: id }); }
    }
    if (m.type === "reject")   { session.pending.delete(m.path); session.send({ type: "rejected", path: m.path }); }
    if (m.type === "undo")     { await undo(m.snapshot); session.send({ type: "undone", snapshot: m.snapshot }); }
  });
});
```

### 11.6 Client
- A mode switch at the top of the AI panel: **Chat | Agent**.
- A timeline of agent events: 💭 assistant text, 🔧 tool calls (`read_file index.html`), and a ⚠️ approval card
  showing the command with **Allow** and **Deny** buttons.
- **Diff cards** for `pending` events. Use `@codemirror/merge` with `before` and `after`, plus Accept, Reject and
  "Accept all" buttons.
- After `applied`, show an **Undo** button that sends `{type:"undo", snapshot}`.

### 11.7 Safety checklist
- [ ] Every path goes through `safePath`
- [ ] Nothing is written to disk without Accept
- [ ] Every shell command needs Allow
- [ ] Loop capped at 20 steps, command timeout of 120 s
- [ ] Tool output is truncated before going back to the model
- [ ] API keys are only in `server/.env`, never sent to the browser

> **Model tip:** if the local 7B model loops, invents tools or writes broken JSON, switch `AI_URL` to Gemini for agent mode
> and keep Ollama for chat.

✅ **Done when:** "Add a footer with © 2026 to index.html and about.html" produces two diff cards. Accepting both
updates the files and the preview, and Undo restores one. A `run_command` request waits for your Allow.
**Commit:** `feat(ai): agent loop with tools, diff review, approvals, undo` → **tag `v0.4`** 🎉

---

## Step 12: Language servers (autocomplete, hover, errors)

**Goal:** VS Code-level autocomplete and red error underlines.
**Concepts:** the Language Server Protocol (LSP), JSON-RPC, stdio message framing.

Install the servers in WSL:
```bash
npm i -g typescript typescript-language-server pyright vscode-langservers-extracted
```

### 12.1 Bridge: `server/src/services/lspBridge.ts`
Language servers talk over stdio with `Content-Length` headers. The browser client sends plain JSON over WebSocket.
The bridge translates between the two:
```ts
import { spawn } from "node:child_process";
import { onWs } from "../lib/wsHub.js";
import { ROOT } from "../config.js";

const SERVERS: Record<string, [string, string[]]> = {
  typescript: ["typescript-language-server", ["--stdio"]],
  python:     ["pyright-langserver", ["--stdio"]],
  css:        ["vscode-css-language-server", ["--stdio"]],
  html:       ["vscode-html-language-server", ["--stdio"]],
  json:       ["vscode-json-language-server", ["--stdio"]],
};

onWs("/ws/lsp", (ws, _req, url) => {
  const lang = url.pathname.split("/").pop()!;
  const def = SERVERS[lang];
  if (!def) return ws.close();
  const proc = spawn(def[0], def[1], { cwd: ROOT });

  // stdout (framed) → websocket (plain JSON)
  let buf = Buffer.alloc(0);
  proc.stdout.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const sep = buf.indexOf("\r\n\r\n");
      if (sep < 0) break;
      const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, sep).toString())?.[1]);
      const start = sep + 4;
      if (buf.length < start + len) break;
      ws.send(buf.subarray(start, start + len).toString("utf8"));
      buf = buf.subarray(start + len);
    }
  });

  // websocket (plain JSON) → stdin (framed)
  ws.on("message", raw => {
    const body = Buffer.from(raw.toString(), "utf8");
    proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    proc.stdin.write(body);
  });
  ws.on("close", () => proc.kill());
});
```

### 12.2 Client
```bash
cd client && npm i codemirror-languageserver
```
```ts
import { languageServer } from "codemirror-languageserver";

const { root } = await api("/api/info");     // absolute workspace path on the server
const ext = languageServer({
  serverUri: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/lsp/typescript`,
  rootUri: `file://${root}`,
  workspaceFolders: [{ name: "workspace", uri: `file://${root}` }],
  documentUri: `file://${root}/${tab.path}`,
  languageId: "typescript",                  // or "javascript", "python", …
});
// add `ext` to the CodeMirror extensions for that tab
```

✅ **Done when:** typing `document.` in a `.js` file suggests `getElementById`, hovering shows types, and a
deliberate typo in a `.ts` file shows a red underline.
**Commit:** `feat: LSP bridge (ts, python, html, css, json)`

---

## Step 13: Debugger (Node.js)

**Goal:** click the gutter to set a breakpoint, press Debug, and the program pauses there. You can see variables and step.
**Concepts:** how debuggers work, the Chrome DevTools Protocol, pause and step semantics.

```bash
cd server && npm i chrome-remote-interface && npm i -D @types/chrome-remote-interface
```

`server/src/services/debugger.ts` (core):
```ts
import { spawn } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import CDP from "chrome-remote-interface";
import { ROOT } from "../config.js";
import { safePath, toRel } from "../lib/safePath.js";
import { onWs } from "../lib/wsHub.js";

onWs("/ws/debug", ws => {
  let client: CDP.Client | null = null;
  let child: ReturnType<typeof spawn> | null = null;
  const send = (m: unknown) => ws.send(JSON.stringify(m));

  ws.on("message", async raw => {
    const m = JSON.parse(raw.toString());

    if (m.type === "start") {                        // { file, breakpoints: [{path, line}] }
      child = spawn("node", ["--inspect-brk=127.0.0.1:9229", safePath(m.file)], { cwd: ROOT });
      child.stdout!.on("data", d => send({ type: "out", d: d.toString() }));
      child.stderr!.on("data", async d => {
        const s = d.toString();
        send({ type: "out", d: s });
        if (s.includes("Debugger listening") && !client) {
          client = await CDP({ host: "127.0.0.1", port: 9229 });
          const { Debugger, Runtime } = client;

          Debugger.paused(async ({ callFrames, reason }) => {
            const top = callFrames[0];
            const scope = top.scopeChain.find(s => s.type === "local") ?? top.scopeChain[0];
            const { result } = await Runtime.getProperties({ objectId: scope.object.objectId!, ownProperties: true });
            send({
              type: "paused", reason,
              path: top.url.startsWith("file:") ? toRel(fileURLToPath(top.url)) : top.url,
              line: top.location.lineNumber + 1,
              vars: result.map(p => ({ name: p.name, value: p.value?.description ?? String(p.value?.value) })),
            });
          });
          Debugger.resumed(() => send({ type: "resumed" }));

          await Runtime.enable();
          await Debugger.enable();
          for (const bp of m.breakpoints)
            await Debugger.setBreakpointByUrl({ url: pathToFileURL(safePath(bp.path)).href, lineNumber: bp.line - 1 });
          await Runtime.runIfWaitingForDebugger();
        }
      });
      child.on("exit", code => { send({ type: "exit", code }); client?.close(); client = null; child = null; });
    }

    if (!client) return;
    if (m.type === "continue") client.Debugger.resume({});
    if (m.type === "stepOver") client.Debugger.stepOver({});
    if (m.type === "stepInto") client.Debugger.stepInto({});
    if (m.type === "stepOut")  client.Debugger.stepOut();
    if (m.type === "stop")     child?.kill();
  });
});
```

Client:
- **Breakpoint gutter:** a CodeMirror `gutter` extension with a `StateField` of line numbers. Tapping toggles a red dot.
  (CodeMirror's docs include a "breakpoint gutter" example you can copy.)
- **Debug panel:** Start, Continue, Step over, Step into, Step out and Stop buttons, a variables list and output.
- **On `paused`:** open the file and highlight the line with a line decoration.
- The first pause has `reason: "Break on start"`. Auto-continue it if you want to stop only at your breakpoints.

> **Later:** to support Python and other languages, switch to the **Debug Adapter Protocol** (DAP), using `debugpy` for Python.
> DAP is the protocol VS Code uses for every debugger.

✅ **Done when:** a script with a loop pauses at a breakpoint, the variables update as you step, and Continue runs to the end.
**Commit:** `feat: node debugger via CDP` → **tag `v0.5`** 🎉

---

## Step 14: Mobile UI, phone access and security

**Goal:** comfortable to use on the phone, reachable from anywhere, and protected by a token.

### 14.1 Responsive layout
```css
/* desktop: side-by-side panels */
.app { display: grid; grid-template-columns: 260px 1fr; height: 100dvh; }

/* phone: one panel at a time + bottom nav */
@media (max-width: 768px) {
  .app { grid-template-columns: 1fr; grid-template-rows: 1fr auto; }
  .panel { display: none; }
  .panel.active { display: block; }
  .bottom-nav { display: flex; justify-content: space-around; height: 56px; }
}
```
- **Bottom nav:** 📁 Files · 📝 Editor · ⌨️ Terminal · 👁 Preview · 🌿 Git · 🤖 AI · ⋯ More (Search, Debug, Settings).
- Opening a file switches automatically to the Editor tab.
- Touch targets should be at least 44×44 px, and the font at least 14 px.
- Use long-press (a `pointerdown` timer of 500 ms) as right-click in the explorer.
- Use `100dvh` (not `100vh`) so the layout survives the browser address bar showing and hiding.

### 14.2 Extra key row
A bar of buttons that sits right above the on-screen keyboard:

`Tab` `Esc` `Ctrl` `{` `}` `(` `)` `[` `]` `;` `"` `'` `<` `>` `/` `=` `←` `↑` `↓` `→`

- **In the editor:** `view.dispatch(view.state.replaceSelection("{"))`. For arrows, use `cursorCharLeft(view)` and similar from `@codemirror/commands`.
- **In the terminal:** send the escape codes over the WebSocket: Tab=`\t`, Esc=`\x1b`, ↑=`\x1b[A`, ↓=`\x1b[B`, →=`\x1b[C`, ←=`\x1b[D`, Ctrl+C=`\x03`.
- **Ctrl** is a sticky toggle. The next letter is sent as Ctrl+letter (in the terminal: `String.fromCharCode(letter.charCodeAt(0) - 96)`).
- **Positioning above the keyboard:**
  ```ts
  visualViewport!.addEventListener("resize", () => {
    const offset = window.innerHeight - visualViewport!.height - visualViewport!.offsetTop;
    keyRow.style.bottom = `${Math.max(0, offset)}px`;
  });
  ```
- Prevent buttons from stealing focus with `onPointerDown={e => e.preventDefault()}`.

### 14.3 Authentication (required before leaving localhost)
`server/src/middleware/auth.ts`:
```ts
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import type { IncomingMessage } from "node:http";
import { TOKEN } from "../config.js";

const same = (a: string, b: string) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function tokenFrom(req: IncomingMessage) {
  const cookie = /(?:^|;\s*)myide_token=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
  return decodeURIComponent(cookie);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (req.path === "/api/login") return next();
  if (TOKEN && same(tokenFrom(req), TOKEN)) return next();
  res.status(401).json({ error: "Not logged in" });
}

export function login(req: Request, res: Response) {
  if (!TOKEN || !same(String(req.body.token ?? ""), TOKEN)) return res.status(401).json({ error: "Wrong token" });
  res.cookie("myide_token", TOKEN, { httpOnly: true, sameSite: "strict", maxAge: 30 * 86400_000 });
  res.json({ ok: true });
}
```
- Generate a token with `openssl rand -hex 32` and put it in `server/.env` as `MYIDE_TOKEN=...`.
- Register `app.post("/api/login", express.json(), login)` first, then `app.use(requireAuth)` before all other routes
  (including the preview proxy).
- In `wsHub.ts`, check `tokenFrom(req)` in the `upgrade` handler and destroy the socket if it's wrong.
  Cookies are sent with WebSocket upgrades from the same origin.
- Client: show a login screen when any request returns 401.
- **If `MYIDE_TOKEN` is empty, refuse to start when `HOST` isn't `127.0.0.1`.**

### 14.4 Single-port production mode
So the phone needs only one URL:
```bash
cd client && npm run build                 # creates client/dist
```
Then in `index.ts`, after the API routes:
```ts
app.use(express.static(path.resolve("../client/dist")));
app.get("/{*splat}", (_req, res) => res.sendFile(path.resolve("../client/dist/index.html")));  // SPA fallback (Express 5 syntax)
```
Run the server with `HOST=0.0.0.0` (with the token set) and open `http://<laptop-ip-or-tailscale-name>:4000`.

### 14.5 PWA (install to home screen)
`client/public/manifest.webmanifest`:
```json
{
  "name": "MyIDE", "short_name": "MyIDE", "start_url": "/", "display": "standalone",
  "background_color": "#1e1e1e", "theme_color": "#1e1e1e",
  "icons": [{ "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
            { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }]
}
```
Add `<link rel="manifest" href="/manifest.webmanifest">` to `index.html`. For full installability and an offline shell,
add `vite-plugin-pwa`. Note that Chrome's install prompt needs HTTPS, except on `localhost`. Tailscale can provide HTTPS
certificates with `tailscale serve`, or you can use "Add to Home screen" as a shortcut.

### 14.6 Phone access
See [04-environment-setup.md §4.7](04-environment-setup.md).

✅ **Done when:** on the phone, the login screen appears, the token works, and the bottom nav switches panels. You can type code with
the key row, run `ls` with Tab completion in the terminal, and it all works over Tailscale on mobile data.
**Commit:** `feat: mobile layout, key row, auth, production mode, PWA`

---

## Step 15: Command palette and plugin system

**Goal:** an extension system, a simplified version of how VS Code extensions work.
**Concepts:** plugin APIs, registries, dynamic `import()`, lifecycle hooks.

### 15.1 Command registry: `client/src/plugins/commands.ts`
```ts
type Command = { id: string; title: string; run: () => void | Promise<void> };
const commands = new Map<string, Command>();
export const registerCommand = (c: Command) => { commands.set(c.id, c); return () => commands.delete(c.id); };
export const allCommands = () => [...commands.values()];
export const runCommand = (id: string) => commands.get(id)?.run();
```
Register the built-in actions as commands too: Save, New file, Toggle terminal, Run, Git commit and so on.

### 15.2 Command palette
Open it with Ctrl+Shift+P, or a ⌘ button on mobile. It's an input with a fuzzy-filtered list of `allCommands()`. Enter runs the selected command.
Add quick open (Ctrl+P), which lists files from the tree.

### 15.3 Plugin format
```
plugins/word-count/
├── plugin.json     { "id": "word-count", "name": "Word Count", "version": "1.0.0", "main": "index.js" }
└── index.js
```
```js
// plugins/word-count/index.js
export function activate(api) {
  api.commands.register({
    id: "wordCount.show",
    title: "Word Count: current file",
    run: () => {
      const text = api.editor.getActiveText() ?? "";
      api.ui.notify(`${text.split(/\s+/).filter(Boolean).length} words`);
    },
  });
  api.events.on("save", file => console.log("saved", file.path));
}
export function deactivate() {}
```

### 15.4 Plugin API you provide (version 1)
```ts
interface PluginAPI {
  commands: { register(c: Command): () => void; run(id: string): void };
  editor:   { getActiveText(): string | null; getActivePath(): string | null; insert(text: string): void };
  fs:       { read(path: string): Promise<string>; write(path: string, content: string): Promise<void> };
  ui:       { notify(msg: string): void; addPanel(id: string, title: string, render: (el: HTMLElement) => void): void };
  events:   { on(event: "save" | "open" | "change", cb: (data: any) => void): () => void };
}
```

### 15.5 Loading plugins
- Server: `GET /api/plugins` reads each `plugins/*/plugin.json`. Serve the folder statically with
  `app.use("/plugins", requireAuth, express.static(PLUGINS_DIR))`.
- Client: when the app starts:
  ```ts
  for (const p of await api("/api/plugins")) {
    const mod = await import(/* @vite-ignore */ `/plugins/${p.id}/${p.main}`);
    mod.activate(createPluginAPI(p.id));
  }
  ```
- **Extensions view:** list plugins with enable and disable toggles (saved in `.myide/settings.json`).

> ⚠️ Plugins run with full access to your IDE, just like VS Code extensions. Only install plugins you wrote or have read.

**Ideas for first plugins:** Prettier formatter, a TODO finder panel, a colour picker for CSS, a snippet inserter, a theme switcher.

✅ **Done when:** the word-count plugin's command appears in the palette and works, and disabling the plugin removes it.
**Commit:** `feat: command palette and plugin system` → **tag `v1.0`** 🎉🎉

---

## After v1.0: ideas

| Idea | What you'd learn |
|---|---|
| Python debugging through DAP + `debugpy` | The protocol behind all VS Code debuggers |
| Multiple workspaces (open any folder) | Configurable ROOT, recent projects list |
| Settings UI (theme, font size, tab size) | Settings persistence |
| Split editor | Layout engines |
| Prettier and ESLint on save | Running tools on events |
| Git push and pull with a stored token | Credential handling |
| AI inline completions (ghost text) | CodeMirror inline suggestions + a fast small model |
| AI "edit selection" (select code → instruction → diff) | Targeted prompting |
| Context indexing (embeddings) for large projects | Retrieval-augmented generation |
| Collaborative editing | CRDTs (`yjs`) |
| Docker sandbox for the run manager | Isolation and security |
