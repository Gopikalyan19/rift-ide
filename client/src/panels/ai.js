// Agent panel, modelled on Cursor / Antigravity: chat tab, context chips (@file),
// mode picker (Agent / Ask / Plan) and model picker. Streams answers from the backend over /ws/agent (step 10).
import { marked } from "marked";
import DOMPurify from "dompurify";
import { state, on, emit, activeTab, allFiles } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, showMenu, toast } from "../ui.js";
import { saveLayout } from "../layout.js";
import * as api from "../api.js";
import { openCheckpointDiff } from "./git.js";

const MODES = {
  ask: { label: "Ask", icon: "MessageSquare", hint: "Answers questions, no edits" },
  plan: { label: "Plan", icon: "ListChecks", hint: "Plans first, edits after you approve" },
  agent: { label: "Agent", icon: "Infinity", hint: "Edits and runs commands, asks first" },
  auto: { label: "Auto", icon: "Zap", hint: "Works without asking · Undo is one click" },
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
        <textarea rows="2" placeholder="Ask anything"></textarea>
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
  else if (act === "always") answer(b, true, true);
  else if (act === "cp-diff") openCheckpointDiff(b.dataset.from, b.dataset.to, b.dataset.path);
  else if (act === "cp-undo" || act === "cp-redo") restoreCheckpoint(b);
  else if (act === "retry") loadModels();
  else if (act.startsWith("claude-")) claudeAction(act, b);
  else if (act.startsWith("agy-")) agyAction(act);
  else if (act === "reconnect") reconnect();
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

// Claude Code's sign-in, like the VS Code extension: { installed, loggedIn, method, plan, email, login: { url, error } | null }
let claude = null;
let claudePoll = null;
const isClaude = (id) => /^claude-code:/.test(id);
const PLAN = { pro: "Claude Pro", max: "Claude Max", team: "Claude Team", enterprise: "Claude Enterprise" };

async function loadClaude() {
  claude = await fetch("/api/agent/claude").then((r) => (r.ok ? r.json() : null), () => null);
  return claude;
}

/** Keep asking while the browser sign-in is open; stop once it's done, failed or cancelled. */
function watchLogin() {
  clearInterval(claudePoll);
  claudePoll = setInterval(async () => {
    await loadClaude();
    if (!claude || claude.loggedIn || !claude.login || claude.login.error) clearInterval(claudePoll);
    if (claude?.loggedIn) toast(`Signed in to Claude Code${claude.plan ? ` (${PLAN[claude.plan] ?? claude.plan})` : ""}`);
    if (!started) renderEmpty();
  }, 2000);
}

async function claudeAction(act, b) {
  const post = (url, data) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data ?? {}) });
  if (act === "claude-login") {
    await post("/api/agent/claude/login", { method: b.dataset.method });
    claude = { ...claude, login: { url: null, error: null } };
    renderEmpty();
    watchLogin();
  } else if (act === "claude-code") {
    const field = body.querySelector(".signin-code input");
    if (!field.value.trim()) return field.focus();
    await post("/api/agent/claude/code", { code: field.value });
    field.value = "";
  } else if (act === "claude-cancel") {
    clearInterval(claudePoll);
    await post("/api/agent/claude/cancel");
    await loadClaude();
    renderEmpty();
  } else if (act === "claude-logout") {
    await post("/api/agent/claude/logout");
    await loadClaude();
    renderEmpty();
  }
}

