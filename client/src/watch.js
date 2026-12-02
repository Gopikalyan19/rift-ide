// File watching (build guide step 7): changes made outside the editor (terminal, Run, git, other editors)
// refresh the explorer and open tabs. Protocol (matches server/src/watcher.js): {type:"fs", path}.
import { state, on, emit, isDirty } from "./store.js";
import * as api from "./api.js";
import { refreshTree } from "./files.js";
import { choose } from "./dialog.js";
import { basename } from "./ui.js";

let ws;
const changed = new Set();
const asking = new Set();
let timer;

export function initWatch() {
  on("mode", connect);
}

function connect() {
  if (state.mode !== "server" || ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/events`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type !== "fs") return;
    changed.add(m.path);
    clearTimeout(timer);
    timer = setTimeout(flush, 200); // one refresh for a burst (git checkout, npm run build…)
  };
  ws.onclose = () => setTimeout(() => ((ws = null), connect()), 3000); // backend restarted: reconnect
}

async function flush() {
  const paths = [...changed];
  changed.clear();
  await refreshTree();
  for (const tab of state.tabs) {
    if (tab.virtual || tab.external || !paths.includes(tab.path) || asking.has(tab.path)) continue;
    if (tab.binary) { emit("reloaded", tab.path); continue; } // image/PDF changed: redraw the viewer
    const disk = await api.readFile(tab.path).catch(() => null);
    if (disk === null || disk === tab.saved) continue; // deleted, or our own save
    if (isDirty(tab)) {
      asking.add(tab.path);
      const pick = await choose({
        title: `${basename(tab.path)} changed on disk`,
        message: "It was changed outside the editor, and you have unsaved edits.",
        buttons: [{ id: "keep", label: "Keep mine" }, { id: "reload", label: "Reload from disk", variant: "primary" }],
      });
      asking.delete(tab.path);
      tab.saved = disk; // either way, "saved" now means what's on disk
      if (pick !== "reload") { emit("tabs"); continue; }
    }
    tab.content = tab.saved = disk;
    emit("reloaded", tab.path);
    emit("content", tab.path);
    emit("tabs");
  }
}
