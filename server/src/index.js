// Rift backend: real files, terminal and Run for the Rift web app (build guide steps 1–10).
import express from "express";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PORT, HOST, ROOT } from "./config.js";
import { safePath, toRel } from "./safePath.js";
import { terminalWss } from "./terminal.js";
import { requireAuth, trustedOnly, mayUpgrade, login, logout, session, access } from "./auth.js";
import * as run from "./run.js";
import { eventsWss, watchWorkspace } from "./watcher.js";
import { gitRouter } from "./git.js";
import { agentWss, listModels } from "./ai.js";
import { permissionRoute, claudeStatus, claudeLogin, claudeLoginCode, claudeLoginCancel, claudeLogout } from "./agents.js";
import { agyStatus, agyLogin, agyLoginCancel } from "./antigravity.js";
import { chatsRouter } from "./chats.js";
import { lspWss } from "./lsp.js";
import { checkpointsRouter } from "./checkpoints.js";

const IGNORED = new Set(["node_modules", ".git", "dist"]);
const TEXT = /\.(html?|css|m?js|cjs|jsx|tsx?|json|md|txt|py|svg|xml|ya?ml|toml|env|sh|sql|java|c|cpp|h|cs|go|rs|rb|php|vue|svelte)$/i;

async function tree(dir) {
  const nodes = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (IGNORED.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    nodes.push(e.isDirectory()
      ? { name: e.name, path: toRel(abs), type: "dir", children: await tree(abs) }
      : { name: e.name, path: toRel(abs), type: "file" });
  }
  return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
}

const files = (nodes) => nodes.flatMap((n) => (n.type === "dir" ? files(n.children) : [n.path]));
const exists = (p) => fs.access(p).then(() => true, () => false);
const conflict = (p) => Object.assign(new Error(`${p} already exists`), { status: 409 });

const app = express();
app.set("trust proxy", "loopback"); // req.secure from a local HTTPS proxy (tailscale serve)

// Login (step 14): this computer is always in; other devices need the access token (auth.js). First, before anything.
app.use(requireAuth);

