// Terminal: a real shell (PowerShell on Windows, bash elsewhere) streamed over a WebSocket at /ws/terminal.
// Protocol (matches client/src/panels/terminal.js): in {t:"in",d} / {t:"resize",cols,rows}, out {t:"out",d}.
import pty from "@lydell/node-pty";
import { WebSocketServer } from "ws";
import { ROOT } from "./config.js";

// node-pty on Windows: closing a terminal right after it opened makes its cleanup read a process list that
// isn't there yet, and that error would take the whole server down. Ignore only that one; anything else still stops.
process.on("uncaughtException", (err) => {
  if (/windowsPtyAgent/.test(err?.stack ?? "") && /forEach/.test(err?.message ?? "")) {
    console.warn("Ignored a node-pty cleanup error after a terminal closed quickly.");
    return;
  }
  console.error(err);
  process.exit(1);
});

const SHELL = process.env.RIFT_SHELL ?? (process.platform === "win32" ? "powershell.exe" : process.env.SHELL ?? "bash");
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** A shell runs any command, so only this computer may open one until login exists (build guide step 14). */
export function isFromThisComputer(req) {
  if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
  // through the Vite dev proxy the browser's real address is the last X-Forwarded-For entry (proxy sets xfwd)
  const fwd = req.headers["x-forwarded-for"];
  if (fwd) return LOOPBACK.has(fwd.split(",").pop().trim());
  const origin = req.headers.origin;
  return !origin || ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);
}

export const terminalWss = new WebSocketServer({ noServer: true });
terminalWss.on("connection", (ws, req) => (isFromThisComputer(req) ? open(ws) : refuse(ws)));

/** Express guard for routes that run commands. */
export const localOnly = (req, _res, next) =>
  next(isFromThisComputer(req) ? undefined : Object.assign(new Error("Only the computer running Rift can do this for now (login comes in build guide step 14)"), { status: 403 }));

function refuse(ws) {
  ws.send(JSON.stringify({ t: "out", d: "\x1b[33mThe terminal only works on the computer running Rift for now.\x1b[0m\r\n\x1b[90mIt can run any command, so other devices get it once login is added (build guide step 14).\x1b[0m\r\n" }));
  ws.close(4003, "local only");
}

function open(ws) {
  const shell = pty.spawn(SHELL, [], { name: "xterm-256color", cols: 80, rows: 24, cwd: ROOT, env: process.env });
  shell.onData((d) => ws.readyState === 1 && ws.send(JSON.stringify({ t: "out", d })));
  shell.onExit(() => ws.readyState === 1 && ws.close());
  ws.on("message", (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === "in" && typeof m.d === "string") shell.write(m.d);
    if (m.t === "resize") shell.resize(clamp(m.cols), clamp(m.rows));
  });
  ws.on("close", () => { try { shell.kill(); } catch { /* already gone */ } });
}

const clamp = (n) => Math.min(500, Math.max(2, Math.floor(Number(n)) || 2));
