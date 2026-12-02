// Agent panel, modelled on Cursor / Antigravity: chat tab, context chips (@file),
// mode picker (Agent / Ask / Plan) and model picker. Gets connected to a real model in step 10.
import { state, on, activeTab, allFiles } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, showMenu, toast } from "../ui.js";
import { saveLayout } from "../layout.js";

const MODES = {
  agent: { label: "Agent", icon: "Infinity", hint: "Plans, edits files and runs commands" },
  ask: { label: "Ask", icon: "MessageSquare", hint: "Answers questions, no edits" },
  plan: { label: "Plan", icon: "ListChecks", hint: "Writes a step-by-step plan first" },
};
const MODELS = [
  { id: "qwen2.5-coder:7b", label: "qwen2.5-coder 7B", note: "Ollama · local" },
  { id: "qwen2.5-coder:1.5b", label: "qwen2.5-coder 1.5B", note: "Ollama · local, fast" },
  { id: "gemini-flash", label: "Gemini Flash", note: "Google AI Studio · free tier" },
];

let el, body, input, sendBtn, ctxRow;
let extraContext = []; // paths added with @
let includeActive = true; // the current file is attached by default
let started = false;

export function initAI(root) {
  el = root;
  el.innerHTML = `
    <div class="agent-head">
      <div class="agent-tab">${icon("MessageSquare", 13)}<span id="chat-title">New Chat</span></div>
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
  renderEmpty();
  renderContext();
  renderPills();
}

function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "new") newChat();
  else if (act === "history") toast("Chat history arrives with the AI backend (step 10)");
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

// No model is connected until the backend exists (build guide, step 10). Instead of a chat that
// answers "not connected", the panel says so up front and shows how to connect one.
const CONNECTED = false;
const GUIDE = "https://github.com/Gopikalyan19/rift-ide/blob/main/docs/05-build-guide.md#step-10-ai-chat";

function renderEmpty() {
  started = false;
  if (!CONNECTED) {
    body.innerHTML = `
      <div class="agent-connect">
        <div class="ac-icon">${icon("Sparkles", 20)}</div>
        <h3>Connect a model</h3>
        <p>The agent runs on a free model you choose. Nothing is connected yet, so messages can't be sent. You can still write a draft below.</p>
        <div class="ac-options">
          <div class="ac-opt"><b>Ollama</b><span>Local · private · free</span><code>ollama pull qwen2.5-coder:7b</code></div>
          <div class="ac-opt"><b>Gemini</b><span>Free tier · fast</span><code>Key from aistudio.google.com</code></div>
        </div>
        <a class="btn primary" href="${GUIDE}" target="_blank" rel="noopener">${icon("ExternalLink", 13)} Open the setup guide</a>
        <h4>Ideas for when it's connected</h4>
        <button class="suggestion" data-act="suggest" data-text="Explain what this file does">${icon("Sparkles", 15)}Explain this file</button>
        <button class="suggestion" data-act="suggest" data-text="Find bugs in this file and suggest fixes">${icon("Bug", 15)}Find bugs and suggest fixes</button>
        <button class="suggestion" data-act="suggest" data-text="Add a dark mode toggle to index.html">${icon("Zap", 15)}Add a dark mode toggle</button>
      </div>`;
    return;
  }
  body.innerHTML = `
    <div class="agent-empty">
      <h3>What should we build?</h3>
      <p>The agent reads your workspace, edits files and runs commands. You review every change before it's saved.</p>
      <button class="suggestion" data-act="suggest" data-text="Explain what this file does">${icon("Sparkles", 15)}Explain this file</button>
      <button class="suggestion" data-act="suggest" data-text="Find bugs in this file and suggest fixes">${icon("Bug", 15)}Find bugs and suggest fixes</button>
      <button class="suggestion" data-act="suggest" data-text="Add a dark mode toggle to index.html">${icon("Zap", 15)}Add a dark mode toggle</button>
      <button class="suggestion" data-act="suggest" data-text="Write a README for this project">${icon("FileText", 15)}Write a README</button>
    </div>`;
}

function newChat() {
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

function renderPills() {
  const m = MODES[state.aiMode] ?? MODES.agent;
  el.querySelector('[data-act="mode"]').innerHTML = `${icon(m.icon, 13)}${m.label}${icon("ChevronDown", 12)}`;
  const model = MODELS.find((x) => x.id === state.aiModel) ?? MODELS[0];
  el.querySelector('[data-act="model"]').innerHTML = `${esc(model.label)}${icon("ChevronDown", 12)}`;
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

function autosize() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  sendBtn.disabled = !input.value.trim();
}

function send() {
  const text = input.value.trim();
  if (!text) return;
  if (!CONNECTED) return toast("Connect a model first. See “Open the setup guide” above.");
  if (!started) {
    body.innerHTML = "";
    started = true;
    document.getElementById("chat-title").textContent = text.length > 28 ? `${text.slice(0, 28)}…` : text;
  }
  const ctx = contextPaths();
  body.insertAdjacentHTML("beforeend", `
    <div class="msg you">
      ${ctx.length ? `<div class="ctx">${ctx.map((p) => `<span class="ctx-chip">${fileIcon(p, 12)}${esc(basename(p))}</span>`).join("")}</div>` : ""}
      ${esc(text)}
    </div>`);
  input.value = "";
  autosize();
  body.scrollTop = body.scrollHeight;

  const mode = MODES[state.aiMode]?.label ?? "Agent";
  setTimeout(() => {
    body.insertAdjacentHTML("beforeend", `
      <div class="msg bot"><div class="who">${icon("Sparkles", 13)} ${esc(mode)} · ${esc(state.aiModel)}</div>No model is connected yet, so I can't answer.

In step 10 you'll run a free local model with Ollama (or use a free Gemini key), and this panel will stream real answers. In step 11 Agent mode will edit files, with a diff for you to review.</div>`);
    body.scrollTop = body.scrollHeight;
  }, 400);
}
