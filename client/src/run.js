// Run and Stop (build guide step 5): start the project's dev server on the backend,
// stream its output into the Output panel and show the app in the Preview.
// Protocol (matches server/src/run.js): {type:"started"|"out"|"port"|"exit"}.
import { state, on, emit } from "./store.js";
import { log } from "./panels/output.js";
import { ask } from "./dialog.js";
import { toast } from "./ui.js";

export const runState = { running: false, command: "", port: null };
let ws;

export function initRun() {
  on("mode", connect);
  connect();
}

async function connect() {
  if (state.mode !== "server" || ws) return;
  Object.assign(runState, await fetch("/api/run/status").then((r) => r.json(), () => ({})));
  emit("run");
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/run`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "started") Object.assign(runState, { running: true, command: m.command, port: null }), log(`▶ ${m.command}`);
    if (m.type === "out") m.d.split(/\r?\n/).filter((l) => l.trim()).forEach((l) => log(l));
    if (m.type === "port") runState.port = m.port;
    if (m.type === "exit") Object.assign(runState, { running: false, port: null }), log(m.code === null ? "■ Stopped" : `■ Exited with code ${m.code}`, m.code > 0);
    if (m.type !== "out") emit("run");
  };
  ws.onclose = () => setTimeout(() => ((ws = null), connect()), 3000); // backend restarted: reconnect
}

export async function startRun(setPanelTab) {
  if (state.mode !== "server") return toast("Run needs the backend: start the server in server/ and reload.", true);
  const command = await ask({ title: "Run", message: "Command to start your app (runs in the workspace folder)", value: runState.command, placeholder: "npm run dev", confirmText: "Run" });
  if (!command) return;
  setPanelTab("output");
  const res = await fetch("/api/run/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command }) });
  if (!res.ok) toast((await res.json().catch(() => ({}))).error ?? "Could not start", true);
}

export const stopRun = () => fetch("/api/run/stop", { method: "POST" });

/** Where the running app can be opened: directly on this computer, through the backend proxy elsewhere. */
export function appUrl() {
  if (!runState.port) return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  // shortcut: through /preview/<port>/ tools like Vite need `--base /preview/<port>/` (build guide 5.2)
  return local ? `http://localhost:${runState.port}/` : `/preview/${runState.port}/`;
}
