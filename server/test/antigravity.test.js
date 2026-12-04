// Antigravity over the Agent Client Protocol, against a fake `agy acp` in a temporary workspace.
// The fake is a Node script named "acp" in the workspace: AGY_BIN=node, so `node acp` runs it.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const WS = await fs.mkdtemp(path.join(os.tmpdir(), "rift-agy-"));
process.env.WORKSPACE = WS;
process.env.AGY_BIN = process.execPath;
const { runAntigravity } = await import("../src/antigravity.js");
const { answerApproval } = await import("../src/agents.js");
after(() => fs.rm(WS, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })); // the fake agent may still be exiting

const FAKE = String.raw`
const fs = require("fs"), path = require("path");
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const update = (u) => send({ method: "session/update", params: { sessionId: "s1", update: u } });
let buf = "", mode = "default";
const pending = new Map();
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\n")) >= 0;) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.id != null && !m.method) { pending.get(m.id)?.(m.result); continue; }
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1 } });
    if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s1" } });
    if (m.method === "session/set_mode") { mode = m.params.modeId; send({ id: m.id, result: {} }); }
    if (m.method === "session/prompt") run(m.id, m.params.prompt[0].text);
  }
});
async function run(id, text) {
  if (text === "fail") return send({ id, error: { code: -32000, message: "Your current account is not eligible for Antigravity." } });
  const file = path.join(process.cwd(), "page.html");
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Mode " + mode + ". " } });
  update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Read page.html", kind: "read", locations: [{ path: file }] });
  const old = fs.readFileSync(file, "utf8");
  const answer = await new Promise((r) => { pending.set(99, r); send({ id: 99, method: "session/request_permission", params: { sessionId: "s1",
    toolCall: { toolCallId: "t2", title: "Edit page.html", kind: "edit", content: [{ type: "diff", path: file, oldText: "Hi", newText: "Hello" }] },
    options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }] } }); });
  if (answer.outcome.optionId === "yes") fs.writeFileSync(file, old.replace("Hi", "Hello"));
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: answer.outcome.optionId === "yes" ? "Edited." : "Skipped." } });
  send({ id, result: { stopReason: "end_turn" } });
}
`;
await fs.writeFile(path.join(WS, "acp"), FAKE);

const turn = (mode, prompt, onApproval) => {
  const events = [];
  const p = runAntigravity({ mode, prompt, allowTools: [] }, (e) => {
    events.push(e);
    if (e.type === "approval") setImmediate(() => onApproval(e));
  }, new AbortController().signal);
  return p.then(() => events, (err) => { throw Object.assign(err, { events }); });
};
const text = (ev) => ev.filter((e) => e.type === "token").map((e) => e.d).join("");

test("streams text, shows tools, and turns permission requests into approval cards with the diff", async () => {
  await fs.writeFile(path.join(WS, "page.html"), "<h1>Hi</h1>\n");
  const ev = await turn("agent", "edit it", (e) => answerApproval(e.id, true));
  assert.deepEqual(ev.find((e) => e.type === "session"), { type: "session", id: "s1" });
  assert.deepEqual(ev.filter((e) => e.type === "tool").map((e) => `${e.name} ${e.detail}`), ["Read page.html"]);
  const card = ev.find((e) => e.type === "approval");
  assert.equal(card.tool, "Edit");
  assert.deepEqual(card.input, { file_path: "page.html", old_string: "Hi", new_string: "Hello" });
  assert.equal(text(ev), "Mode default. Edited.");
  assert.equal(await fs.readFile(path.join(WS, "page.html"), "utf8"), "<h1>Hello</h1>\n");
});

test("Deny is passed back as the reject option", async () => {
  await fs.writeFile(path.join(WS, "page.html"), "<h1>Hi</h1>\n");
  const ev = await turn("agent", "edit it", (e) => answerApproval(e.id, false));
  assert.equal(text(ev), "Mode default. Skipped.");
  assert.equal(await fs.readFile(path.join(WS, "page.html"), "utf8"), "<h1>Hi</h1>\n");
});

test("Ask mode runs in plan mode and refuses edits without asking", async () => {
  await fs.writeFile(path.join(WS, "page.html"), "<h1>Hi</h1>\n");
  const ev = await turn("ask", "edit it", () => assert.fail("should not ask"));
  assert.equal(text(ev), "Mode plan. Skipped.");
  assert.equal(ev.filter((e) => e.type === "approval").length, 0);
});

test("Auto mode approves without a card", async () => {
  await fs.writeFile(path.join(WS, "page.html"), "<h1>Hi</h1>\n");
  const ev = await turn("auto", "edit it", () => assert.fail("should not ask"));
  assert.equal(text(ev), "Mode auto. Edited.");
});

test("sign-in problems come back with what to do", async () => {
  const err = await turn("agent", "fail", () => {}).then(() => assert.fail("should fail"), (e) => e);
  assert.match(err.message, /not eligible/);
  assert.match(err.message, /Sign in to Antigravity/);
  assert.ok(err.events.some((e) => e.type === "auth"), "shows the sign-in card");
});
