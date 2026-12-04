// Rift's own coding agent for the API models (build guide step 11): Claude (Anthropic API), OpenAI (Responses API)
// and every OpenAI-compatible provider (Gemini, Groq, OpenRouter, Ollama…) get tools to look at and change files.
// Reads run straight away; every change asks first in the Agent panel (approvals in agents.js) unless the chat is
// in Auto mode or the tool was "Always allowed". ai.js checkpoints each turn, so the changes list and Undo work too.
import fs from "node:fs/promises";
import path from "node:path";
import { ROOT } from "./config.js";
import { safePath, toRel } from "./safePath.js";
import { approvals } from "./agents.js";
import { claudeClient, claudeMaxTokens } from "./claude.js";

const MAX_STEPS = 30; // tool rounds per turn, so a confused model can't loop forever
const MAX_READ = 256 * 1024; // characters of a file sent to the model at once
const IGNORED = new Set(["node_modules", ".git", "dist", ".venv", "__pycache__"]);

// ───────── tools ─────────
const TOOLS = [
  { name: "list_files", write: false, description: "List files and folders in the workspace (recursively, up to 400 entries). Use it first to see the project.",
    parameters: { type: "object", properties: { path: { type: "string", description: "Folder relative to the workspace root. Empty for the root." } } } },
  { name: "read_file", write: false, description: "Read a text file. Returns its contents with line numbers (the numbers are not part of the file).",
    parameters: { type: "object", properties: { path: { type: "string", description: "File path relative to the workspace root" }, offset: { type: "integer", description: "First line to read (1-based)" }, limit: { type: "integer", description: "How many lines to read" } }, required: ["path"] } },
  { name: "search", write: false, description: "Search every text file for a string (case-insensitive). Returns matching lines as path:line: text.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "edit_file", write: true, description: "Replace text in an existing file. old_string must match the file exactly (copy it from read_file, without line numbers) and be unique unless replace_all is true. Include enough surrounding lines to make it unique.",
    parameters: { type: "object", properties: { path: { type: "string" }, old_string: { type: "string" }, new_string: { type: "string" }, replace_all: { type: "boolean" } }, required: ["path", "old_string", "new_string"] } },
  { name: "write_file", write: true, description: "Create a new file, or replace a whole file, with the given content. Prefer edit_file for small changes to existing files.",
    parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "delete_file", write: true, description: "Delete a file.",
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
];
const toolsFor = (canWrite) => TOOLS.filter((t) => canWrite || !t.write);

const SYSTEM = {
  agent: `You are a coding agent inside Rift, a code editor. You work on the user's project through tools: list_files, read_file and search to look around, edit_file, write_file and delete_file to change files. Paths are relative to the project root.
- Look before you change: read a file before editing it, and copy old_string exactly from what you read.
- Make the change with the tools instead of pasting code into your reply. The user approves each change in the editor.
- If the user denies a change, don't retry it; ask what they would like instead.
- Keep explanations short. When you're done, say in a sentence or two what you changed.
Use Markdown in your replies.`,
  ask: `You are a coding assistant inside Rift, a code editor. You can look at the user's project with list_files, read_file and search (paths relative to the project root), but you can't change files in this mode. Answer clearly and briefly, in Markdown with fenced code blocks.`,
  plan: `You are a coding assistant inside Rift, a code editor. You can look at the user's project with list_files, read_file and search, but you can't change files in this mode. Look at the relevant files, then reply with a short, numbered, step-by-step plan for the request, naming the files to change. Don't write the full code yet.`,
};

const crlf = (s) => s.replace(/\r?\n/g, "\r\n");
const count = (hay, needle) => (needle ? hay.split(needle).length - 1 : 0);

async function listFiles(dir) {
  const out = [];
  const walk = async (abs, depth) => {
    if (out.length >= 400 || depth > 8) return;
    const entries = await fs.readdir(abs, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const e of entries) {
      if (IGNORED.has(e.name) || out.length >= 400) continue;
      const full = path.join(abs, e.name);
      out.push(toRel(full) + (e.isDirectory() ? "/" : ""));
      if (e.isDirectory()) await walk(full, depth + 1);
    }
  };
  await walk(dir ? safePath(dir) : ROOT, 0);
  return out.length ? out.join("\n") + (out.length >= 400 ? "\n… (more not shown)" : "") : "(empty)";
}

async function searchFiles(query) {
  const q = String(query).toLowerCase();
  if (!q) return "Empty query";
  const hits = [];
  const walk = async (abs) => {
    for (const e of await fs.readdir(abs, { withFileTypes: true }).catch(() => [])) {
      if (IGNORED.has(e.name) || hits.length >= 100) continue;
      const full = path.join(abs, e.name);
      if (e.isDirectory()) { await walk(full); continue; }
      const stat = await fs.stat(full).catch(() => null);
      if (!stat || stat.size > 1_000_000) continue;
      const text = await fs.readFile(full, "utf8").catch(() => "");
      if (text.includes("\0")) continue;
      text.split("\n").forEach((line, i) => hits.length < 100 && line.toLowerCase().includes(q) && hits.push(`${toRel(full)}:${i + 1}: ${line.trim().slice(0, 200)}`));
    }
  };
  await walk(ROOT);
  return hits.length ? hits.join("\n") + (hits.length >= 100 ? "\n… (stopped at 100 matches)" : "") : "No matches";
}

/** Run one tool call → the text the model gets back. Changes ask first. Never throws: errors go back to the model. */
async function runTool(name, args, { canWrite, ask, out }) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return `Unknown tool "${name}"`;
  if (tool.write && !canWrite) return "Changing files isn't allowed in this mode.";
  const a = args && typeof args === "object" ? args : {};
  const rel = String(a.path ?? "").replace(/\\/g, "/").replace(/^\.?\//, "");
  const label = { list_files: "List", read_file: "Read", search: "Search", edit_file: "Edit", write_file: "Write", delete_file: "Delete" }[name];
  out({ type: "tool", name: label, detail: name === "search" ? String(a.query ?? "") : rel || "workspace" });
  try {
    if (name === "list_files") return await listFiles(rel);
    if (name === "search") return await searchFiles(a.query);
    const file = safePath(rel);
    if (name === "read_file") {
      const text = await fs.readFile(file, "utf8");
      if (text.includes("\0")) return "That's a binary file.";
      const lines = text.replace(/\r\n/g, "\n").split("\n");
      const from = Math.max(1, Number(a.offset) || 1);
      const to = Math.min(lines.length, from - 1 + (Number(a.limit) || 2000));
      let body = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)}\t${l}`).join("\n");
      if (body.length > MAX_READ) body = body.slice(0, MAX_READ) + "\n… (cut: read a smaller range with offset and limit)";
      return `${body}${to < lines.length ? `\n… (${lines.length - to} more lines; use offset to read on)` : ""}`;
    }

    // ── changes: work out the new text first, show it for approval, then write ──
    let before = null;
    try { before = await fs.readFile(file, "utf8"); } catch { /* new file */ }
    let after, input, approvalTool;
    if (name === "edit_file") {
      if (before == null) return `${rel} doesn't exist. Use write_file to create it.`;
      let oldS = String(a.old_string ?? ""), newS = String(a.new_string ?? "");
      if (!oldS) return "old_string is empty. Use write_file to replace a whole file.";
      if (!before.includes(oldS) && before.includes("\r\n") && before.includes(crlf(oldS))) { oldS = crlf(oldS); newS = crlf(newS); }
      const n = count(before, oldS);
      if (!n) return `old_string wasn't found in ${rel}. Read the file again and copy the text exactly (without line numbers).`;
      if (n > 1 && !a.replace_all) return `old_string appears ${n} times in ${rel}. Add more surrounding lines to make it unique, or set replace_all.`;
      after = a.replace_all ? before.split(oldS).join(newS) : before.replace(oldS, () => newS);
      input = { file_path: rel, old_string: String(a.old_string), new_string: String(a.new_string) };
      approvalTool = "Edit";
    } else if (name === "write_file") {
      after = String(a.content ?? "");
      if (before?.includes("\r\n") && !after.includes("\r\n")) after = crlf(after); // keep the file's line endings
      input = { file_path: rel, content: String(a.content ?? ""), ...(before != null && { replaces: true }) };
      approvalTool = "Write";
    } else {
      if (before == null) return `${rel} doesn't exist.`;
      input = { file_path: rel };
      approvalTool = "Delete";
    }
    const answer = await ask(approvalTool, input);
    if (!answer.allow) return `The user denied this change. ${answer.message ?? ""}`.trim();
    if (name === "delete_file") { await fs.rm(file); return `Deleted ${rel}`; }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, after);
    return name === "edit_file" ? `Edited ${rel}` : `${before == null ? "Created" : "Rewrote"} ${rel} (${after.split("\n").length} lines)`;
  } catch (e) {
    return `Error: ${e.code === "ENOENT" ? `${rel} doesn't exist` : e.message}`;
  }
}

