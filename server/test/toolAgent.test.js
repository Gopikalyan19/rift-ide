// The API-model agent (toolAgent.js) against a fake OpenAI-compatible server in a temporary workspace.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const WS = await fs.mkdtemp(path.join(os.tmpdir(), "rift-agent-"));
process.env.WORKSPACE = WS; // read by config.js, so it must be set before the imports below
const { runToolAgent, _test } = await import("../src/toolAgent.js");
const { answerApproval } = await import("../src/agents.js");

const ctx = (canWrite = true, allow = true) => ({ canWrite, out: () => {}, ask: async () => ({ allow }) });
const read = (p) => fs.readFile(path.join(WS, p), "utf8");

after(() => fs.rm(WS, { recursive: true, force: true }));

test("read_file numbers lines; list_files and search find files", async () => {
  await fs.mkdir(path.join(WS, "src"), { recursive: true });
  await fs.writeFile(path.join(WS, "src/a.js"), "one\ntwo\nthree\n");
  assert.match(await _test.runTool("read_file", { path: "src/a.js" }, ctx()), /^\s+1\tone\n\s+2\ttwo/);
  assert.match(await _test.runTool("list_files", {}, ctx()), /src\/\nsrc\/a\.js/);
  assert.equal(await _test.runTool("search", { query: "TWO" }, ctx()), "src/a.js:2: two");
});

test("edit_file needs an exact, unique match", async () => {
  await fs.writeFile(path.join(WS, "e.txt"), "a b a\n");
  assert.match(await _test.runTool("edit_file", { path: "e.txt", old_string: "zzz", new_string: "y" }, ctx()), /wasn't found/);
  assert.match(await _test.runTool("edit_file", { path: "e.txt", old_string: "a", new_string: "y" }, ctx()), /appears 2 times/);
  assert.equal(await _test.runTool("edit_file", { path: "e.txt", old_string: "a b", new_string: "$& x" }, ctx()), "Edited e.txt");
  assert.equal(await read("e.txt"), "$& x a\n"); // $ in the replacement is literal text
  await _test.runTool("edit_file", { path: "e.txt", old_string: "a", new_string: "Z", replace_all: true }, ctx());
  assert.equal(await read("e.txt"), "$& x Z\n");
});

test("edits keep Windows line endings", async () => {
  await fs.writeFile(path.join(WS, "crlf.txt"), "first\r\nsecond\r\n");
  assert.equal(await _test.runTool("edit_file", { path: "crlf.txt", old_string: "first\nsecond", new_string: "1\n2" }, ctx()), "Edited crlf.txt");
  assert.equal(await read("crlf.txt"), "1\r\n2\r\n");
});

test("write_file creates folders; delete_file removes; denied changes don't happen", async () => {
  assert.match(await _test.runTool("write_file", { path: "new/deep/f.md", content: "# hi\n" }, ctx()), /Created new\/deep\/f\.md/);
  assert.equal(await read("new/deep/f.md"), "# hi\n");
  assert.match(await _test.runTool("delete_file", { path: "new/deep/f.md" }, ctx(true, false)), /denied/);
  assert.equal(await read("new/deep/f.md"), "# hi\n");
  assert.equal(await _test.runTool("delete_file", { path: "new/deep/f.md" }, ctx()), "Deleted new/deep/f.md");
  await assert.rejects(read("new/deep/f.md"));
});

test("read-only modes can't change files, and paths can't leave the workspace", async () => {
  assert.match(await _test.runTool("write_file", { path: "x.txt", content: "x" }, ctx(false)), /isn't allowed/);
  assert.match(await _test.runTool("read_file", { path: "../outside.txt" }, ctx()), /outside the workspace/);
  assert.match(await _test.runTool("write_file", { path: ".git/config", content: "x" }, ctx()), /managed by Git/);
});

// ───────── the whole loop against a fake OpenAI-compatible server ─────────
let server, url, script, requests;
before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      requests.push(JSON.parse(body));
      const step = script.shift();
      if (step.status) { res.writeHead(step.status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: step.error } })); }
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const delta of step) res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => server.close());