// Preview proxy: /preview/<port>/… → the app started with Run. Mounted before express.json so POST bodies pass through.
// Only the port the running app announced, so this can't reach other services on this computer.
app.use("/preview/:port", (req, res) => {
  const port = Number(req.params.port);
  if (port !== run.runPort()) return res.status(502).send(`Nothing started with Run is on port ${port}. Press Run first.`);
  const upstream = http.request(
    { host: "localhost", port, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${port}` } },
    (up) => { res.writeHead(up.statusCode ?? 502, up.headers); up.pipe(res); });
  upstream.on("error", () => !res.headersSent && res.status(502).send(`Port ${port} isn't answering yet. Reload in a moment.`));
  req.pipe(upstream);
});

app.use(express.json({ limit: "10mb" }));

app.post("/api/login", login);
app.post("/api/logout", logout);
app.get("/api/session", session);
app.get("/api/access", access); // the token and addresses for "Connect your phone" (this computer only)

// ephemeral: the host wipes the disk on restart (Render's free plan); the app warns to push changes to GitHub
app.get("/api/info", (_req, res) => res.json({ name: "rift-server", version: "0.1.0", root: ROOT, ephemeral: process.env.RIFT_EPHEMERAL === "1" }));

app.get("/api/fs/tree", async (_req, res) => res.json(await tree(ROOT)));

app.get("/api/fs/file", async (req, res) =>
  res.json({ path: req.query.path, content: await fs.readFile(safePath(req.query.path), "utf8") }));

app.get("/api/fs/raw", (req, res, next) => res.sendFile(safePath(req.query.path), { dotfiles: "allow" }, (e) => e && next(e)));

app.put("/api/fs/file", async (req, res) => {
  const p = safePath(req.body?.path);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, String(req.body.content ?? ""), "utf8");
  res.json({ ok: true });
});

app.post("/api/fs/create", async (req, res) => {
  const p = safePath(req.body?.path);
  if (await exists(p)) throw conflict(req.body.path);
  await fs.mkdir(req.body.type === "dir" ? p : path.dirname(p), { recursive: true });
  if (req.body.type !== "dir") await fs.writeFile(p, "", { flag: "wx" });
  res.json({ ok: true });
});

app.post("/api/fs/rename", async (req, res) => {
  const from = safePath(req.body?.from);
  const to = safePath(req.body?.to);
  if (await exists(to)) throw conflict(req.body.to);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(from, to);
  res.json({ ok: true });
});

app.delete("/api/fs/file", async (req, res) => {
  await fs.rm(safePath(req.query.path), { recursive: true });
  res.json({ ok: true });
});

app.get("/api/search", async (req, res) => {
  const q = String(req.query.q ?? "").toLowerCase();
  const results = [];
  // shortcut: plain Node search reads every text file; switch to ripgrep (build guide step 8) for big projects
  for (const rel of q ? files(await tree(ROOT)) : []) {
    if (!TEXT.test(rel)) continue;
    const lines = (await fs.readFile(path.join(ROOT, rel), "utf8").catch(() => "")).split("\n");
    lines.forEach((text, i) => results.length < 300 && text.toLowerCase().includes(q) && results.push({ path: rel, line: i + 1, text }));
  }
  res.json(results);
});

app.use("/api/git", gitRouter);
app.get("/api/ai/models", async (_req, res) => res.json(await listModels()));
app.post("/api/agent/permission", permissionRoute); // Claude Code's permission hook (this computer, per-run token)
// Claude Code sign-in from the Agent panel (this computer only: it shows the account and runs `claude auth`)
app.get("/api/agent/claude", trustedOnly, async (_req, res) => res.json(await claudeStatus()));
app.post("/api/agent/claude/login", trustedOnly, (req, res) => res.json(claudeLogin(req.body?.method)));
app.post("/api/agent/claude/code", trustedOnly, (req, res) => res.json(claudeLoginCode(req.body?.code ?? "")));
app.post("/api/agent/claude/cancel", trustedOnly, (_req, res) => res.json(claudeLoginCancel()));
app.post("/api/agent/claude/logout", trustedOnly, async (_req, res) => res.json(await claudeLogout()));
// Antigravity sign-in: signed in? verified by Google? and "Continue with Google"
app.get("/api/agent/antigravity", trustedOnly, async (_req, res) => res.json(await agyStatus()));
app.post("/api/agent/antigravity/login", trustedOnly, (_req, res) => res.json(agyLogin()));
app.post("/api/agent/antigravity/cancel", trustedOnly, (_req, res) => res.json(agyLoginCancel()));
app.use("/api/chats", chatsRouter);
app.use("/api/checkpoints", checkpointsRouter);

app.get("/api/run/status", async (_req, res) => res.json(await run.status()));
app.post("/api/run/start", trustedOnly, async (req, res) => res.json(await run.start(req.body?.command)));
app.post("/api/run/stop", trustedOnly, (_req, res) => (run.stop(), res.json({ ok: true })));

// Single-port mode (step 14): with client/dist built (npm run build in client/), this server also serves the app,
// so a phone needs one address. The app's own files are public; everything it loads from /api needs a login.
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (existsSync(path.join(DIST, "index.html"))) {
  app.use(express.static(DIST, { index: false }));
  app.get(/^(?!\/(api|ws|preview)\/).*/, (_req, res) => res.sendFile(path.join(DIST, "index.html")));
}

// errors → { error } with a sensible status; never leak stack traces
app.use((err, _req, res, _next) => {
  const status = err.status ?? { ENOENT: 404, EEXIST: 409, ENOTEMPTY: 409, EISDIR: 400, ENOTDIR: 400, EPERM: 403, EACCES: 403, EBUSY: 409 }[err.code] ?? 500;
  const message = err.status ? err.message : { 404: "Not found", 409: "Already exists or in use", 403: "Permission denied" }[status] ?? (status === 400 ? "Bad request" : "Server error");
  if (status === 500) console.error(err);
  res.status(status).json({ error: message });
});

await fs.mkdir(ROOT, { recursive: true });
const server = http.createServer(app);
watchWorkspace();
const sockets = { "/ws/terminal": terminalWss, "/ws/run": run.runWss, "/ws/events": eventsWss, "/ws/agent": agentWss };
server.on("upgrade", (req, socket, head) => {
  const pathname = new URL(req.url, "http://x").pathname;
  const wss = pathname.startsWith("/ws/lsp/") ? lspWss : sockets[pathname]; // /ws/lsp/<language>
  if (!wss) return socket.destroy();
  if (!mayUpgrade(req)) { socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n"); return; } // log in first
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});
server.listen(PORT, HOST, () => {
  console.log(`Rift server on http://${HOST}:${PORT}\nWorkspace: ${ROOT}`);
  if (HOST !== "127.0.0.1" && HOST !== "localhost") console.log("Other devices: log in with the access token (Rift menu: Connect Your Phone, or server/.data/access-token)");
});
