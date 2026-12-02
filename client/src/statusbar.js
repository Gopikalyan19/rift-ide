// VS Code-style status bar: connection · branch · problems | cursor · indentation · encoding · language · auto save.
import { state, on, activeTab, isDirty } from "./store.js";
import { icon, languageName } from "./icons.js";
import { esc } from "./ui.js";
import { live } from "./liveServer.js";
import { runState } from "./run.js";
import { git } from "./panels/git.js";

let root;

export function initStatusbar(el) {
  root = el;
  for (const ev of ["mode", "tabs", "active", "cursor", "settings", "problems", "workspace", "live", "run", "git"]) on(ev, render);
  render();
}

/** Left-most status item: which workspace you're in. Click: open a folder (or close it). */
function remote() {
  const m = state.mode;
  const [ic, label, title, cmd] =
    m === "server" ? ["Monitor", "Server", "Connected to the Rift backend", "palette.commands"]
    : m === "local" ? ["FolderOpen", esc(state.workspaceName), "Folder on this device. Click to close it", "file.closeFolder"]
    : ["Zap", "Demo", "Demo workspace: files are stored in this browser. Click to open a folder", "file.openFolder"];
  return `<button class="item remote" data-command="${cmd}" title="${title}">${icon(ic, 13)} ${label}</button>`;
}

function render() {
  const tab = activeTab();
  const unsaved = state.tabs.filter(isDirty).length;
  const errors = state.problems.filter((p) => p.severity === "error").length;
  const warnings = state.problems.length - errors;
  const { line, col, selected } = state.cursor;

  root.innerHTML = `
    ${remote()}
    ${git.repo ? `<button class="item" data-command="view.scm" title="Source Control: ${git.files.length} change${git.files.length === 1 ? "" : "s"}">${icon("GitBranch", 13)} ${esc(git.branch ?? "")}${git.files.length ? "*" : ""}</button>` : ""}
    <button class="item" data-command="view.problems" title="Problems">
      ${icon("CircleX", 13)} ${errors} ${icon("Warning", 13)} ${warnings}
    </button>
    ${unsaved ? `<button class="item" data-command="file.saveAll" title="Save All">${icon("Save", 13)} ${unsaved} unsaved</button>` : ""}
    ${state.mode === "server"
      ? runState.running
        ? `<button class="item live-on" data-command="run.stop" title="Stop ${esc(runState.command)} (Shift+F5)">${icon("X", 13)} Stop${runState.port ? ` :${runState.port}` : ""}</button>`
        : `<button class="item" data-command="run.start" title="Run your app (Ctrl+F5)">${icon("Play", 13)} Run</button>`
      : ""}
    <span class="spacer"></span>
    ${tab && !tab.virtual ? `
      <button class="item" data-command="go.line" title="Go to Line">Ln ${line}, Col ${col}${selected ? ` (${selected} selected)` : ""}</button>
      <span class="item">Spaces: 2</span>
      <span class="item">UTF-8</span>
      <span class="item">LF</span>
      <span class="item">${icon("Braces", 13)} ${esc(languageName(tab.path))}</span>` : ""}
    ${live.supported
      ? live.enabled
        ? `<button class="item live-on" data-command="live.open" title="Live Server is running. Click to open your site in the browser">${icon("Radio", 13)} Live</button>`
        : `<button class="item" data-command="live.start" title="Start Live Server and open your site">${icon("Radio", 13)} Go Live</button>`
      : ""}
    <button class="item" data-command="settings.autoSave" title="Toggle Auto Save">${state.autoSave ? icon("Check", 13) : ""}Auto Save</button>
    <button class="item" data-command="view.output" title="Notifications">${icon("Bell", 13)}</button>`;
}
