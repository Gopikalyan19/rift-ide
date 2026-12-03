// Agent panel, modelled on Cursor / Antigravity: chat tab, context chips (@file),
// mode picker (Agent / Ask / Plan) and model picker. Streams answers from the backend over /ws/agent (step 10).
import { marked } from "marked";
import DOMPurify from "dompurify";
import { state, on, activeTab, allFiles } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, showMenu, toast } from "../ui.js";
import { saveLayout } from "../layout.js";
import * as api from "../api.js";

const MODES = {
  agent: { label: "Agent", icon: "Infinity", hint: "Plans, edits files and runs commands" },
  ask: { label: "Ask", icon: "MessageSquare", hint: "Answers questions, no edits" },
  plan: { label: "Plan", icon: "ListChecks", hint: "Writes a step-by-step plan first" },
};
let MODELS = []; // [{ id: "provider:model", label, note }] from /api/ai/models
const MAX_LINES = 400; // small local models have small context windows

let el, body, input, sendBtn, ctxRow;
let extraContext = []; // paths added with @
let includeActive = true; // the current file is attached by default
let started = false;
let history = []; // [{ role: "user" | "assistant", content }] sent with each message
let ws = null;
let streaming = null; // { el, text } of the answer being written
let session = null; // { model, id }: Claude Code / Codex keep their own conversation; this continues it
let chatId = crypto.randomUUID(); // this chat in the history (server/.data/chats)
let transcript = []; // [{ role, text, ctx? }] what's shown, saved for the history

export function initAI(root) {
  el = root;
  el.innerHTML = `
    <div class="agent-head">
      <div class="agent-tab"><span id="chat-title">New Chat</span></div>
      <div class="head-actions">
        <button class="icon-btn xs" data-act="new" title="New Chat" >${icon("SquarePen", 15)}</button>
        <button class="icon-btn xs" data-act="history" title="Chat History">${icon("Clock", 15)}</button>
        <button class="icon-btn xs desk" data-act="close" title="Close">${icon("X", 15)}</button>
      </div>
    </div>
    <div class="agent-body"></div>
    <form class="composer">
      <div class="composer-box">
        <div class="ctx-row"></div>
        <textarea rows="2" placeholder="Plan, search, build anything"></textarea>
        <div class="composer-foot">
          <button type="button" class="pill mode" data-act="mode"></button>
          <button type="button" class="pill" data-act="model"></button>
          <button class="send-btn" type="submit" title="Send (Enter)" disabled>${icon("ArrowUp", 15)}</button>
        </div>
      </div>
      <div class="composer-note">No model connected. Your draft is kept until you connect one.</div>
    </form>`;

  body = el.querySelector(".agent-body");
  input = el.querySelector("textarea");
  sendBtn = el.querySelector(".send-btn");
  ctxRow = el.querySelector(".ctx-row");

  el.addEventListener("click", onClick);
  el.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    send();
  });
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  on("active", renderContext);
  on("settings", renderPills);
  on("mode", loadModels);
  on("layout", () => state.showAI && !MODELS.length && loadModels());
  body.addEventListener("click", onCopy);
  renderEmpty();
  renderContext();
  renderPills();
}

function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "new") newChat();
  else if (act === "history") openHistory(b);
  else if (act === "allow" || act === "deny") answer(b, act === "allow");
  else if (act === "retry") loadModels();
  else if (act === "close") document.querySelector('.tb-right [data-toggle="ai"]').click();
  else if (act === "mode") pickMode(b);
  else if (act === "model") pickModel(b);
  else if (act === "add-ctx") pickContext(b);
  else if (act === "rm-ctx") {
    const p = b.dataset.path;
    if (p === "__active") includeActive = false;
    else extraContext = extraContext.filter((x) => x !== p);
    renderContext();
  } else if (act === "suggest") {
    input.value = b.dataset.text;
    autosize();
    input.focus();
  }
}

// With no model available, the panel says so up front and shows how to connect one.
let CONNECTED = false;
const GUIDE = "https://github.com/Gopikalyan19/rift-ide/blob/main/docs/05-build-guide.md#step-10-ai-chat";

