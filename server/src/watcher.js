// File watching (build guide step 7): tell every open Rift when files in the workspace change on disk.
// Protocol (matches client/src/watch.js): out {type:"fs", path}.
import fs from "node:fs";
import { WebSocketServer } from "ws";
import { ROOT } from "./config.js";

const IGNORED = /(^|[\\/])(node_modules|\.git|dist)([\\/]|$)/;

export const eventsWss = new WebSocketServer({ noServer: true });

export function watchWorkspace() {
  // Node's own recursive watcher (Windows, macOS and Linux on Node 20+); chokidar isn't needed
  fs.watch(ROOT, { recursive: true }, (_event, file) => {
    if (!file || IGNORED.test(file)) return;
    const msg = JSON.stringify({ type: "fs", path: file.split("\\").join("/") });
    eventsWss.clients.forEach((ws) => ws.readyState === 1 && ws.send(msg));
  }).on("error", (e) => console.error("File watcher stopped:", e.message));
}
