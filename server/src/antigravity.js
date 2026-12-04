// Antigravity (Google's coding agent, Gemini models) as a Rift agent, like Claude Code and Codex: the official `agy`
// program, run in the workspace with the user's own Google login. Rift talks to it over the Agent Client Protocol
// (`agy acp`: JSON-RPC, one message per line on stdin/stdout). Its permission requests become the Agent panel's
// approval cards (with diffs), and ai.js checkpoints each turn so the changes list and Undo work the same way.
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./config.js";
import { approvals } from "./agents.js";

const win = process.platform === "win32";

/** AGY_BIN, the install in ~/.gemini/bin (Antigravity IDE / CLI installer), or `agy` on PATH. */
export function findAgy() {
  if (process.env.AGY_BIN) return process.env.AGY_BIN;
  const own = path.join(os.homedir(), ".gemini", "bin", win ? "agy.exe" : "agy");
  return fs.existsSync(own) ? own : null;
}

/** Model-picker entry when Antigravity is installed. */
export function listAntigravity() {
  return findAgy() ? [{ id: "antigravity:default", label: "Antigravity", note: "your Google account" }] : [];
}

const rel = (p) => {
  if (!p) return "";
  const r = path.isAbsolute(p) ? path.relative(ROOT, p) : p;
  return r.startsWith("..") ? p : r.split(path.sep).join("/");
};
// ACP tool kinds → the names the panel shows (● Read index.html)
const KIND = { read: "Read", edit: "Edit", delete: "Delete", move: "Move", search: "Search", execute: "Bash", think: "Think", fetch: "Fetch" };
// Rift's modes → Antigravity's: Ask and Plan never change files (any request to is refused below)
const MODE = { ask: "plan", plan: "plan", agent: "default", auto: "auto" };

/** One message from the user → Antigravity's answer, streamed through out(). Like runAgent in agents.js. */
export function runAntigravity({ mode, prompt, session, allowTools = [] }, out, signal) {
  const bin = findAgy();
  if (!bin) return Promise.reject(new Error("Antigravity isn't installed. Install the Antigravity IDE (or its CLI) and sign in with Google."));
  const readOnly = mode !== "agent" && mode !== "auto";
  const gate = approvals(out, { auto: mode === "auto", allowTools });
  // a key in the environment would bill the API instead of your Google account
  const env = { ...process.env };
  for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY"]) delete env[k];

  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["acp"], { cwd: ROOT, env, windowsHide: true });
    let id = 0, buf = "", errText = "", sessionId = null, done = false, loading = false, said = "";
    const waiting = new Map(); // request id → { resolve, reject }
    const write = (m) => child.stdin.writable && child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
    const call = (method, params) => new Promise((ok, fail) => { const n = ++id; waiting.set(n, { ok, fail }); write({ id: n, method, params }); });
    const finish = (err) => {
      if (done) return;
      done = true;
      gate.close();
      for (const w of waiting.values()) w.fail(err ?? new Error("stopped"));
      setTimeout(() => (win ? execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {}) : child.kill()), 1500);
      err ? reject(err) : resolve();
    };

    signal.addEventListener("abort", () => {
      if (sessionId) write({ method: "session/cancel", params: { sessionId } });
      finish(new Error("stopped"));
    }, { once: true });

    // the agent asks to edit / delete / run something → an approval card; its answer goes back as an option id
    async function onPermission(p) {
      const tc = p.toolCall ?? {};
      const diff = (tc.content ?? []).find((c) => c.type === "diff");
      const kind = tc.kind ?? (diff ? "edit" : "other");
      const raw = tc.rawInput ?? {};
      const pick = (kinds) => (p.options ?? []).find((o) => kinds.includes(o.kind))?.optionId;
      const reject = { outcome: { outcome: "selected", optionId: pick(["reject_once", "reject_always"]) } };
      if (readOnly && kind !== "read" && kind !== "search" && kind !== "fetch" && kind !== "think") return reject;
      let tool, input;
      if (diff) {
        const file = rel(diff.path);
        [tool, input] = diff.oldText == null || diff.oldText === ""
          ? ["Write", { file_path: file, content: diff.newText ?? "" }]
          : ["Edit", { file_path: file, old_string: diff.oldText, new_string: diff.newText ?? "" }];
      } else if (kind === "execute") {
        [tool, input] = ["Bash", { command: raw.command ?? raw.CommandLine ?? tc.title ?? "", description: tc.title }];
      } else if (kind === "delete") {
        [tool, input] = ["Delete", { file_path: rel(tc.locations?.[0]?.path ?? raw.path ?? tc.title) }];
      } else {
        [tool, input] = [KIND[kind] ?? (tc.title || "Tool"), { ...raw, ...(tc.title && { title: tc.title }) }];
      }
      const answer = await gate.ask(tool, input);
      return answer.allow ? { outcome: { outcome: "selected", optionId: pick(["allow_once", "allow_always"]) } } : reject;
    }

    function onUpdate(u) {
      if (loading || !u) return; // session/load replays old messages: they're already in the panel
      if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") { said += u.content.text; out({ type: "token", d: u.content.text }); }
      if (u.sessionUpdate === "tool_call") {
        const where = rel(u.locations?.[0]?.path) || u.rawInput?.command || u.title || "";
        out({ type: "tool", name: KIND[u.kind] ?? (u.title || "Tool"), detail: String(where).slice(0, 160) });
      }
    }

    child.stdout.on("data", (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.method && m.id != null) { // a request from the agent
          // answered whenever you click; other messages keep flowing meanwhile
          if (m.method === "session/request_permission") onPermission(m.params ?? {}).catch(() => ({ outcome: { outcome: "cancelled" } })).then((result) => write({ id: m.id, result }));
          else write({ id: m.id, error: { code: -32601, message: `Rift doesn't support ${m.method}` } });
        } else if (m.method === "session/update") onUpdate(m.params?.update);
        else if (m.id != null && waiting.has(m.id)) {
          const w = waiting.get(m.id);
          waiting.delete(m.id);
          if (m.error && AUTH.test(JSON.stringify(m.error))) out({ type: "auth", agent: "antigravity" }); // sign-in card in the chat
          m.error ? w.fail(new Error(explain(m.error, errText))) : w.ok(m.result ?? {});
        }
      }
    });
    child.stderr.on("data", (d) => (errText = (errText + d).slice(-2000)));
    child.on("error", (e) => finish(new Error(e.code === "ENOENT" ? "Antigravity isn't installed." : e.message)));
    child.on("close", (code) => finish(done ? null : new Error(explain(null, errText) || `Antigravity exited with code ${code}`)));

    (async () => {
      await call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "rift", version: "0.1.0" } });
      if (session) {
        loading = true;
        try { await call("session/load", { sessionId: session, cwd: ROOT, mcpServers: [] }); sessionId = session; } catch { /* gone: start a new one */ }
        loading = false;
      }
      if (!sessionId) sessionId = (await call("session/new", { cwd: ROOT, mcpServers: [] })).sessionId;
      out({ type: "session", id: sessionId });
      await call("session/set_mode", { sessionId, modeId: MODE[mode] ?? "default" }).catch(() => {});
      const result = await call("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] });
      if (result.stopReason === "refusal") out({ type: "token", d: "\n\n*Antigravity declined this request.*" });
      if (result.stopReason === "max_tokens") out({ type: "token", d: "\n\n*(The answer hit the length limit.)*" });
      // an account that still needs verifying only gets "⚠ Verification Required" back, as a normal reply:
      // the panel shows the sign-in card (Continue with Google / Verify your account) right under it
      if (said.trim().length < 200 && AUTH.test(said)) out({ type: "auth", agent: "antigravity" });
      finish();
    })().catch((e) => finish(e));
  });
}

