// Run manager (build guide step 5): one dev server at a time, output streamed over /ws/run.
// Protocol (matches client/src/run.js): {type:"started",command,pid} {type:"out",d} {type:"port",port} {type:"exit",code}
import { spawn, execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { WebSocketServer } from "ws";
import { ROOT } from "./config.js";

const CONFIG = path.join(ROOT, ".rift.json"); // { "run": "npm run dev" }
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const URL_PORT = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{4,5})/;

let proc = null;
let command = "";
let port = null; // detected from the output ("Local: http://localhost:5174/")
const viewers = new Set();
const emit = (m) => viewers.forEach((ws) => ws.readyState === 1 && ws.send(JSON.stringify(m)));

export const runWss = new WebSocketServer({ noServer: true });
runWss.on("connection", (ws) => {
  viewers.add(ws);
  ws.on("close", () => viewers.delete(ws));
});

/** The port the running app announced; the preview proxy only forwards to this one. */
export const runPort = () => port;

export async function status() {
  return { running: !!proc, command: command || (await suggest()), port };
}

export async function start(cmd) {
  if (proc) throw Object.assign(new Error("Already running. Stop it first."), { status: 409 });
  if (typeof cmd !== "string" || !cmd.trim()) throw Object.assign(new Error("Enter a command to run"), { status: 400 });
  command = cmd.trim();
  port = null;
  await saveConfig({ run: command });

  const win = process.platform === "win32";
  // detached on Linux/macOS: its own process group, so Stop can kill npm → vite → esbuild together
  const child = spawn(command, { cwd: ROOT, shell: true, detached: !win, windowsHide: true,
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", PYTHONUNBUFFERED: "1", BROWSER: "none" } });
  proc = child;
  emit({ type: "started", command, pid: child.pid });

  let tail = "";
  const out = (d) => {
    const text = d.toString().replace(ANSI, "");
    emit({ type: "out", d: text });
    if (port) return;
    const m = URL_PORT.exec((tail += text));
    tail = tail.slice(-200);
    if (m) emit({ type: "port", port: (port = Number(m[1])) });
  };
  child.stdout.on("data", out);
  child.stderr.on("data", out);
  child.on("error", (e) => out(`${e.message}\n`));
  child.on("exit", (code) => {
    if (proc !== child) return;
    proc = null;
    port = null;
    emit({ type: "exit", code: child.stopped ? null : code }); // killed by Stop: not an error
  });
  return { ok: true, pid: child.pid };
}

export function stop() {
  const pid = proc?.pid;
  if (!pid) return;
  proc.stopped = true;
  if (process.platform === "win32") execFile("taskkill", ["/pid", String(pid), "/T", "/F"], () => {});
  else try { process.kill(-pid, "SIGTERM"); } catch { proc.kill("SIGTERM"); }
}

/** Last command from .rift.json, else the project's npm dev/start script. */
async function suggest() {
  const read = (f) => fs.readFile(f, "utf8").then(JSON.parse, () => ({}));
  const saved = (await read(CONFIG)).run;
  if (saved) return saved;
  const scripts = (await read(path.join(ROOT, "package.json"))).scripts ?? {};
  return scripts.dev ? "npm run dev" : scripts.start ? "npm start" : "";
}

async function saveConfig(patch) {
  const cur = await fs.readFile(CONFIG, "utf8").then(JSON.parse, () => ({}));
  await fs.writeFile(CONFIG, JSON.stringify({ ...cur, ...patch }, null, 2) + "\n");
}
