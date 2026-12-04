// Coding agents, like the VS Code extensions: the official, unmodified Claude Code and Codex programs, run in the
// workspace with the user's own subscription login (`claude auth login` / VS Code's sign-in, `codex login`).
// Rift never reads or stores those logins; it starts the programs and shows what they do.
//
// Claude Code asks before every edit and command through its permission hook (--permission-prompt-tool), which
// points at permission-mcp.js; that calls POST /api/agent/permission here, and the Agent panel shows Allow / Deny.
import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, PORT } from "./config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const win = process.platform === "win32";
const SAFE = /^[\w.:=-]+$/; // what may be joined into a shell command line (session ids, flags)

/** Claude Code: CLAUDE_CODE_BIN, the native install, or the copy bundled with the VS Code extension. */
function findClaude() {
  if (process.env.CLAUDE_CODE_BIN) return process.env.CLAUDE_CODE_BIN;
  const exe = win ? "claude.exe" : "claude";
  const native = path.join(os.homedir(), ".local", "bin", exe);
  if (fs.existsSync(native)) return native;
  const extDir = path.join(os.homedir(), ".vscode", "extensions");
  const bundled = (fs.existsSync(extDir) ? fs.readdirSync(extDir) : [])
    .filter((d) => d.startsWith("anthropic.claude-code-"))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) // newest version first
    .map((d) => path.join(extDir, d, "resources", "native-binary", exe))
    .find((p) => fs.existsSync(p));
  return bundled ?? "claude"; // last resort: whatever is on PATH
}
const CODEX = process.env.CODEX_BIN ?? "codex";

/** Start a program. An .exe runs directly; npm's .cmd shims need a shell, so only checked arguments go there. */
function start(bin, args, opts) {
  if (!win || /\.exe$/i.test(bin)) return spawn(bin, args, { ...opts, windowsHide: true });
  if (args.some((a) => !SAFE.test(a))) throw new Error("Unexpected argument");
  return spawn(`"${bin}" ${args.join(" ")}`, { ...opts, shell: true, windowsHide: true });
}

const version = (bin) => new Promise((resolve) => {
  try {
    const child = start(bin, ["--version"], {});
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code === 0 ? out.trim() : null));
    setTimeout(() => { child.kill(); resolve(null); }, 8000);
  } catch { resolve(null); }
});

/** The agents that are available → model-picker entries. */
export async function listAgents() {
  const [claude, codex] = await Promise.all([version(findClaude()), version(CODEX)]);
  return [
    ...(claude ? [{ id: "claude-code:default", label: "Claude Code", note: "your Claude subscription" }] : []),
    ...(codex ? [{ id: "codex:default", label: "Codex", note: "your ChatGPT login" }] : []),
  ];
}

export const isAgent = (model) => /^(claude-code|codex|antigravity):/.test(String(model));

// ───────── permission requests: Claude Code → permission-mcp.js → here → Agent panel → back ─────────
const runs = new Map(); // run token → { out, pending: Map<approval id, resolve> }

/** POST /api/agent/permission, called by permission-mcp.js on this computer. Waits for the user's answer. */
export async function permissionRoute(req, res) {
  const run = runs.get(req.get("x-rift-run"));
  const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) && !req.get("x-forwarded-for");
  if (!run || !loopback) return res.status(403).json({ allow: false, message: "Unknown run" });
  const id = randomUUID();
  const tool = String(req.body?.tool_name ?? "tool");
  // Auto mode, or "Always allow" for this tool in this chat: approve straight away (the turn is checkpointed, so Undo works)
  if (run.auto || run.allow.has(tool)) return res.json({ allow: true });
  const answer = new Promise((resolve) => run.pending.set(id, resolve));
  run.out({ type: "approval", id, tool, input: req.body?.input ?? {} });
  res.json(await answer);
}

/**
 * Approvals for Rift's own tool loop (toolAgent.js, the API models): same cards, same Auto mode and "Always allow".
 * → { ask(tool, input) → Promise<{ allow, message }>, close() }
 */
export function approvals(out, { auto = false, allowTools = [] } = {}) {
  const token = randomUUID();
  const run = { out, pending: new Map(), auto, allow: new Set(allowTools.map(String)) };
  runs.set(token, run);
  return {
    ask(tool, input) {
      if (run.auto || run.allow.has(tool)) return Promise.resolve({ allow: true });
      const id = randomUUID();
      const answer = new Promise((resolve) => run.pending.set(id, resolve));
      out({ type: "approval", id, tool, input });
      return answer;
    },
    close() {
      for (const resolve of run.pending.values()) resolve({ allow: false, message: "The run was stopped." });
      runs.delete(token);
    },
  };
}