const AUTH = /verification required|not eligible|verify your account|sign.?in required|not (signed|logged) in|unauthenticated|authenticat/i;
const SIGN_IN = "Sign in to Antigravity with the button below, then send your message again.";

/** A readable error, with what to do when it's about signing in. */
function explain(err, stderr) {
  const text = [err?.message, err?.data?.message ?? (typeof err?.data === "string" ? err.data : ""), stderr.trim().split("\n").slice(-3).join("\n")].filter(Boolean).join("\n").trim();
  if (/auth|sign.?in|log.?in|eligib|credential|verify your account|401|403/i.test(text))
    return `${text.split("\n")[0]}\n\n${SIGN_IN}`;
  return text;
}

// ───────── sign-in for the Agent panel: status (signed in? verified?), Continue with Google ─────────
let login = null; // { child, url, error } while the Google sign-in is open in the browser

/** GET /api/agent/antigravity → { installed, signedIn, verified, verifyUrl?, message?, login? } (from `agy usage`, ~5 s) */
export async function agyStatus() {
  const bin = findAgy();
  if (!bin) return { installed: false };
  const { code, text } = await new Promise((resolve) => {
    execFile(bin, ["usage"], { cwd: ROOT, timeout: 30000, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code ?? 1 : 0, text: `${stdout}\n${stderr}`.trim() }));
  });
  const pending = login && { url: login.url ?? null, error: login.error ?? null };
  const url = text.match(/https:\/\/\S+/)?.[0] ?? null;
  if (code === 0) return { installed: true, signedIn: true, verified: true };
  if (/eligib|verify your account/i.test(text)) return { installed: true, signedIn: true, verified: false, verifyUrl: url, message: text.split("\n")[0].replace(/^Error:\s*/, "") };
  return { installed: true, signedIn: false, verified: false, message: text.split("\n")[0].replace(/^Error:\s*/, "").slice(0, 300), login: pending };
}

/** POST /api/agent/antigravity/login: "Log in with Google" through Antigravity itself (it opens the browser). */
export function agyLogin() {
  const bin = findAgy();
  if (!bin) throw Object.assign(new Error("Antigravity isn't installed"), { status: 404 });
  if (login?.child && login.child.exitCode === null) return { started: true };
  const child = spawn(bin, ["acp"], { cwd: ROOT, windowsHide: true });
  const state = (login = { child, url: null, error: null });
  let buf = "";
  const write = (m) => child.stdin.writable && child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  const seeUrl = (s) => (state.url ??= String(s).match(/https:\/\/accounts\.google\.com\S+|https:\/\/\S*oauth\S+/)?.[0] ?? null);
  child.stderr.on("data", seeUrl);
  child.stdout.on("data", (d) => {
    buf += d;
    for (let nl; (nl = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let m;
      try { m = JSON.parse(line); } catch { seeUrl(line); continue; }
      seeUrl(JSON.stringify(m));
      if (m.id === 1 && m.result) write({ id: 2, method: "authenticate", params: { methodId: "oauth-personal" } });
      if (m.id === 2) {
        if (m.error) state.error = m.error.message ?? "Sign-in didn't finish.";
        else if (login === state) login = null; // done
        child.kill();
      }
    }
  });
  child.on("error", (e) => (state.error = e.message));
  child.on("close", () => { if (login === state && !state.error) state.error = "Sign-in didn't finish."; state.child = null; });
  write({ id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "rift", version: "0.1.0" } } });
  setTimeout(() => child.exitCode === null && child.kill(), 10 * 60 * 1000);
  return { started: true };
}

export function agyLoginCancel() {
  login?.child?.kill();
  login = null;
  return { ok: true };
}