function renderSignIn() {
  const waiting = claude.login && !claude.login.error;
  body.innerHTML = `
    <div class="agent-empty signin">
      <div class="ae-icon">${icon("Claude", 28)}</div>
      <h3>Sign in to Claude Code</h3>
      ${waiting
        ? `<p>Finish signing in in the browser window that just opened. This panel updates by itself.</p>
          ${claude.login.url ? `<p class="signin-url">No window? <a href="${esc(claude.login.url)}" target="_blank" rel="noopener">Open the sign-in page</a></p>` : ""}
          <div class="signin-code"><input placeholder="Code from the browser, if shown" /><button class="btn xs" data-act="claude-code">Submit</button></div>
          <button class="signin-link" data-act="claude-cancel">Cancel</button>`
        : `<p>Use your Claude subscription or an Anthropic Console account. Your login stays with Claude Code; Rift never sees it.</p>
          ${claude.login?.error ? `<p class="signin-error">${esc(claude.login.error)}</p>` : ""}
          <button class="signin-opt" data-act="claude-login" data-method="claudeai"><b>Claude subscription</b><span>Pro, Max, Team or Enterprise</span></button>
          <button class="signin-opt" data-act="claude-login" data-method="console"><b>Anthropic Console</b><span>Pay as you go with API credits</span></button>`}
    </div>`;
}

// ───────── Antigravity sign-in, like its own app: Continue with Google, then Google's account verification ─────────
// status from /api/agent/antigravity: { installed, signedIn, verified, verifyUrl?, message?, login? } (takes a few seconds)
let agy = null;
let agyLoading = false;
let agyPoll = null;
let agyHelp = false;
const isAgy = (id) => /^antigravity:/.test(id);
const ANTIGRAVITY_LOGO = icon("Antigravity", 56);
const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

async function loadAgy() {
  if (agyLoading) return;
  agyLoading = true;
  refreshAgy();
  agy = await fetch("/api/agent/antigravity").then((r) => (r.ok ? r.json() : null), () => null);
  agyLoading = false;
  refreshAgy();
}

function watchAgy() {
  clearInterval(agyPoll);
  agyPoll = setInterval(async () => {
    agy = await fetch("/api/agent/antigravity").then((r) => (r.ok ? r.json() : null), () => null);
    const ready = agy?.signedIn && agy?.verified;
    if (!agy || ready || (!agy.login && !agy.verifyUrl) || agy.login?.error) clearInterval(agyPoll);
    if (ready) toast("Antigravity is ready");
    refreshAgy();
  }, 4000);
}

async function agyAction(act) {
  const post = (url) => fetch(url, { method: "POST" });
  if (act === "agy-login") {
    await post("/api/agent/antigravity/login");
    agy = { ...agy, login: { url: null, error: null } };
    refreshAgy();
    watchAgy();
  } else if (act === "agy-verify") {
    window.open(agy.verifyUrl, "_blank", "noopener");
    agy = { ...agy, checking: true };
    refreshAgy();
    watchAgy();
  } else if (act === "agy-check") {
    await loadAgy();
  } else if (act === "agy-cancel") {
    clearInterval(agyPoll);
    await post("/api/agent/antigravity/cancel");
    await loadAgy();
  } else if (act === "agy-help") {
    agyHelp = !agyHelp;
    refreshAgy();
  }
}

/** Redraw the sign-in: the empty chat, or the card inside a chat where Antigravity asked for verification. */
function refreshAgy() {
  if (!started && isAgy(state.aiModel)) return renderEmpty();
  document.querySelectorAll(".agy-inline").forEach((card) => {
    card.innerHTML = agy?.signedIn && agy?.verified
      ? `<p class="agy-ready">${icon("Check", 14)} Antigravity is ready. Send your message again.</p>`
      : agy ? agySignInHtml() : `<p>Checking your Antigravity account…</p>`;
  });
}

/** Antigravity said it needs sign-in or verification during a chat: the same buttons, right there. */
function showAgyAuth() {
  if (!streaming) return;
  const card = document.createElement("div");
  card.className = "agy-signin agy-inline";
  insertBlock(card);
  agy = null;
  loadAgy();
}

function renderAgySignIn() {
  body.innerHTML = `<div class="agy-signin">${agySignInHtml()}</div>`;
}