/** "Always allow" clicked during a turn: the running turns stop asking about this tool too. */
export function allowAlways(tool) {
  for (const run of runs.values()) run.allow.add(String(tool));
}

/** The Agent panel answered an approval card. */
export function answerApproval(id, allow, message) {
  for (const run of runs.values()) {
    const resolve = run.pending.get(id);
    if (resolve) {
      run.pending.delete(id);
      return resolve({ allow: !!allow, message: allow ? undefined : message || "The user denied this in Rift." });
    }
  }
}

/**
 * Run one turn. `session` continues an earlier chat. out({type:"token"|"session"|"approval", ...}).
 * Resolves when the program exits; rejects with a readable Error.
 */
export function runAgent({ model, mode, prompt, session, allowTools = [] }, out, signal) {
  const [kind] = String(model).split(":");
  if (session && !SAFE.test(session)) return Promise.reject(new Error("Bad session id"));
  const readOnly = mode !== "agent" && mode !== "auto"; // auto: like agent, without asking

  // A key in the environment would bill the API instead of the subscription, so the programs don't see it
  const env = { ...process.env };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY"]) delete env[k];
  env.GIT_CEILING_DIRECTORIES = path.dirname(ROOT); // git stops at the workspace, like the Git panel (not a repo around it)

  let bin, args, onLine, cleanup = () => {};
  if (kind === "claude-code") {
    const token = randomUUID();
    const pending = new Map();
    runs.set(token, { out, pending, auto: mode === "auto", allow: new Set(allowTools.map(String)) });
    const config = path.join(os.tmpdir(), `rift-mcp-${token}.json`);
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { rift: {
      type: "stdio", command: process.execPath, args: [path.join(here, "permission-mcp.js")],
      env: { RIFT_URL: `http://127.0.0.1:${PORT}`, RIFT_RUN_TOKEN: token },
    } } }));
    cleanup = () => {
      for (const resolve of pending.values()) resolve({ allow: false, message: "The run was stopped." });
      runs.delete(token);
      fs.rm(config, { force: true }, () => {});
    };
    bin = findClaude();
    args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      // plan: read-only until you approve the plan; default ("Manual"): every edit and command asks you first
      "--permission-mode", readOnly ? "plan" : "default",
      // only Rift's permission server: a workspace .mcp.json can't add servers to these runs
      "--strict-mcp-config", "--mcp-config", config, "--permission-prompt-tool", "mcp__rift__approve",
      ...(session ? ["--resume", session] : [])];
    onLine = claudeLine(out);
  } else {
    // shortcut: Codex runs on its own sandbox settings (no per-command approvals in exec mode)
    bin = CODEX;
    args = ["exec", "--json", "--skip-git-repo-check", "--sandbox", readOnly ? "read-only" : "workspace-write",
      ...(session ? ["resume", session] : []), "-"];
    onLine = codexLine(out);
  }

  return new Promise((resolve, reject) => {
    let child;
    try { child = start(bin, args, { cwd: ROOT, env }); } catch (e) { cleanup(); return reject(e); }
    const kill = () => (win ? execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {}) : child.kill("SIGTERM"));
    signal.addEventListener("abort", () => { cleanup(); kill(); }, { once: true });

    let buf = "", errText = "", failure = null;
    child.stdout.on("data", (d) => {
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try { failure = onLine(JSON.parse(line)) ?? failure; } catch { /* not JSON: ignore */ }
      }
    });
    child.stderr.on("data", (d) => (errText = (errText + d).slice(-2000)));
    child.on("error", (e) => { cleanup(); reject(new Error(e.code === "ENOENT" ? `${kind === "codex" ? "Codex" : "Claude Code"} isn't installed.` : e.message)); });
    child.on("close", (code) => {
      cleanup();
      if (signal.aborted) return reject(new Error("stopped"));
      if (failure) return reject(new Error(failure));
      if (code !== 0) return reject(new Error(hint(kind, errText) || `${kind} exited with code ${code}`));
      resolve();
    });
    child.stdin.end(prompt);
  });
}

function hint(kind, err) {
  const text = err.trim().split("\n").slice(-4).join("\n");
  if (/log ?in|auth|credential|unauthori[sz]ed|401/i.test(text))
    return `${text}\n\nSign in first: run \`${kind === "codex" ? "codex login" : "claude auth login"}\` in the terminal, or sign in to Claude Code in VS Code.`;
  return text;
}