function renderEmpty() {
  started = false;
  if (!CONNECTED) {
    body.innerHTML = `
      <div class="agent-connect">
        <div class="ac-icon">${icon("Sparkles", 20)}</div>
        <h3>Connect a model</h3>
        ${state.mode === "server"
          ? `<p>The agent runs on a free model you choose. None was found, so messages can't be sent yet. You can still write a draft below.</p>
        <div class="ac-options">
          <div class="ac-opt"><b>Claude Code</b><span>Your Claude subscription · edits files</span><code>irm https://claude.ai/install.ps1 | iex</code><code>claude auth login</code></div>
          <div class="ac-opt"><b>Codex</b><span>Your ChatGPT login · edits files</span><code>npm i -g @openai/codex</code><code>codex login</code></div>
          <div class="ac-opt"><b>Ollama</b><span>Local · private · free</span><code>ollama pull qwen2.5-coder:7b</code></div>
          <div class="ac-opt"><b>Gemini, Groq, OpenRouter</b><span>Free tiers · fast</span><code>Put the key in server/.env</code></div>
          <div class="ac-opt"><b>Claude, OpenAI (Codex)</b><span>Paid API keys</span><code>ANTHROPIC_API_KEY / OPENAI_API_KEY</code></div>
        </div>
        <p style="font-size:12px">Copy <code>server/.env.example</code> to <code>server/.env</code>, fill it in and restart the server.</p>
        <button class="btn" data-act="retry">${icon("RefreshCw", 13)} Check again</button>`
          : `<p>The agent needs the Rift backend, which keeps your API keys on your computer. Start Rift with <code>start-dev.cmd</code> and reload.</p>`}
        <a class="btn primary" href="${GUIDE}" target="_blank" rel="noopener">${icon("ExternalLink", 13)} Open the setup guide</a>
        <h4>Ideas for when it's connected</h4>
        <button class="suggestion" data-act="suggest" data-text="Explain what this file does">${icon("Sparkles", 15)}Explain this file</button>
        <button class="suggestion" data-act="suggest" data-text="Find bugs in this file and suggest fixes">${icon("Bug", 15)}Find bugs and suggest fixes</button>
        <button class="suggestion" data-act="suggest" data-text="Add a dark mode toggle to index.html">${icon("Zap", 15)}Add a dark mode toggle</button>
      </div>`;
    return;
  }
  const model = MODELS.find((x) => x.id === state.aiModel);
  const agent = /^(claude-code|codex):/.test(state.aiModel);
  body.innerHTML = `
    <div class="agent-empty">
      <div class="ae-icon">${modelIcon(state.aiModel, 22)}</div>
      <h3>What should we build?</h3>
      <p>${agent
        ? `<b>${esc(model?.label ?? "")}</b> reads your workspace, edits files and runs commands. It asks before every change.`
        : `Chat with <b>${esc(model?.label ?? "a model")}</b> about your code. Pick Claude Code or Codex to let it edit files.`}</p>
      <div class="suggestions">
        <button class="suggestion" data-act="suggest" data-text="Explain what this file does">${icon("Sparkles", 15)}<span>Explain this file</span></button>
        <button class="suggestion" data-act="suggest" data-text="Find bugs in this file and suggest fixes">${icon("Bug", 15)}<span>Find bugs and suggest fixes</span></button>
        <button class="suggestion" data-act="suggest" data-text="Add a dark mode toggle to index.html">${icon("Zap", 15)}<span>Add a dark mode toggle</span></button>
        <button class="suggestion" data-act="suggest" data-text="Write a README for this project">${icon("FileText", 15)}<span>Write a README</span></button>
      </div>
    </div>`;
}

function newChat() {
  stop();
  streaming = null; // a late answer to the old chat is dropped
  setBusy(false);
  history = [];
  session = null;
  chatId = crypto.randomUUID();
  transcript = [];
  extraContext = [];
  includeActive = true;
  document.getElementById("chat-title").textContent = "New Chat";
  renderEmpty();
  renderContext();
  input.focus();
}

function contextPaths() {
  const tab = activeTab();
  const list = includeActive && tab && !tab.virtual ? [tab.path] : [];
  for (const p of extraContext) if (!list.includes(p)) list.push(p);
  return list;
}

function renderContext() {
  const tab = activeTab();
  const chips = [];
  if (includeActive && tab && !tab.virtual) chips.push(chip(tab.path, "__active"));
  for (const p of extraContext) if (p !== tab?.path || !includeActive) chips.push(chip(p, p));
  ctxRow.innerHTML = `<button type="button" class="ctx-chip add" data-act="add-ctx" title="Add context">${icon("AtSign", 12)}${chips.length ? "" : " Add context"}</button>${chips.join("")}`;
}

const chip = (path, key) =>
  `<span class="ctx-chip" title="${esc(path)}">${fileIcon(path, 12)}${esc(basename(path))}<button type="button" class="x" data-act="rm-ctx" data-path="${esc(key)}">${icon("X", 11)}</button></span>`;