function agySignInHtml() {
  const waiting = agy.login && !agy.login.error;
  const needsVerify = agy.signedIn && !agy.verified;
  const help = agyHelp ? `<p class="agy-help">${needsVerify
    ? "Google asks some accounts to confirm their details before they can use Antigravity. Open the link, finish the steps, then come back. You can also sign in with another personal Google account in the Antigravity IDE."
    : "Rift uses the same login as the Antigravity IDE. If the browser doesn't open, open the Antigravity IDE, sign in there, then click Check again."}</p>` : "";
  return `
      <div class="agy-logo">${ANTIGRAVITY_LOGO}</div>
      <h3>Antigravity</h3>
      ${waiting
        ? `<p>Finish signing in with Google in your browser. This panel updates by itself.</p>
           ${agy.login.url ? `<a class="agy-link" href="${esc(agy.login.url)}" target="_blank" rel="noopener">Open the sign-in page</a>` : ""}
           <button class="agy-trouble" data-act="agy-cancel">Cancel</button>`
        : needsVerify
        ? `<p>${agy.checking ? "Finish the steps in your browser. This panel checks again every few seconds." : "Google needs to verify your account before Antigravity can run."}</p>
           <button class="agy-google" data-act="agy-verify">${GOOGLE_G}<span>Verify your account</span></button>
           <button class="agy-trouble" data-act="agy-check">I've verified. Check again</button>
           <button class="agy-trouble" data-act="agy-help">Having trouble signing in?</button>${help}`
        : `${agy.login?.error ? `<p class="signin-error">${esc(agy.login.error)}</p>` : ""}
           <button class="agy-google" data-act="agy-login">${GOOGLE_G}<span>Continue with Google</span></button>
           <button class="agy-trouble" data-act="agy-help">Having trouble signing in?</button>${help}
           ${agyHelp ? `<button class="agy-trouble" data-act="agy-check">Check again</button>` : ""}`}`;
}