/** Claude Code stream-json: partial text deltas, tool calls from assistant messages, the result at the end. */
function claudeLine(out) {
  return (ev) => {
    if (ev.type === "system" && ev.subtype === "init" && ev.session_id) out({ type: "session", id: ev.session_id });
    if (ev.type === "stream_event" && !ev.parent_tool_use_id && ev.event?.delta?.type === "text_delta") out({ type: "token", d: ev.event.delta.text });
    if (ev.type === "assistant" && !ev.parent_tool_use_id) {
      for (const b of ev.message?.content ?? []) {
        if (b.type !== "tool_use") continue;
        const i = b.input ?? {};
        const file = i.file_path ?? i.notebook_path ?? i.path;
        const rel = file && path.isAbsolute(file) && !path.relative(ROOT, file).startsWith("..") ? path.relative(ROOT, file).replaceAll("\\", "/") || "." : file;
        out({ type: "tool", name: b.name, detail: String(rel ?? i.command ?? i.pattern ?? i.url ?? i.description ?? "").slice(0, 160) });
      }
    }
    if (ev.type === "result") {
      if (ev.session_id) out({ type: "session", id: ev.session_id });
      if (ev.is_error) return (ev.errors?.join("\n") || ev.result || ev.subtype || "Claude Code failed");
    }
  };
}

/** Codex --json: whole items (no word-by-word text), commands and file changes, errors. */
function codexLine(out) {
  return (ev) => {
    if (ev.type === "thread.started" && ev.thread_id) out({ type: "session", id: ev.thread_id });
    const item = ev.item ?? {};
    if (ev.type === "item.started" && item.type === "command_execution") out({ type: "tool", name: "Bash", detail: String(item.command ?? "").slice(0, 160) });
    if (ev.type === "item.completed" && item.type === "agent_message" && item.text) out({ type: "token", d: `${item.text}\n\n` });
    if (ev.type === "item.completed" && item.type === "file_change") {
      const files = (item.changes ?? []).map((c) => c.path).filter(Boolean).join(", ");
      out({ type: "tool", name: "Edit", detail: files });
    }
    if (ev.type === "turn.failed" || ev.type === "error") return ev.error?.message ?? ev.message ?? "Codex failed";
  };
}

// ───────── Claude Code sign-in, like the VS Code extension: status, browser login, sign out ─────────
// Rift only runs the official `claude auth …` commands; the login itself stays in Claude Code's own config.
let login = null; // { child, url, output, error } while `claude auth login` is waiting for the browser

const runJson = (args) => new Promise((resolve) => {
  try {
    const child = start(findClaude(), args, {});
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", () => resolve(null));
    child.on("close", () => { try { resolve(JSON.parse(out)); } catch { resolve(null); } });
    setTimeout(() => { child.kill(); resolve(null); }, 15000);
  } catch { resolve(null); }
});

/** GET /api/agent/claude: installed? signed in? which plan? Plus the state of a login in progress. */
export async function claudeStatus() {
  const s = await runJson(["auth", "status", "--json"]);
  const pending = login && { url: login.url ?? null, error: login.error ?? null };
  if (!s) return { installed: !!(await version(findClaude())), loggedIn: false, login: pending };
  return {
    installed: true,
    loggedIn: !!s.loggedIn,
    method: s.authMethod ?? null, // "claude.ai" | "console" | …
    plan: s.subscriptionType ?? null, // "pro" | "max" | …
    email: s.email ?? null,
    login: s.loggedIn ? null : pending,
  };
}

/** POST /api/agent/claude/login { method: "claudeai" | "console" }: starts the browser sign-in. */
export function claudeLogin(method) {
  if (login?.child && login.child.exitCode === null) return { started: true };
  const flag = method === "console" ? "--console" : "--claudeai";
  const child = start(findClaude(), ["auth", "login", flag], {});
  login = { child, url: null, output: "", error: null };
  const read = (d) => {
    login.output = (login.output + d).slice(-4000);
    login.url ??= login.output.match(/https:\/\/\S+/)?.[0] ?? null; // shown in the panel in case no browser opens
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  child.on("error", (e) => (login.error = e.message));
  child.on("close", (code) => {
    if (code === 0) login = null;
    else if (login) { login.error ??= login.output.trim().split("\n").pop() || "Sign-in didn't finish."; login.child = null; }
  });
  setTimeout(() => child.exitCode === null && child.kill(), 10 * 60 * 1000); // give up after 10 minutes
  return { started: true };
}

/** POST /api/agent/claude/code { code }: for the sign-in page that shows a code to paste back. */
export function claudeLoginCode(code) {
  if (!login?.child || login.child.exitCode !== null) throw Object.assign(new Error("No sign-in is waiting"), { status: 409 });
  login.child.stdin.write(`${String(code).trim()}\n`);
  return { ok: true };
}

export function claudeLoginCancel() {
  login?.child?.kill();
  login = null;
  return { ok: true };
}

/** POST /api/agent/claude/logout */
export const claudeLogout = () => new Promise((resolve) => {
  const child = start(findClaude(), ["auth", "logout"], {});
  child.on("close", () => resolve({ ok: true }));
  child.on("error", () => resolve({ ok: false }));
});
