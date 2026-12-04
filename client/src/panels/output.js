// Bottom panel views: OUTPUT (a log of what the IDE did) and PROBLEMS (JSON syntax errors for now).
import { state, on, emit } from "../store.js";
import { isEnabled } from "../extensions.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, dirname, debounce } from "../ui.js";
import { openFile } from "../files.js";
import { lspProblems, lspCovers } from "../lsp.js";

let outputEl, problemsEl;
const lines = [];

export function initOutput(outEl, probEl) {
  outputEl = outEl;
  problemsEl = probEl;

  on("log", ({ msg, isError }) => log(msg, isError));
  on("saved", (path) => log(`Saved ${path}`));
  on("mode", () => log(
    state.mode === "server" ? "Connected to the Rift backend."
    : state.mode === "local" ? `Opened folder "${state.workspaceName}". Changes are saved to your device.`
    : "Demo workspace: files are stored in this browser."
  ));

  const check = debounce(checkProblems, 400);
  on("content", check);
  on("tabs", check);
  on("tree", check);
  on("extensions", check);
  on("lsp-diagnostics", check);

  problemsEl.addEventListener("click", (e) => {
    const row = e.target.closest("[data-path]");
    if (row) openFile(row.dataset.path, Number(row.dataset.line) || undefined);
  });
  renderProblems();
}

export function log(msg, isError = false) {
  const t = new Date().toLocaleTimeString([], { hour12: false });
  lines.push({ t, msg, isError });
  if (lines.length > 500) lines.shift();
  outputEl?.insertAdjacentHTML("beforeend", `<div class="output-line${isError ? " err" : ""}"><span class="t">[${t}]</span> ${esc(msg)}</div>`);
  if (outputEl) outputEl.scrollTop = outputEl.scrollHeight;
}

export function clearOutput() {
  lines.length = 0;
  outputEl.innerHTML = "";
}

/** Problems: language-server errors (lsp.js), plus a quick JSON check for files no server covers (demo / folder mode). */
function checkProblems() {
  const problems = [];
  for (const tab of state.tabs) {
    if (!isEnabled("lang-json")) break; // JSON extension disabled: no checking
    if (!/\.json$/i.test(tab.path) || !tab.content.trim() || lspCovers(tab.path)) continue;
    try {
      JSON.parse(tab.content);
    } catch (e) {
      const pos = /position (\d+)/.exec(e.message)?.[1];
      const line = pos ? tab.content.slice(0, Number(pos)).split("\n").length : undefined;
      problems.push({ path: tab.path, line, severity: "error", message: e.message.replace(/^JSON\.parse: /, "") });
    }
  }
  state.problems = [...problems, ...lspProblems()];
  emit("problems");
  renderProblems();
}

function renderProblems() {
  const count = state.problems.length;
  document.getElementById("problems-badge").textContent = count ? String(count) : "";
  if (!count) {
    problemsEl.innerHTML = `<div class="panel-empty">No problems have been detected in the workspace.</div>`;
    return;
  }
  const byFile = new Map();
  for (const p of state.problems) byFile.has(p.path) ? byFile.get(p.path).push(p) : byFile.set(p.path, [p]);
  problemsEl.innerHTML = [...byFile]
    .map(([path, list]) => `
      <button class="problem" data-path="${esc(path)}">${icon("ChevronDown", 14)}${fileIcon(path, 15)}
        <span>${esc(basename(path))}</span><span class="loc">${esc(dirname(path))}</span><span class="badge">${list.length}</span></button>
      ${list.map((p) => `
        <button class="problem" style="padding-left:44px" data-path="${esc(path)}" data-line="${p.line ?? ""}">
          ${p.severity === "warning" ? icon("Warning", 14, "var(--warn)") : p.severity === "info" ? icon("Info", 14, "var(--accent-fg)") : icon("CircleX", 14, "var(--danger)")}<span>${esc(p.message)}</span>${p.source ? `<span class="loc">${esc(p.source)}</span>` : ""}${p.line ? `<span class="loc">[Ln ${p.line}${p.col ? `, Col ${p.col}` : ""}]</span>` : ""}
        </button>`).join("")}`)
    .join("");
}