function renderEmpty() {
  started = false;
  if (!state.server) {
    body.innerHTML = `
      <div class="agent-empty">
        <div class="ae-icon">${icon("Sparkles", 24)}</div>
        <p>The agent runs on the Rift backend, which isn't answering. Start it with <code>client/start-dev.cmd</code> (or <code>npm run dev</code> in <code>server/</code>), then try again.</p>
        <div class="suggestions"><button class="suggestion" data-act="reconnect">Try again</button></div>
      </div>`;
    return;
  }
  if (CONNECTED && isClaude(state.aiModel) && claude && claude.installed && !claude.loggedIn) return renderSignIn();
  if (CONNECTED && isAgy(state.aiModel)) {
    if (!agy && !agyLoading) loadAgy(); // chosen for the first time: ask the server (a few seconds)
    if (agy?.installed && !(agy.signedIn && agy.verified)) return renderAgySignIn();
  }
  if (!CONNECTED) {
    body.innerHTML = `
      <div class="agent-connect">
        <div class="ac-icon">${icon("Sparkles", 20)}</div>
        <h3>Connect a model</h3>
        ${state.server
          ? `<p>The agent runs on a free model you choose. None was found, so messages can't be sent yet. You can still write a draft below.</p>
        <div class="ac-options">
          <div class="ac-opt"><b>Claude Code</b><span>Your Claude subscription · edits files</span><code>irm https://claude.ai/install.ps1 | iex</code><code>claude auth login</code></div>
          <div class="ac-opt"><b>Antigravity</b><span>Your Google account · Gemini · edits files</span><code>Install the Antigravity IDE and sign in</code></div>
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
  const agent = /^(claude-code|codex|antigravity):/.test(state.aiModel);
  body.innerHTML = `
    <div class="agent-empty">
      <div class="ae-icon">${modelIcon(state.aiModel, 28)}</div>
      <p>${agent
        ? `${esc(model?.label ?? "")} can read your workspace, edit files and run commands. ${state.aiMode === "auto" ? "Auto mode: no questions, Undo is one click." : state.aiMode === "agent" ? "It asks before every change." : "This mode doesn't change files."}`
        : `${esc(model?.label ?? "This model")} can read your workspace${state.aiMode === "agent" || state.aiMode === "auto" ? ` and edit files. ${state.aiMode === "auto" ? "Auto mode: no questions, Undo is one click." : "It asks before every change."}` : ". This mode doesn't change files."}`}</p>
      <div class="suggestions">
        <button class="suggestion" data-act="suggest" data-text="Explain what this file does">Explain this file</button>
        <button class="suggestion" data-act="suggest" data-text="Find bugs in this file and suggest fixes">Find bugs and suggest fixes</button>
        <button class="suggestion" data-act="suggest" data-text="Write a README for this project">Write a README</button>
      </div>
      ${state.mode === "local" ? `<p class="ae-note">The agent works in the Rift workspace (${esc(state.serverRoot)}), not in the folder you opened.</p>` : ""}
      ${isClaude(state.aiModel) && claude?.loggedIn ? `<div class="ae-account">${esc(claude.method === "console" ? "Anthropic Console" : PLAN[claude.plan] ?? "Claude")}${claude.email ? ` · ${esc(claude.email)}` : ""} · <button class="signin-link" data-act="claude-logout">Sign out</button></div>` : ""}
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
  allowTools = new Set();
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
const modelIcon = (id, size) => (/^claude/.test(id) ? icon("Claude", size) : /^antigravity:/.test(id) ? icon("Antigravity", size) : /^gemini:/.test(id) ? icon("Gemini", size) : /^codex|^openai/.test(id) ? icon("Terminal", size) : icon("Sparkles", size));

function renderPills() {
  const m = MODES[state.aiMode] ?? MODES.agent;
  el.querySelector('[data-act="mode"]').innerHTML = `${icon(m.icon, 13)}${m.label}${state.aiAutoCommit ? `<span class="pill-tag" title="Auto-commit is on">${icon("GitBranch", 11)}</span>` : ""}${icon("ChevronDown", 12)}`;
  const model = MODELS.find((x) => x.id === state.aiModel);
  el.querySelector('[data-act="model"]').innerHTML = `${model ? modelIcon(model.id, 13) : ""}${esc(model?.label ?? "No model")}${icon("ChevronDown", 12)}`;
  if (!started && CONNECTED) renderEmpty(); // the welcome text names the model
}

/** A popover above a composer button (the mode and model pickers). */
function openPopover(anchor, width, html) {
  closePicker();
  picker = document.createElement("div");
  picker.className = "model-picker";
  picker.innerHTML = html;
  document.body.appendChild(picker);
  const r = anchor.getBoundingClientRect();
  const w = Math.min(width, innerWidth - 16);
  picker.style.width = `${w}px`;
  picker.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  picker.style.bottom = `${innerHeight - r.top + 6}px`;
  picker.style.maxHeight = `${Math.max(200, r.top - 16)}px`;
  picker.dataset.for = anchor.dataset.act;
  picker.addEventListener("keydown", (e) => {
    const items = [...picker.querySelectorAll(".mp-item, .mp-more")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { closePicker(); anchor.focus(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(i + 1, items.length - 1)) : i <= 0 ? -1 : i - 1;
      (next < 0 ? picker.querySelector("input") ?? items[0] : items[next])?.focus();
    }
  });
  document.addEventListener("pointerdown", outside, true);
  return picker;
}

function pickMode(anchor) {
  if (picker?.dataset.for === "mode") return closePicker();
  const pop = openPopover(anchor, 300, `<div class="mp-list" role="listbox">
    ${Object.entries(MODES).map(([id, m]) => `<button class="mp-item tall${state.aiMode === id ? " on" : ""}" data-mode="${id}" role="option" aria-selected="${state.aiMode === id}">
      ${icon(m.icon, 15)}<span class="mp-name"><b>${esc(m.label)}</b><small>${esc(m.hint)}</small></span>${state.aiMode === id ? icon("Check", 14) : ""}</button>`).join("")}
    <div class="mp-sep"></div>
    <button class="mp-item tall" data-toggle="autocommit" role="switch" aria-checked="${!!state.aiAutoCommit}">
      ${icon("GitBranch", 15)}<span class="mp-name"><b>Auto-commit</b><small>Commit changes after each answer</small></span><span class="switch${state.aiAutoCommit ? " on" : ""}"></span></button>
  </div>`);
  pop.addEventListener("click", (e) => {
    const b = e.target.closest(".mp-item");
    if (!b) return;
    if (b.dataset.mode) {
      state.aiMode = b.dataset.mode;
      saveLayout(); renderPills(); closePicker(); input.focus();
    } else {
      state.aiAutoCommit = !state.aiAutoCommit;
      saveLayout(); renderPills();
      b.setAttribute("aria-checked", String(state.aiAutoCommit));
      b.querySelector(".switch").classList.toggle("on", state.aiAutoCommit);
    }
  });
  (pop.querySelector(".mp-item.on") ?? pop.querySelector(".mp-item")).focus();
}

// ───────── model picker: search, grouped by provider, the first few of each shown ─────────
const PER_GROUP = 5;
/** "gemini-2.5-flash-lite" → "Gemini 2.5 Flash Lite"; names that already have capitals or spaces stay as they are. */
const prettyName = (s) => (/[A-Z ]/.test(s) ? s : s.replace(/^models\//, "").split(/[-_]/).map((w) => (/^\d/.test(w) || w.length < 3 && w !== "pro" ? w : w[0].toUpperCase() + w.slice(1))).join(" ").replace(/ (\d) (\d)\b/g, " $1.$2"));
const groupOf = (m) => (/^(claude-code|codex|antigravity):/.test(m.id) ? { key: "agents", title: "Agents", sub: "edit files with your own login" } : { key: m.note.split(" · ")[0], title: m.note.split(" · ")[0], sub: m.note.split(" · ").slice(1).join(" · ") });
let picker = null;

function closePicker() {
  picker?.remove();
  picker = null;
  document.removeEventListener("pointerdown", outside, true);
}
// a click on the button that opened it is handled by that button (it toggles)
const outside = (e) => !picker?.contains(e.target) && !e.target.closest(`[data-act="${picker?.dataset.for}"]`) && closePicker();

function pickModel(anchor) {
  if (picker?.dataset.for === "model") return closePicker();
  if (!MODELS.length) return toast("No models found. See “Connect a model” above.");
  const open = new Set(); // groups showing all their models
  openPopover(anchor, 320, `<div class="mp-search">${icon("Search", 13)}<input placeholder="Search models" spellcheck="false" aria-label="Search models"></div><div class="mp-list" role="listbox"></div>`);
  const q = picker.querySelector("input"), list = picker.querySelector(".mp-list");

  const render = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const groups = new Map();
    for (const m of MODELS) {
      const hay = `${m.id} ${prettyName(m.label)} ${m.note}`.toLowerCase();
      if (words.some((w) => !hay.includes(w))) continue;
      const g = groupOf(m);
      if (!groups.has(g.key)) groups.set(g.key, { ...g, items: [] });
      groups.get(g.key).items.push(m);
    }
    list.innerHTML = [...groups.values()].map((g) => {
      // keep the chosen model visible even when the group is folded
      const all = words.length || open.has(g.key) || g.items.length <= PER_GROUP + 1;
      const shown = all ? g.items : g.items.filter((m, i) => i < PER_GROUP || m.id === state.aiModel);
      return `<div class="mp-group">${esc(g.title)}${g.sub ? `<span>${esc(g.sub)}</span>` : ""}</div>
        ${shown.map((m) => `<button class="mp-item${m.id === state.aiModel ? " on" : ""}" data-id="${esc(m.id)}" role="option" aria-selected="${m.id === state.aiModel}" title="${esc(m.id)}">
          ${modelIcon(m.id, 14)}<span class="mp-name">${esc(prettyName(m.label))}</span>${m.id === state.aiModel ? icon("Check", 14) : ""}</button>`).join("")}
        ${all ? "" : `<button class="mp-more" data-group="${esc(g.key)}">Show ${g.items.length - shown.length} more</button>`}`;
    }).join("") || `<div class="mp-empty">No models match “${esc(q.value)}”</div>`;
  };

  const choose = (id) => { state.aiModel = id; saveLayout(); renderPills(); closePicker(); input.focus(); };
  list.addEventListener("click", (e) => {
    const more = e.target.closest(".mp-more");
    if (more) { open.add(more.dataset.group); render(); return; }
    const item = e.target.closest(".mp-item");
    if (item) choose(item.dataset.id);
  });
  q.addEventListener("input", render);
  q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    list.querySelector(".mp-item")?.click();
  });
  render();
  list.querySelector(".mp-item.on")?.scrollIntoView({ block: "nearest" });
  q.focus();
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
/** "Try again" when the backend was down: once it answers, reload so files, terminal and agent all use it. */
async function reconnect() {
  const r = await fetch("/api/info", { signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (r?.ok && (r.headers.get("content-type") ?? "").includes("json")) location.reload();
  else toast("The backend still isn't answering", true);
}

async function loadModels() {
  if (!state.server) MODELS = [];
  else MODELS = await fetch("/api/ai/models").then((r) => (r.ok ? r.json() : []), () => []);
  CONNECTED = MODELS.length > 0;
  if (MODELS.some((m) => isClaude(m.id))) await loadClaude();
  if (MODELS.some((m) => isAgy(m.id)) && isAgy(state.aiModel)) loadAgy(); // slow, so not awaited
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
    else if (m.type === "tool") showTool(m);
    else if (m.type === "auth" && m.agent === "antigravity") showAgyAuth();
    else if (m.type === "changes") streaming.changes = { from: m.from, to: m.to, files: m.files };
    else if (m.type === "commit" && streaming.changes) streaming.changes.commit = m.hash ? { hash: m.hash } : { error: m.error };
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
const TITLES = { Edit: "Edit file", Write: "Write file", Delete: "Delete file", Bash: "Run command", ExitPlanMode: "Approve plan", NotebookEdit: "Edit notebook", WebFetch: "Fetch web page" };

/** Freeze the text so far, put `node` under it, and continue the answer below. `saved`: its HTML for the history. */
function insertBlock(node, saved = "") {
  const seg = streaming;
  seg.el.innerHTML = md(seg.text);
  seg.all += seg.text + (saved ? `\n\n${saved}\n\n` : "");
  const answerEl = document.createElement("div");
  answerEl.className = "md answer";
  seg.el.after(node, answerEl);
  if (!seg.text) seg.el.remove();
  seg.el = answerEl;
  seg.text = "";
  const stick = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  if (stick) body.scrollTop = body.scrollHeight;
}

// one line per step the agent takes, like Claude Code in a terminal: ● Edit page.html
const shortPath = (d) => (/^([a-z]:)?[\\/]/i.test(d) ? d.split(/[\\/]/).slice(-2).join("/") : d);
function showTool(m) {
  if (!streaming) return;
  const html = `<div class="tool-line"><span class="dot"></span><b>${esc(m.name)}</b><span class="tl-detail">${esc(shortPath(m.detail ?? ""))}</span></div>`;
  const t = document.createElement("template");
  t.innerHTML = html;
  insertBlock(t.content.firstChild, html);
}

function showApproval(m) {
  if (!streaming) return;
  const i = m.input ?? {};
  const lines = (s, kind) => String(s ?? "").split("\n").slice(0, 300).map((l) => `<div class="ap-line ${kind}">${esc(l) || " "}</div>`).join("");
  const view = m.tool === "Edit" ? `<div class="ap-diff">${lines(i.old_string, "del")}${lines(i.new_string, "add")}</div>`
    : m.tool === "Write" ? `<div class="ap-diff">${lines(i.content, "add")}</div>`
    : m.tool === "Delete" ? `<div class="muted">${esc(i.file_path ?? "")} will be deleted. Undo puts it back.</div>`
    : m.tool === "Bash" ? `<pre class="ap-cmd">${esc(i.command ?? "")}</pre>${i.description ? `<div class="muted">${esc(i.description)}</div>` : ""}`
    : m.tool === "ExitPlanMode" ? `<div class="md">${md(String(i.plan ?? ""))}</div>`
    : `<pre class="ap-cmd">${esc(JSON.stringify(i, null, 2))}</pre>`;
  const target = i.file_path ?? i.notebook_path ?? i.url ?? "";
  const card = document.createElement("div");
  card.className = "approval";
  card.innerHTML = `
    <div class="ap-head">${icon(m.tool === "Bash" ? "Terminal" : m.tool === "ExitPlanMode" ? "ListChecks" : m.tool === "Delete" ? "Trash" : "Pencil", 14)}
      <b>${esc(m.tool === "Write" && i.replaces ? "Replace file" : TITLES[m.tool] ?? `Use ${m.tool}`)}</b>${target ? `<span class="muted" title="${esc(target)}">${esc(basename(target))}</span>` : ""}</div>
    ${view}
    <div class="ap-actions">
      <button class="btn" data-act="deny" data-id="${esc(m.id)}">Deny</button>
      ${m.tool === "ExitPlanMode" ? "" : `<button class="btn" data-act="always" data-id="${esc(m.id)}" data-tool="${esc(m.tool)}" title="Don't ask again about ${esc(m.tool)} in this chat">Always allow</button>`}
      <button class="btn primary" data-act="allow" data-id="${esc(m.id)}">${m.tool === "ExitPlanMode" ? "Approve plan" : "Allow"}</button>
    </div>`;
  insertBlock(card);
  card.querySelector(".btn.primary").focus();
  body.scrollTop = body.scrollHeight;
}

let allowTools = new Set(); // "Always allow" in this chat: sent with every message, so the agent stops asking

function answer(btn, allow, always = false) {
  if (always) {
    allowTools.add(btn.dataset.tool);
    ws?.send(JSON.stringify({ type: "always", tool: btn.dataset.tool }));
  }
  ws?.send(JSON.stringify({ type: "approve", id: btn.dataset.id, allow }));
  const label = always ? `Always allowed in this chat` : allow ? "Allowed" : "Denied";
  btn.closest(".ap-actions").innerHTML = `<span class="ap-done ${allow ? "ok" : "no"}">${icon(allow ? "Check" : "X", 13)} ${label}</span>`;
}

// ───────── chat history (server/src/chats.js) ─────────
function saveChat() {
  if (!state.server || !transcript.length) return;
  fetch(`/api/chats/${chatId}`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: transcript[0].text.slice(0, 80), model: state.aiModel, mode: state.aiMode, session: session?.id ?? null, messages: transcript }),
  }).catch(() => {});
}

async function openHistory(anchor) {
  if (!state.server) return toast("Chat history needs the Rift backend");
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
    : `<div class="msg bot"><div class="md answer">${md(x.text)}</div>${x.changes ? changesHtml(x.changes, x.changes.undone) : ""}</div>`).join("");
  body.scrollTop = body.scrollHeight;
}

/** Your message: no whitespace in the template, because the text keeps its own line breaks. */
const youHtml = (text, ctx = []) => `<div class="msg you">${ctx.length ? `<div class="ctx">${ctx.map((p) => `<span class="ctx-chip">${fileIcon(p, 12)}${esc(basename(p))}</span>`).join("")}</div>` : ""}<div class="you-text">${esc(text)}</div></div>`;

// ───────── what the agent changed: list, diffs, undo (server/src/checkpoints.js) ─────────
function changesHtml(c, undone = false) {
  const add = c.files.reduce((n, f) => n + f.add, 0), del = c.files.reduce((n, f) => n + f.del, 0);
  const tag = { A: "added", D: "deleted" };
  const folder = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  return `<div class="changes" data-from="${c.from}" data-to="${c.to}">
    <div class="ch-head">${icon("GitBranch", 13)}<b>${c.files.length} file${c.files.length === 1 ? "" : "s"} changed</b>
      <span class="ch-add">+${add}</span><span class="ch-del">−${del}</span>
      ${undone
        ? `<button class="btn xs" data-act="cp-redo" title="Put the agent's changes back">${icon("Redo2", 13)} Redo</button>`
        : `<button class="btn xs" data-act="cp-undo" title="Put these files back as they were before this answer">${icon("Undo2", 13)} Undo</button>`}
    </div>
    ${c.commit?.hash ? `<div class="ch-commit">${icon("Check", 12)} Committed <code>${esc(c.commit.hash)}</code>${undone ? " · Undo changed the files, not the commit" : ""}</div>` : ""}
    ${c.commit?.error ? `<div class="ch-commit no" title="${esc(c.commit.error)}">${icon("X", 12)} Not committed: ${esc(c.commit.error)}</div>` : ""}
    ${c.files.map((f) => `<button class="ch-file" data-act="cp-diff" data-from="${c.from}" data-to="${c.to}" data-path="${esc(f.path)}" title="Show the diff">
      ${fileIcon(f.path, 14)}<span class="ch-name${f.status === "D" ? " gone" : ""}">${esc(basename(f.path))}</span><span class="tree-desc">${esc([folder(f.path), tag[f.status]].filter(Boolean).join(" · "))}</span>
      <span class="ch-n"><span class="ch-add">+${f.add}</span> <span class="ch-del">−${f.del}</span></span></button>`).join("")}
  </div>`;
}

async function restoreCheckpoint(btn) {
  const box = btn.closest(".changes");
  const entry = transcript.find((x) => x.changes?.from === box.dataset.from);
  const redo = btn.dataset.act === "cp-redo";
  const to = redo ? entry?.changes.redo : box.dataset.from;
  if (!to) return toast("Nothing to redo", true);
  btn.disabled = true;
  try {
    const res = await fetch("/api/checkpoints/restore", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    const c = entry?.changes ?? { from: box.dataset.from, to: box.dataset.to, files: [] };
    c.undone = !redo;
    if (!redo) c.redo = data.undo; // the state just replaced, to put it back
    saveChat();
    box.outerHTML = changesHtml(c, c.undone);
    toast(redo ? "Changes put back" : "Changes undone");
  } catch (e) {
    btn.disabled = false;
    toast(`Couldn't ${redo ? "redo" : "undo"}: ${e.message}`, true);
  }
}

function finish(suffix, error) {
  const { el: out, text: last, all, changes } = streaming;
  const text = all + last;
  streaming = null;
  if (text) history.push({ role: "assistant", content: text });
  if (text || error || changes) transcript.push({ role: "assistant", text: text + (error ? `\n\n*Error: ${error}*` : ""), ...(changes && { changes }) });
  if (changes) out.closest(".msg")?.insertAdjacentHTML("beforeend", changesHtml(changes));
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
  state.aiBusy = on;
  emit("agent-busy"); // the phone's bottom bar shows a dot on Agent while it works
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
  body.insertAdjacentHTML("beforeend", `<div class="msg bot" title="${esc(mode)} · ${esc(model?.label ?? state.aiModel)}"><div class="md answer"></div></div>`);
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
  const go = () => socket.send(JSON.stringify({
    type: "chat", model: state.aiModel, mode: state.aiMode, messages: history, session: resume,
    allowTools: [...allowTools], autoCommit: !!state.aiAutoCommit,
  }));
  socket.readyState === 1 ? go() : socket.addEventListener("open", go, { once: true });
}

function autosize() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  sendBtn.disabled = !streaming && !input.value.trim();
}
