// Terminal: a real shell (PowerShell on Windows, bash elsewhere) streamed over a WebSocket at /ws/terminal.
// Protocol (matches client/src/panels/terminal.js): in {t:"in",d} / {t:"resize",cols,rows}, out {t:"out",d}.
import pty from "@lydell/node-pty";
import { WebSocketServer } from "ws";
import { ROOT } from "./config.js";
import { isTrusted } from "./auth.js";
export { isFromThisComputer } from "./auth.js"; // older imports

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
export const terminalWss = new WebSocketServer({ noServer: true });
terminalWss.on("connection", (ws, req) => (isTrusted(req) ? open(ws) : refuse(ws)));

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
