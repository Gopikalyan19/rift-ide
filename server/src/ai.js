// AI chat (build guide step 10): streams answers from any OpenAI-compatible API over /ws/agent.
// Providers are switched on by server/.env (see .env.example); API keys never leave this computer.
// Protocol (matches client/src/panels/ai.js):
//   in  {type:"chat", model:"provider:model", mode, messages:[{role,content}]} / {type:"stop"}
//   out {type:"token", d} {type:"done"} {type:"error", message}
import { WebSocketServer } from "ws";

const PROVIDERS = [
  { id: "ollama", label: "Ollama", note: "local", url: () => process.env.OLLAMA_URL ?? "http://localhost:11434/v1", key: () => "ollama" },
  { id: "gemini", label: "Gemini", note: "free tier", url: () => "https://generativelanguage.googleapis.com/v1beta/openai", key: () => process.env.GEMINI_API_KEY },
  { id: "groq", label: "Groq", note: "free tier", url: () => "https://api.groq.com/openai/v1", key: () => process.env.GROQ_API_KEY },
  { id: "openrouter", label: "OpenRouter", note: "free models", url: () => "https://openrouter.ai/api/v1", key: () => process.env.OPENROUTER_API_KEY },
  { id: "custom", label: "Custom", note: "AI_URL", url: () => process.env.AI_URL, key: () => process.env.AI_KEY ?? "none" },
];
const active = () => PROVIDERS.filter((p) => p.url() && p.key());
const auth = (p) => ({ authorization: `Bearer ${p.key()}`, "content-type": "application/json" });

// Lists can be long (OpenRouter has hundreds): keep chat models, and only free ones on OpenRouter
const NOT_CHAT = /embed|whisper|tts|audio|image|imagen|veo|lyria|banana|robotics|computer-use|transcribe|deep-research|\baqa\b|-live|customtools|antigravity|guard|moderation/i;
const keep = (p, m) => !NOT_CHAT.test(m.id) && (p.id !== "openrouter" || m.id.endsWith(":free"));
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
  return lists.flat().sort((a, b) => rank(a) - rank(b));
}

const SYSTEM = {
  ask: "You are a coding assistant inside Rift, a browser-based code editor. Answer clearly and briefly. Use Markdown, and fenced code blocks with a language for code.",
  plan: "You are a coding assistant inside Rift, a browser-based code editor. Don't write the full code yet: reply with a short, numbered, step-by-step plan for the request, naming the files to change.",
  // shortcut: Agent mode can't edit files until step 11, so for now it proposes changes as code blocks
  agent: "You are a coding agent inside Rift, a browser-based code editor. You can't edit files yourself yet, so show each change as a fenced code block headed by its file path, and keep explanations short.",
};

export const agentWss = new WebSocketServer({ noServer: true });

agentWss.on("connection", (ws) => {
  let abort = null;
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.on("close", () => abort?.abort());
  ws.on("message", async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "stop") return abort?.abort();
    if (m.type !== "chat" || abort) return;
    abort = new AbortController();
    try {
      await streamChat(m, (d) => send({ type: "token", d }), abort.signal);
      send({ type: "done" });
    } catch (e) {
      if (abort.signal.aborted) send({ type: "done", stopped: true });
      else send({ type: "error", message: e.message });
    }
    abort = null;
  });
});

async function streamChat({ model = "", mode, messages }, onToken, signal) {
  const [pid, ...rest] = String(model).split(":");
  const p = active().find((x) => x.id === pid);
  if (!p) throw new Error(`No provider "${pid}" is set up. Add its key to server/.env and restart the server.`);
  if (!Array.isArray(messages) || !messages.length) throw new Error("Nothing to send");
  const res = await fetch(`${p.url()}/chat/completions`, {
    method: "POST", headers: auth(p), signal,
    body: JSON.stringify({
      model: rest.join(":"), stream: true,
      messages: [{ role: "system", content: SYSTEM[mode] ?? SYSTEM.ask },
        ...messages.filter((x) => ["user", "assistant"].includes(x.role)).map((x) => ({ role: x.role, content: String(x.content) }))],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let msg = body;
    try { msg = JSON.parse(body)?.error?.message ?? JSON.parse(body)?.[0]?.error?.message ?? body; } catch { /* plain text */ }
    throw new Error(`${p.label}: ${res.status} ${String(msg).slice(0, 300)}`);
  }
  // Server-sent events: lines of `data: {json}`, ending with `data: [DONE]`
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      const data = line.replace(/^data: ?/, "").trim();
      if (!line.startsWith("data:") || !data || data === "[DONE]") continue;
      const d = JSON.parse(data).choices?.[0]?.delta?.content;
      if (d) onToken(d);
    }
  }
}
