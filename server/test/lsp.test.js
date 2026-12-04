// The language-server bridge (lsp.js): plain JSON over a WebSocket ↔ Content-Length framed JSON-RPC on stdio.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { lspWss } from "../src/lsp.js";
import { ROOT } from "../src/config.js";

const server = http.createServer();
server.on("upgrade", (req, socket, head) => lspWss.handleUpgrade(req, socket, head, (ws) => lspWss.emit("connection", ws, req)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
after(() => server.close());

function connect(lang) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws/lsp/${lang}`);
  const waiting = new Map();
  const notes = [];
  let id = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method && m.id != null) ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: null }));
    else if (m.method) notes.push(m);
    else waiting.get(m.id)?.(m);
  };
  const opened = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  return {
    ws, notes, opened,
    call: (method, params) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ jsonrpc: "2.0", id: n, method, params })); }),
    notify: (method, params) => ws.send(JSON.stringify({ jsonrpc: "2.0", method, params })),
  };
}

test("JSON server: initialize, then errors for a broken document", { timeout: 30000 }, async () => {
  const c = connect("json");
  await c.opened;
  const init = await c.call("initialize", { processId: null, rootUri: pathToFileURL(ROOT).href, capabilities: {} });
  assert.ok(init.result.capabilities.hoverProvider, "server answered initialize");
  c.notify("initialized", {});
  const uri = pathToFileURL(`${ROOT}/broken.json`).href;
  c.notify("textDocument/didOpen", { textDocument: { uri, languageId: "json", version: 1, text: '{ "a": 1, }' } });
  for (let t = 0; t < 100 && !c.notes.some((n) => n.method === "textDocument/publishDiagnostics"); t++) await new Promise((r) => setTimeout(r, 100));
  const diags = c.notes.find((n) => n.method === "textDocument/publishDiagnostics").params.diagnostics;
  assert.ok(diags.some((d) => /trailing comma/i.test(d.message)));
  c.ws.close();
});

test("an unknown language is refused", async () => {
  const c = connect("cobol");
  const code = await new Promise((r) => (c.ws.onclose = (e) => r(e.code)));
  assert.equal(code, 4004);
});