function pickContext(anchor) {
  const r = anchor.getBoundingClientRect();
  const files = allFiles().slice(0, 30);
  showMenu(r.left, r.top - 8, [
    ...(activeTab() && !includeActive ? [{ label: `Current file (${basename(activeTab().path)})`, run: () => ((includeActive = true), renderContext()) }, "-"] : []),
    ...files.map((p) => ({ label: p, checked: contextPaths().includes(p), run: () => {
      extraContext.includes(p) ? (extraContext = extraContext.filter((x) => x !== p)) : extraContext.push(p);
      renderContext();
    } })),
  ]);
  positionAbove();
}

/** Claude's spark for Claude models, a terminal for Codex, sparkles for the rest. */
const modelIcon = (id, size) => (/^claude/.test(id) ? icon("Claude", size) : /^codex|^openai/.test(id) ? icon("Terminal", size) : icon("Sparkles", size));

function renderPills() {
  const m = MODES[state.aiMode] ?? MODES.agent;
  el.querySelector('[data-act="mode"]').innerHTML = `${icon(m.icon, 13)}${m.label}${icon("ChevronDown", 12)}`;
  const model = MODELS.find((x) => x.id === state.aiModel);
  el.querySelector('[data-act="model"]').innerHTML = `${model ? modelIcon(model.id, 13) : ""}${esc(model?.label ?? "No model")}${icon("ChevronDown", 12)}`;
  if (!started && CONNECTED) renderEmpty(); // the welcome text names the model
}

function pickMode(anchor) {
  const r = anchor.getBoundingClientRect();
  showMenu(r.left, r.top, Object.entries(MODES).map(([id, m]) => ({
    label: `${m.label}  ·  ${m.hint}`, checked: state.aiMode === id,
    run: () => { state.aiMode = id; saveLayout(); renderPills(); },
  })));
  positionAbove();
}

function pickModel(anchor) {
  if (!MODELS.length) return toast("No models found. See “Connect a model” above.");
  const r = anchor.getBoundingClientRect();
  showMenu(r.left, r.top, MODELS.map((m) => ({
    label: `${m.label}  ·  ${m.note}`, checked: state.aiModel === m.id,
    run: () => { state.aiModel = m.id; saveLayout(); renderPills(); },
  })));
  positionAbove();
}

/** Menus opened from the composer should open upwards. */
function positionAbove() {
  const menu = document.getElementById("menu");
  const anchorTop = parseFloat(menu.style.top);
  const h = menu.getBoundingClientRect().height;
  menu.style.top = `${Math.max(8, anchorTop - h - 6)}px`;
}

