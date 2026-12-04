// Claude provider for the Agent panel, through Anthropic's official SDK (ANTHROPIC_API_KEY in server/.env).
import Anthropic from "@anthropic-ai/sdk";

let client = null;
const api = () => (client ??= new Anthropic()); // reads ANTHROPIC_API_KEY
export const claudeEnabled = () => !!process.env.ANTHROPIC_API_KEY;
export const claudeClient = () => api();
export const claudeMaxTokens = (model) => Math.min(64000, outputCap.get(model) ?? 64000);

const outputCap = new Map(); // model id → max output tokens, from the Models API
// Models that accept server-side refusal fallbacks (a declined request is re-run on a fallback model)
const FALLBACKS = /fable-5|mythos-5|opus-5|sonnet-5-5/;

/** Claude models for the picker → [{ id: "claude:<model>", label, note }] */
export async function listClaudeModels() {
  if (!claudeEnabled()) return [];
  const out = [];
  try {
    for await (const m of api().models.list()) {
      if (m.max_tokens) outputCap.set(m.id, m.max_tokens);
      out.push({ id: `claude:${m.id}`, label: m.display_name ?? m.id, note: "Anthropic · Claude" });
    }
  } catch (e) {
    console.error("Claude models:", e.message);
  }
  return out;
}

/** Stream one reply. onToken(text) for each piece; throws a readable Error on failure. */
export async function streamClaude({ model, system, messages }, onToken, signal) {
  const params = {
    model,
    max_tokens: Math.min(64000, outputCap.get(model) ?? 64000),
    system,
    // Claude needs user/assistant turns to alternate, starting with the user
    messages: messages.filter((m, i) => !(i === 0 && m.role === "assistant")),
  };
  const stream = FALLBACKS.test(model)
    ? api().beta.messages.stream({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, { signal })
    : api().messages.stream(params, { signal });
  try {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") onToken(event.delta.text);
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") onToken("\n\n*Claude declined to answer this request.*");
    if (final.stop_reason === "max_tokens") onToken("\n\n*(The answer hit the length limit.)*");
  } catch (e) {
    if (signal.aborted) throw e;
    if (e instanceof Anthropic.APIError) {
      const msg = e.error?.error?.message ?? e.message;
      throw new Error(`Claude: ${e.status ?? ""} ${msg}`.trim());
    }
    throw e;
  }
}
