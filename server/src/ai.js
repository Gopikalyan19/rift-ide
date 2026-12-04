// AI chat (build guide step 10): streams answers over /ws/agent from Claude (claude.js, Anthropic SDK),
// OpenAI / Codex (Responses API) or any OpenAI-compatible chat API (Ollama, Gemini, Groq, OpenRouter…).
// Providers are switched on by server/.env (see .env.example); API keys never leave this computer.
// With tools (toolAgent.js), the API models read the workspace and, in Agent / Auto mode, edit it with approval.
// Protocol (matches client/src/panels/ai.js):
//   in  {type:"chat", model:"provider:model", mode, messages:[{role,content}]} / {type:"stop"}
//   out {type:"token", d} {type:"done"} {type:"error", message}
//   agents also: {type:"session", id} {type:"approval", id, tool, input} {type:"changes", from, to, files}
import { WebSocketServer } from "ws";
import { claudeEnabled, listClaudeModels, streamClaude } from "./claude.js";
import { listAgents, isAgent, runAgent, answerApproval, allowAlways } from "./agents.js";
import { isFromThisComputer } from "./terminal.js";
import { snapshot, changes } from "./checkpoints.js";
import { git } from "./git.js";
import { runToolAgent } from "./toolAgent.js";
import { listAntigravity, runAntigravity } from "./antigravity.js";

const PROVIDERS = [
  // OpenAI uses its Responses API (Codex models aren't on chat completions); see streamResponses
  { id: "openai", label: "OpenAI", note: "Codex · GPT", url: () => process.env.OPENAI_URL ?? "https://api.openai.com/v1", key: () => process.env.OPENAI_API_KEY },
  { id: "ollama", label: "Ollama", note: "local", url: () => process.env.OLLAMA_URL ?? "http://localhost:11434/v1", key: () => "ollama" },
  { id: "gemini", label: "Gemini", note: "free tier", url: () => "https://generativelanguage.googleapis.com/v1beta/openai", key: () => process.env.GEMINI_API_KEY },
  { id: "groq", label: "Groq", note: "free tier", url: () => "https://api.groq.com/openai/v1", key: () => process.env.GROQ_API_KEY },
  { id: "openrouter", label: "OpenRouter", note: "free models", url: () => "https://openrouter.ai/api/v1", key: () => process.env.OPENROUTER_API_KEY },
  { id: "custom", label: "Custom", note: "AI_URL", url: () => process.env.AI_URL, key: () => process.env.AI_KEY ?? "none" },
];
const active = () => PROVIDERS.filter((p) => p.url() && p.key());
const auth = (p) => ({ authorization: `Bearer ${p.key()}`, "content-type": "application/json" });

// Lists can be long (OpenRouter has hundreds): keep chat models, and only free ones on OpenRouter
const NOT_CHAT = /realtime|search-preview|dall-e|davinci|babbage|instruct|sora|gpt-image|embed|whisper|tts|audio|image|imagen|veo|lyria|banana|robotics|computer-use|transcribe|deep-research|\baqa\b|-live|customtools|antigravity|guard|moderation/i;
const keep = (p, m) => !NOT_CHAT.test(m.id) && (p.id !== "openrouter" || m.id.endsWith(":free"))
  && (p.id !== "openai" || /^(gpt-|o\d|codex)/.test(m.id));
// listed first, so a new user starts on a fast, free model
const rank = (m) => (/:gemini-2\.5-flash$|qwen2\.5-coder/.test(m.id) ? 0 : 1);

