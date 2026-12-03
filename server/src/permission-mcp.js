// Permission hook for Claude Code (`claude -p --permission-prompt-tool mcp__rift__approve`).
// Claude Code starts this as a tiny MCP server (JSON-RPC over stdin/stdout). Each time it wants to edit a file or
// run a command, it calls `approve`; we ask the Rift backend, which shows Allow / Deny in the Agent panel and waits.
// Reply format (code.claude.com/docs/en/errors.md): one text block holding {"behavior":"allow"|"deny", ...}.
import readline from "node:readline";

const { RIFT_URL, RIFT_RUN_TOKEN } = process.env;
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

const TOOL = {
  name: "approve",
  description: "Ask the Rift user to allow or deny a tool call.",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, additionalProperties: true },
};

async function decide(args) {
  try {
    const res = await fetch(`${RIFT_URL}/api/agent/permission`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-rift-run": RIFT_RUN_TOKEN ?? "" },
      body: JSON.stringify(args ?? {}),
    });
    const d = await res.json();
    return d.allow
      ? { behavior: "allow", updatedInput: args?.input ?? {} }
      : { behavior: "deny", message: d.message || "The user denied this in Rift." };
  } catch (e) {
    return { behavior: "deny", message: `Rift couldn't ask the user (${e.message}).` };
  }
}

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications (e.g. notifications/initialized) need no reply
  if (method === "initialize") {
    return send({ id, result: { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "rift", version: "0.1.0" } } });
  }
  if (method === "tools/list") return send({ id, result: { tools: [TOOL] } });
  if (method === "tools/call" && params?.name === "approve") {
    const result = await decide(params.arguments);
    return send({ id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
  }
  if (method === "ping") return send({ id, result: {} });
  send({ id, error: { code: -32601, message: `Unknown method ${method}` } });
});