// ───────── the loop, per API family ─────────
/**
 * One agent turn. turns: [{ role, content }]. out(): panel messages (token / tool / approval).
 * provider: { kind: "claude" | "responses" | "chat", url, headers } · Throws { noTools: true } if the model can't use tools.
 */
export async function runToolAgent({ provider, model, mode, turns, allowTools, signal }, out) {
  const canWrite = mode === "agent" || mode === "auto";
  const gate = approvals(out, { auto: mode === "auto", allowTools });
  signal.addEventListener("abort", () => gate.close(), { once: true });
  const ctx = { canWrite, ask: gate.ask, out };
  const system = SYSTEM[canWrite ? "agent" : mode] ?? SYSTEM.ask;
  const tools = toolsFor(canWrite);
  try {
    if (provider.kind === "claude") return await claudeLoop({ model, system, turns, tools, signal }, ctx);
    if (provider.kind === "responses") return await responsesLoop(provider, { model, system, turns, tools, signal }, ctx);
    return await chatLoop(provider, { model, system, turns, tools, signal }, ctx);
  } finally {
    gate.close();
  }
}

const token = (out) => (d) => d && out({ type: "token", d });
const parseArgs = (s) => { try { return JSON.parse(s || "{}"); } catch { return null; } };
const stepsNote = (out) => out({ type: "token", d: `\n\n*Stopped after ${MAX_STEPS} steps. Send "continue" to let it go on.*` });