/** Every model the configured providers offer → [{ id: "provider:model", label, note }]. Unreachable providers are skipped. */
export async function listModels() {
  const lists = await Promise.all(active().map(async (p) => {
    try {
      const res = await fetch(`${p.url()}/models`, { headers: auth(p), signal: AbortSignal.timeout(3000) });
      if (!res.ok) return [];
      const { data = [] } = await res.json();
      return data.filter((m) => keep(p, m)).map((m) => {
        const name = m.id.replace(/^models\//, ""); // Gemini prefixes ids with models/
        return { id: `${p.id}:${name}`, label: name, note: `${p.label} · ${p.note}` };
      });
    } catch {
      return []; // e.g. Ollama isn't running
    }
  }));
  const [agents, claude] = await Promise.all([listAgents(), listClaudeModels()]);
  return [...agents, ...listAntigravity(), ...claude, ...lists.flat().sort((a, b) => rank(a) - rank(b))]; // agents first, like the VS Code extensions
}

const SYSTEM = {
  ask: "You are a coding assistant inside Rift, a browser-based code editor. Answer clearly and briefly. Use Markdown, and fenced code blocks with a language for code.",
  plan: "You are a coding assistant inside Rift, a browser-based code editor. Don't write the full code yet: reply with a short, numbered, step-by-step plan for the request, naming the files to change.",
  // used when the model can't call tools (toolAgent.js has the real agent prompt)
  agent: "You are a coding assistant inside Rift, a browser-based code editor. You can't edit files with this model, so show each change as a fenced code block headed by its file path, and keep explanations short.",
};

export const agentWss = new WebSocketServer({ noServer: true });

agentWss.on("connection", (ws, req) => {
  const local = isFromThisComputer(req); // Claude Code / Codex edit files and run commands: this computer only
  let abort = null;
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.on("close", () => abort?.abort());
  ws.on("message", async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "stop") return abort?.abort();
    if (m.type === "approve") return local && answerApproval(String(m.id), m.allow === true, m.message);
    if (m.type === "always") return local && allowAlways(String(m.tool)); // "Always allow" clicked mid-turn
    if (m.type !== "chat" || abort) return;
    abort = new AbortController();
    const prompt = String([...(m.messages ?? [])].reverse().find((x) => x.role === "user")?.content ?? "");
    const allowTools = Array.isArray(m.allowTools) ? m.allowTools : [];
    // checkpoint before and after a turn that can change files, so the panel can list the changes and undo them
    const checkpointed = async (fn) => {
      const before = await snapshot(`before: ${prompt.slice(0, 72)}`);
      try {
        await fn();
      } finally {
        const after = await snapshot("after agent turn").catch(() => null);
        const files = after ? await changes(before, after).catch(() => []) : [];
        if (files.length) send({ type: "changes", from: before, to: after, files });
        if (files.length && m.autoCommit && !abort.signal.aborted) send({ type: "commit", ...(await commit(prompt, files)) });
      }
    };
    try {
      if (isAgent(m.model)) {
        if (!local) throw new Error("Claude Code, Codex and Antigravity only run from the computer running Rift for now (login comes in build guide step 14).");
        // the agent reads the workspace itself and keeps its own history, so only the newest message goes in
        const run = String(m.model).startsWith("antigravity:") ? runAntigravity : runAgent;
        await checkpointed(() => run({ model: m.model, mode: m.mode, prompt, session: m.session, allowTools }, send, abort.signal));
      } else if (local) {
        // API models: Rift's own tool loop reads files, and edits them with approval in Agent / Auto mode (toolAgent.js)
        const canWrite = m.mode === "agent" || m.mode === "auto";
        const go = () => agentChat(m, allowTools, send, abort.signal);
        await (canWrite ? checkpointed(go) : go());
      } else await streamChat(m, (d) => send({ type: "token", d }), abort.signal); // other devices: chat only until login (step 14)
      send({ type: "done" });
    } catch (e) {
      if (abort.signal.aborted) send({ type: "done", stopped: true });
      else send({ type: "error", message: e.message });
    }
    abort = null;
  });
});

/** Auto-commit: commit only the files the agent changed, if the workspace is a Git repo. → { hash } or { error } */
async function commit(prompt, files) {
  try {
    if ((await git(["rev-parse", "--is-inside-work-tree"]).catch(() => "")).trim() !== "true")
      return { error: "Not a Git repository. Initialize one in Source Control to auto-commit." };
    const paths = files.map((f) => f.path);
    const title = prompt.split("\n")[0].trim().slice(0, 64) || "Agent changes";
    await git(["add", "-A", "--", ...paths]);
    await git(["commit", "-q", "--no-verify", "-m", `${title}\n\nMade by the Rift agent.`, "--", ...paths]);
    return { hash: (await git(["rev-parse", "--short", "HEAD"])).trim() };
  } catch (e) {
    return { error: e.message };
  }
}

