// Language servers for the editor (build guide step 12): autocomplete, hover, errors, go to definition.
// /ws/lsp/<language> starts that language's server in the workspace and relays its messages. Servers speak
// JSON-RPC over stdio with "Content-Length" headers; the browser sends and gets plain JSON, one message per frame.
// The servers come with server/ (npm install), so nothing has to be installed globally:
//   typescript  TypeScript 7's built-in server (tsc --lsp): .js .jsx .ts .tsx .mjs .cjs
//   python      Pyright
//   html / css / json   VS Code's own servers (vscode-langservers-extracted)
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { ROOT } from "./config.js";
import { isFromThisComputer } from "./terminal.js";

const require = createRequire(import.meta.url);
const pkgDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
const node = (script) => [process.execPath, [script, "--stdio"]];

/** TypeScript 7's native compiler for this platform (it isn't in the package's exports, so by file path). */
async function tscExe() {
  const { default: getExePath } = await import(pathToFileURL(path.join(pkgDir("typescript"), "lib", "getExePath.js")).href);
  return getExePath();
}

/** language → [command, args], resolved on first use (null if that server isn't installed). */
const SERVERS = {
  typescript: async () => [await tscExe(), ["--lsp", "--stdio"]],
  python: async () => node(path.join(pkgDir("pyright"), "langserver.index.js")),
  html: async () => node(path.join(pkgDir("vscode-langservers-extracted"), "bin", "vscode-html-language-server")),
  css: async () => node(path.join(pkgDir("vscode-langservers-extracted"), "bin", "vscode-css-language-server")),
  json: async () => node(path.join(pkgDir("vscode-langservers-extracted"), "bin", "vscode-json-language-server")),
};

export const lspWss = new WebSocketServer({ noServer: true });

lspWss.on("connection", async (ws, req) => {
  // a project's settings can make a server load code (TypeScript plugins), so: this computer only, like the terminal
  if (!isFromThisComputer(req)) return ws.close(4003, "local only");
  const lang = new URL(req.url, "http://x").pathname.split("/").pop();
  let cmd;
  try { cmd = await SERVERS[lang]?.(); } catch { cmd = null; }
  if (!cmd) return ws.close(4004, `No language server for ${lang}`);

  const proc = spawn(cmd[0], cmd[1], { cwd: ROOT, windowsHide: true, env: { ...process.env, NODE_OPTIONS: "" } });
  proc.on("error", () => ws.close(4005, "The language server didn't start"));
  proc.on("exit", () => ws.readyState === 1 && ws.close(4006, "The language server stopped"));
  proc.stderr.on("data", () => {}); // servers log here; nothing for the editor

  // stdout (framed) → WebSocket (one JSON message per frame)
  let buf = Buffer.alloc(0);
  proc.stdout.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const sep = buf.indexOf("\r\n\r\n");
      if (sep < 0) return;
      const len = Number(/Content-Length: *(\d+)/i.exec(buf.subarray(0, sep).toString("ascii"))?.[1]);
      if (!Number.isFinite(len)) { buf = buf.subarray(sep + 4); continue; } // malformed header: skip it
      const start = sep + 4;
      if (buf.length < start + len) return;
      if (ws.readyState === 1) ws.send(buf.subarray(start, start + len).toString("utf8"));
      buf = buf.subarray(start + len);
    }
  });

  // WebSocket → stdin (framed)
  ws.on("message", (raw) => {
    const body = Buffer.from(raw.toString(), "utf8");
    if (!proc.stdin.writable) return;
    proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    proc.stdin.write(body);
  });
  ws.on("close", () => {
    proc.stdin.end();
    setTimeout(() => proc.exitCode === null && proc.kill(), 1000);
  });
});

export const LSP_LANGS = Object.keys(SERVERS);