/** Anthropic Messages API with tool use. */
async function claudeLoop({ model, system, turns, tools, signal }, ctx) {
  const messages = turns.filter((m, i) => !(i === 0 && m.role === "assistant"));
  const defs = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  for (let step = 0; step < MAX_STEPS; step++) {
    const stream = claudeClient().messages.stream({ model, max_tokens: claudeMaxTokens(model), system, messages, tools: defs }, { signal });
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") token(ctx.out)(ev.delta.text);
      if (ev.type === "content_block_start" && ev.content_block.type === "text" && step > 0) token(ctx.out)("\n\n");
    }
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") token(ctx.out)("\n\n*Claude declined to continue this request.*");
    if (msg.stop_reason === "max_tokens") token(ctx.out)("\n\n*(The answer hit the length limit.)*");
    const calls = msg.content.filter((b) => b.type === "tool_use");
    if (msg.stop_reason !== "tool_use" || !calls.length) return;
    messages.push({ role: "assistant", content: msg.content });
    const results = [];
    for (const c of calls) results.push({ type: "tool_result", tool_use_id: c.id, content: await runTool(c.name, c.input, ctx) });
    messages.push({ role: "user", content: results });
  }
  stepsNote(ctx.out);
}

/** OpenAI Responses API with function calling. */
async function responsesLoop(p, { model, system, turns, tools, signal }, ctx) {
  const input = turns.map((t) => ({ role: t.role, content: t.content }));
  const defs = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters }));
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch(`${p.url}/responses`, {
      method: "POST", headers: p.headers, signal,
      body: JSON.stringify({ model, instructions: system, input, tools: defs, stream: true, store: false, include: ["reasoning.encrypted_content"] }),
    });
    await p.check(res);
    let output = [];
    let wroteText = false;
    for await (const ev of p.sse(res)) {
      if (ev.type === "response.output_text.delta") {
        if (!wroteText && step > 0) token(ctx.out)("\n\n");
        wroteText = true;
        token(ctx.out)(ev.delta);
      }
      if (ev.type === "response.completed") output = ev.response?.output ?? [];
      if (ev.type === "error" || ev.type === "response.failed") throw new Error(`${p.label}: ${ev.message ?? ev.response?.error?.message ?? "request failed"}`);
    }
    const calls = output.filter((o) => o.type === "function_call");
    if (!calls.length) return;
    input.push(...output);
    for (const c of calls) {
      const args = parseArgs(c.arguments);
      input.push({ type: "function_call_output", call_id: c.call_id, output: args ? await runTool(c.name, args, ctx) : "The arguments weren't valid JSON." });
    }
  }
  stepsNote(ctx.out);
}

/** OpenAI-compatible chat completions with tools (Gemini, Groq, OpenRouter, Ollama, custom). */
async function chatLoop(p, { model, system, turns, tools, signal }, ctx) {
  const messages = [{ role: "system", content: system }, ...turns];
  const defs = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch(`${p.url}/chat/completions`, {
      method: "POST", headers: p.headers, signal,
      body: JSON.stringify({ model, stream: true, messages, tools: defs }),
    });
    if (!res.ok) {
      const err = await p.check(res).catch((e) => e);
      // models without tool support say so in a 400/404; the caller falls back to plain chat
      if (/tool|function/i.test(err.message) && res.status < 500) throw Object.assign(err, { noTools: true });
      throw err;
    }
    let text = "";
    const calls = []; // by index: { id, name, args }
    for await (const ev of p.sse(res)) {
      const delta = ev.choices?.[0]?.delta ?? {};
      if (delta.content) {
        if (!text && step > 0) token(ctx.out)("\n\n");
        text += delta.content;
        token(ctx.out)(delta.content);
      }
      for (const tc of delta.tool_calls ?? []) {
        const i = tc.index ?? calls.length;
        calls[i] ??= { id: tc.id ?? `call_${step}_${i}`, name: "", args: "" };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].name += tc.function.name;
        if (tc.function?.arguments) calls[i].args += typeof tc.function.arguments === "string" ? tc.function.arguments : JSON.stringify(tc.function.arguments);
      }
    }
    const list = calls.filter(Boolean);
    if (!list.length) return;
    messages.push({ role: "assistant", content: text || null, tool_calls: list.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args || "{}" } })) });
    for (const c of list) {
      const args = parseArgs(c.args);
      messages.push({ role: "tool", tool_call_id: c.id, content: args ? await runTool(c.name, args, ctx) : "The arguments weren't valid JSON." });
    }
  }
  stepsNote(ctx.out);
}

export const _test = { runTool, listFiles, searchFiles }; // for server/test