const provider = () => ({ kind: "chat", label: "Fake", url, headers: { "content-type": "application/json" }, check: async (res) => { if (!res.ok) throw new Error(`Fake: ${res.status} ${await res.text()}`); }, sse: sseParse });
async function* sseParse(res) {
  let buf = "";
  for await (const chunk of res.body) {
    buf += Buffer.from(chunk).toString();
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const l of lines) if (l.startsWith("data: ") && l !== "data: [DONE]") yield JSON.parse(l.slice(6));
  }
}
// a tool call streamed in pieces, like real providers do
const call = (id, name, args) => [
  { tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: "" } }] },
  ...[args.slice(0, 10), args.slice(10)].map((a) => ({ tool_calls: [{ index: 0, function: { arguments: a } }] })),
];

test("agent loop: reads, edits with streamed tool calls, then answers", async () => {
  await fs.writeFile(path.join(WS, "app.js"), "const n = 1;\n");
  requests = [];
  script = [
    call("c1", "read_file", JSON.stringify({ path: "app.js" })),
    call("c2", "edit_file", JSON.stringify({ path: "app.js", old_string: "const n = 1;", new_string: "const n = 2;" })),
    [{ content: "Changed n " }, { content: "to 2." }],
  ];
  const events = [];
  await runToolAgent({ provider: provider(), model: "m", mode: "auto", turns: [{ role: "user", content: "set n to 2" }], allowTools: [], signal: new AbortController().signal }, (e) => events.push(e));
  assert.equal(await read("app.js"), "const n = 2;\n");
  assert.deepEqual(events.filter((e) => e.type === "tool").map((e) => `${e.name} ${e.detail}`), ["Read app.js", "Edit app.js"]);
  assert.match(events.filter((e) => e.type === "token").map((e) => e.d).join(""), /Changed n to 2\./);
  // the second request carried the tool result back
  const toolMsg = requests[1].messages.find((m) => m.role === "tool");
  assert.equal(toolMsg.tool_call_id, "c1");
  assert.match(toolMsg.content, /const n = 1;/);
  assert.ok(requests[0].tools.some((t) => t.function.name === "edit_file"));
});

test("agent mode asks first; Deny leaves the file alone and tells the model", async () => {
  await fs.writeFile(path.join(WS, "keep.txt"), "original\n");
  requests = [];
  script = [call("d1", "write_file", JSON.stringify({ path: "keep.txt", content: "changed\n" })), [{ content: "OK, left it." }]];
  const events = [];
  await runToolAgent({ provider: provider(), model: "m", mode: "agent", turns: [{ role: "user", content: "rewrite" }], allowTools: [], signal: new AbortController().signal }, (e) => {
    events.push(e);
    if (e.type === "approval") setImmediate(() => answerApproval(e.id, false));
  });
  const card = events.find((e) => e.type === "approval");
  assert.equal(card.tool, "Write");
  assert.deepEqual(card.input, { file_path: "keep.txt", content: "changed\n", replaces: true });
  assert.equal(await read("keep.txt"), "original\n");
  assert.match(requests[1].messages.at(-1).content, /denied/);
});

test("ask mode offers only read tools", async () => {
  requests = [];
  script = [[{ content: "Hi" }]];
  await runToolAgent({ provider: provider(), model: "m", mode: "ask", turns: [{ role: "user", content: "hi" }], allowTools: [], signal: new AbortController().signal }, () => {});
  assert.deepEqual(requests[0].tools.map((t) => t.function.name), ["list_files", "read_file", "search"]);
});

test("a model without tool support is reported, so the caller can fall back to chat", async () => {
  requests = [];
  script = [{ status: 400, error: "registry.ollama.ai/library/gemma does not support tools" }];
  await assert.rejects(
    runToolAgent({ provider: provider(), model: "m", mode: "agent", turns: [{ role: "user", content: "x" }], allowTools: [], signal: new AbortController().signal }, () => {}),
    (e) => e.noTools === true,
  );
});