/** An API model with tools. Falls back to plain chat when the model can't call tools. */
async function agentChat(m, allowTools, send, signal) {
  const [pid, ...rest] = String(m.model ?? "").split(":");
  const model = rest.join(":");
  if (!Array.isArray(m.messages) || !m.messages.length) throw new Error("Nothing to send");
  const turns = m.messages.filter((x) => ["user", "assistant"].includes(x.role)).map((x) => ({ role: x.role, content: String(x.content) }));
  let provider;
  if (pid === "claude") {
    if (!claudeEnabled()) throw new Error("Claude isn't set up. Add ANTHROPIC_API_KEY to server/.env and restart the server.");
    provider = { kind: "claude" };
  } else {
    const p = active().find((x) => x.id === pid);
    if (!p) throw new Error(`No provider "${pid}" is set up. Add its key to server/.env and restart the server.`);
    provider = { kind: p.id === "openai" ? "responses" : "chat", label: p.label, url: p.url(), headers: auth(p), check: (res) => check(p, res), sse };
  }
  try {
    await runToolAgent({ provider, model, mode: m.mode, turns, allowTools, signal }, send);
  } catch (e) {
    if (!e.noTools) throw e;
    send({ type: "token", d: "*This model can't use tools, so it can't read or edit files. It can still answer: switch to a model like Gemini 2.5 Flash, Claude or qwen2.5-coder to let it edit.*\n\n" });
    await streamChat(m, (d) => send({ type: "token", d }), signal);
  }
}

async function streamChat({ model = "", mode, messages }, onToken, signal) {
  const [pid, ...rest] = String(model).split(":");
  if (!Array.isArray(messages) || !messages.length) throw new Error("Nothing to send");
  const turns = messages.filter((x) => ["user", "assistant"].includes(x.role)).map((x) => ({ role: x.role, content: String(x.content) }));
  const system = SYSTEM[mode === "auto" ? "agent" : mode] ?? SYSTEM.ask;
  if (pid === "claude") {
    if (!claudeEnabled()) throw new Error("Claude isn't set up. Add ANTHROPIC_API_KEY to server/.env and restart the server.");
    return streamClaude({ model: rest.join(":"), system, messages: turns }, onToken, signal);
  }
  const p = active().find((x) => x.id === pid);
  if (!p) throw new Error(`No provider "${pid}" is set up. Add its key to server/.env and restart the server.`);
  if (p.id === "openai") return streamResponses(p, { model: rest.join(":"), system, turns }, onToken, signal);
  const res = await fetch(`${p.url()}/chat/completions`, {
    method: "POST", headers: auth(p), signal,
    body: JSON.stringify({ model: rest.join(":"), stream: true, messages: [{ role: "system", content: system }, ...turns] }),
  });
  await check(p, res);
  for await (const data of sse(res)) {
    const d = data.choices?.[0]?.delta?.content;
    if (d) onToken(d);
  }
}

/** OpenAI Responses API: works for every OpenAI chat model, including the Codex ones. */
async function streamResponses(p, { model, system, turns }, onToken, signal) {
  const res = await fetch(`${p.url()}/responses`, {
    method: "POST", headers: auth(p), signal,
    body: JSON.stringify({ model, instructions: system, input: turns, stream: true, store: false }),
  });
  await check(p, res);
  for await (const ev of sse(res)) {
    if (ev.type === "response.output_text.delta") onToken(ev.delta);
    if (ev.type === "error" || ev.type === "response.failed") throw new Error(`${p.label}: ${ev.message ?? ev.response?.error?.message ?? "request failed"}`);
  }
}

async function check(p, res) {
  if (res.ok) return;
  const body = await res.text().catch(() => "");
  let msg = body;
  try { msg = JSON.parse(body)?.error?.message ?? JSON.parse(body)?.[0]?.error?.message ?? body; } catch { /* plain text */ }
  throw new Error(`${p.label}: ${res.status} ${String(msg).slice(0, 300)}`);
}

/** Server-sent events: lines of `data: {json}` → parsed objects (stops at `data: [DONE]`). */
async function* sse(res) {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      const data = line.replace(/^data: ?/, "").trim();
      if (!line.startsWith("data:") || !data || data === "[DONE]") continue;
      yield JSON.parse(data);
    }
  }
}