/** Put text in the composer (used by the start page's "Ask the agent" box). */
export function prefillAgent(text) {
  if (!input) return;
  if (text) input.value = text;
  autosize();
  setTimeout(() => {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, 50);
}

/** Ask the backend which models are available, and pick one if none is chosen yet. */
async function loadModels() {
  if (state.mode !== "server") MODELS = [];
  else MODELS = await fetch("/api/ai/models").then((r) => (r.ok ? r.json() : []), () => []);
  CONNECTED = MODELS.length > 0;
  if (CONNECTED && !MODELS.some((m) => m.id === state.aiModel)) {
    state.aiModel = MODELS[0].id;
    saveLayout();
  }
  el.querySelector(".composer-note").hidden = CONNECTED;
  if (!started) renderEmpty();
  renderPills();
}

/** The attached files as text for the model. Big files are cut to MAX_LINES. */
async function contextText(paths) {
  const parts = [];
  for (const p of paths) {
    const open = state.tabs.find((t) => t.path === p && !t.binary);
    const text = open ? open.content : await api.readFile(p).catch(() => null);
    if (text === null) continue;
    const lines = text.split("\n");
    const cut = lines.length > MAX_LINES ? `\n… (${lines.length - MAX_LINES} more lines not shown)` : "";
    parts.push(`File: ${p}\n\`\`\`\n${lines.slice(0, MAX_LINES).join("\n")}${cut}\n\`\`\``);
  }
  return parts.join("\n\n");
}

function connect() {
  if (ws && ws.readyState <= 1) return ws;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/agent`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (!streaming) return;
    if (m.type === "session") session = { model: state.aiModel, id: m.id };
    else if (m.type === "approval") showApproval(m);
    else if (m.type === "token") {
      streaming.text += m.d;
      paint();
    } else if (m.type === "done") finish(m.stopped ? "\n\n*Stopped.*" : "");
    else if (m.type === "error") finish("", m.message);
  };
  ws.onclose = () => streaming && finish("", "Lost the connection to the Rift backend.");
  return ws;
}

let painting = false;
function paint() {
  if (painting) return;
  painting = true;
  requestAnimationFrame(() => {
    painting = false;
    if (!streaming) return;
    const stick = body.scrollHeight - body.scrollTop - body.clientHeight < 40; // follow the answer unless you scrolled up
    streaming.el.innerHTML = md(streaming.text) || `<span class="muted">Thinking…</span>`;
    if (stick) body.scrollTop = body.scrollHeight;
  });
}

const md = (text) => DOMPurify.sanitize(marked.parse(text));

// ───────── approvals: Claude Code asks before each edit and command (server/src/agents.js) ─────────
const TITLES = { Edit: "Edit file", Write: "Write file", Bash: "Run command", ExitPlanMode: "Approve plan", NotebookEdit: "Edit notebook", WebFetch: "Fetch web page" };

function showApproval(m) {
  // freeze the text so far; the card goes under it and the answer continues below the card
  const seg = streaming;
  if (!seg) return;
  seg.el.innerHTML = md(seg.text);
  seg.all += seg.text;
  const i = m.input ?? {};
  const lines = (s, kind) => String(s ?? "").split("\n").slice(0, 300).map((l) => `<div class="ap-line ${kind}">${esc(l) || " "}</div>`).join("");
  const view = m.tool === "Edit" ? `<div class="ap-diff">${lines(i.old_string, "del")}${lines(i.new_string, "add")}</div>`
    : m.tool === "Write" ? `<div class="ap-diff">${lines(i.content, "add")}</div>`
    : m.tool === "Bash" ? `<pre class="ap-cmd">${esc(i.command ?? "")}</pre>${i.description ? `<div class="muted">${esc(i.description)}</div>` : ""}`
    : m.tool === "ExitPlanMode" ? `<div class="md">${md(String(i.plan ?? ""))}</div>`
    : `<pre class="ap-cmd">${esc(JSON.stringify(i, null, 2))}</pre>`;
  const target = i.file_path ?? i.notebook_path ?? i.url ?? "";
  const card = document.createElement("div");
  card.className = "approval";
  card.innerHTML = `
    <div class="ap-head">${icon(m.tool === "Bash" ? "Terminal" : m.tool === "ExitPlanMode" ? "ListChecks" : "Pencil", 14)}
      <b>${esc(TITLES[m.tool] ?? `Use ${m.tool}`)}</b>${target ? `<span class="muted" title="${esc(target)}">${esc(basename(target))}</span>` : ""}</div>
    ${view}
    <div class="ap-actions">
      <button class="btn" data-act="deny" data-id="${esc(m.id)}">Deny</button>
      <button class="btn primary" data-act="allow" data-id="${esc(m.id)}">${m.tool === "ExitPlanMode" ? "Approve plan" : "Allow"}</button>
    </div>`;
  const answerEl = document.createElement("div");
  answerEl.className = "md answer";
  seg.el.after(card, answerEl);
  if (!seg.text) seg.el.remove();
  seg.el = answerEl;
  seg.text = "";
  card.querySelector(".btn.primary").focus();
  body.scrollTop = body.scrollHeight;
}

function answer(btn, allow) {
  ws?.send(JSON.stringify({ type: "approve", id: btn.dataset.id, allow }));
  btn.closest(".ap-actions").innerHTML = `<span class="ap-done ${allow ? "ok" : "no"}">${icon(allow ? "Check" : "X", 13)} ${allow ? "Allowed" : "Denied"}</span>`;
}

// ───────── chat history (server/src/chats.js) ─────────
function saveChat() {
  if (state.mode !== "server" || !transcript.length) return;
  fetch(`/api/chats/${chatId}`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: transcript[0].text.slice(0, 80), model: state.aiModel, mode: state.aiMode, session: session?.id ?? null, messages: transcript }),
  }).catch(() => {});
}

async function openHistory(anchor) {
  if (state.mode !== "server") return toast("Chat history needs the Rift backend");
  const chats = await fetch("/api/chats").then((r) => (r.ok ? r.json() : []), () => []);
  if (!chats.length) return toast("No saved chats yet");
  const r = anchor.getBoundingClientRect();
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  showMenu(r.left, r.bottom + 4, chats.map((c) => ({ label: `${c.title}  ·  ${ago(c.updated)}`, checked: c.id === chatId, run: () => loadChat(c.id) })));
}

async function loadChat(id) {
  const c = await fetch(`/api/chats/${id}`).then((r) => (r.ok ? r.json() : null), () => null);
  if (!c) return toast("Couldn't open that chat", true);
  newChat();
  chatId = c.id;
  transcript = c.messages ?? [];
  history = transcript.map((x) => ({ role: x.role, content: x.text }));
  session = c.session ? { model: c.model, id: c.session } : null;
  if (MODELS.some((m) => m.id === c.model)) { state.aiModel = c.model; renderPills(); }
  started = true;
  document.getElementById("chat-title").textContent = c.title.length > 28 ? `${c.title.slice(0, 28)}…` : c.title;
  body.innerHTML = transcript.map((x) => x.role === "user"
    ? youHtml(x.text, x.ctx)
    : `<div class="msg bot"><div class="md answer">${md(x.text)}</div></div>`).join("");
  body.scrollTop = body.scrollHeight;
}

/** Your message: no whitespace in the template, because the text keeps its own line breaks. */
const youHtml = (text, ctx = []) => `<div class="msg you">${ctx.length ? `<div class="ctx">${ctx.map((p) => `<span class="ctx-chip">${fileIcon(p, 12)}${esc(basename(p))}</span>`).join("")}</div>` : ""}<div class="you-text">${esc(text)}</div></div>`;

function finish(suffix, error) {
  const { el: out, text: last, all } = streaming;
  const text = all + last;
  streaming = null;
  if (text) history.push({ role: "assistant", content: text });
  if (text || error) transcript.push({ role: "assistant", text: text + (error ? `\n\n*Error: ${error}*` : "") });
  saveChat();
  if (!out.isConnected) return setBusy(false);
  // only the part after the last approval card is still open; earlier parts are already painted
  out.innerHTML = md(last + suffix) + (error ? `<div class="msg-error">${esc(error)}</div>` : "");
  out.querySelectorAll("pre").forEach((pre) => pre.insertAdjacentHTML("afterbegin", `<button class="copy-btn" data-copy title="Copy">${icon("Copy", 13)}</button>`));
  out.querySelectorAll("a[href]").forEach((a) => ((a.target = "_blank"), (a.rel = "noopener")));
  setBusy(false);
}

function onCopy(e) {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  navigator.clipboard?.writeText(b.parentElement.querySelector("code")?.textContent ?? "").then(() => toast("Copied"), () => toast("Couldn't copy", true));
}

function setBusy(on) {
  sendBtn.classList.toggle("stop", on);
  sendBtn.title = on ? "Stop" : "Send (Enter)";
  sendBtn.innerHTML = icon(on ? "X" : "ArrowUp", 15);
  autosize();
}

function stop() {
  if (streaming) ws?.send(JSON.stringify({ type: "stop" }));
}

async function send() {
  if (streaming) return stop(); // the send button is the stop button while answering
  const text = input.value.trim();
  if (!text) return;
  if (!CONNECTED) return toast("Connect a model first. See “Connect a model” above.");
  if (!started) {
    body.innerHTML = "";
    started = true;
    document.getElementById("chat-title").textContent = text.length > 28 ? `${text.slice(0, 28)}…` : text;
  }
  const ctx = contextPaths();
  body.insertAdjacentHTML("beforeend", youHtml(text, ctx));
  input.value = "";

  const mode = MODES[state.aiMode]?.label ?? "Agent";
  const model = MODELS.find((m) => m.id === state.aiModel);
  body.insertAdjacentHTML("beforeend", `<div class="msg bot"><div class="who">${modelIcon(state.aiModel, 13)} ${esc(mode)} · ${esc(model?.label ?? state.aiModel)}</div><div class="md answer"></div></div>`);
  streaming = { el: body.lastElementChild.querySelector(".answer"), text: "", all: "" };
  transcript.push({ role: "user", text, ctx });
  setBusy(true);
  paint();
  body.scrollTop = body.scrollHeight;

  // files go with the message that mentions them, so later questions in the chat still see them
  const files = await contextText(ctx);
  history.push({ role: "user", content: files ? `${files}\n\n${text}` : text });
  const socket = connect();
  const resume = session?.model === state.aiModel ? session.id : undefined; // a different agent starts fresh
  const go = () => socket.send(JSON.stringify({ type: "chat", model: state.aiModel, mode: state.aiMode, messages: history, session: resume }));
  socket.readyState === 1 ? go() : socket.addEventListener("open", go, { once: true });
}

function autosize() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  sendBtn.disabled = !streaming && !input.value.trim();
}
