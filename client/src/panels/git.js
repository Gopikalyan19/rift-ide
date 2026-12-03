// Source Control (build guide step 9): changes, diffs, stage, commit, branches and recent commits.
// Push and pull need your GitHub login, so for now they're done in the terminal (git push / git pull).
import { state, on, emit } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, dirname, toast, debounce } from "../ui.js";
import { openVirtual, registerVirtual } from "../files.js";
import { registerPage } from "./editor.js";
import { ask } from "../dialog.js";

const PREFIX = "git-diff:";
export const git = { repo: false, branch: null, files: [] }; // read by the status bar

let root;
let soon; // what to show when there's no backend
let busy = false;

async function http(url, body) {
  const res = await fetch(`/api/git/${url}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}

export function initGit(el, soonHtml) {
  root = el;
  soon = soonHtml;
  const refresh = debounce(load, 300);
  for (const ev of ["mode", "tree", "saved", "reloaded"]) on(ev, refresh); // tree: the watcher saw files change
  on("layout", () => state.sidebarView === "scm" && refresh());
  root.addEventListener("click", onClick);
  root.addEventListener("change", onBranch);
  root.addEventListener("keydown", (e) => {
    if (e.target.matches("textarea") && e.key === "Enter" && (e.ctrlKey || e.metaKey)) commit();
  });
  load();
}

async function load() {
  if (state.mode !== "server") {
    Object.assign(git, { repo: false, branch: null, files: [] }); // no stale colours in a local folder
    root.innerHTML = soon();
    return emit("git");
  }
  try {
    const s = await http("status");
    Object.assign(git, { repo: s.repo, branch: s.branch ?? null, files: s.files ?? [] });
    const [branches, log] = s.repo ? await Promise.all([http("branches"), http("log")]) : [[], []];
    render(branches, log);
  } catch (e) {
    root.innerHTML = `<div class="tree-empty">Git isn't available: ${esc(e.message)}</div>`;
  }
  emit("git");
}

/** For the explorer: a file's change ({ code, label, color }) or null. Unstaged edits win over staged ones. */
export function changeOf(path) {
  const f = git.files.find((x) => x.path === path);
  if (!f) return null;
  const code = f.worktree === "?" ? "?" : f.worktree !== " " ? f.worktree : f.index;
  return { code: code === "?" ? "U" : code, label: LABEL[code] ?? code, color: COLOR[code] ?? "var(--text-2)" };
}

/** For the explorer: the colour of the most important change inside a folder, or null. */
export function folderChange(dir) {
  const inside = git.files.filter((f) => f.path.startsWith(dir + "/")).map((f) => changeOf(f.path));
  return (inside.find((c) => c.code === "U" && c.label === "Conflict") ?? inside.find((c) => c.code === "M") ?? inside[0])?.color ?? null;
}

const LABEL = { M: "Modified", A: "Added", D: "Deleted", R: "Renamed", C: "Copied", U: "Conflict", "?": "Untracked" };
const COLOR ={ M: "var(--warning, #e2c08d)", A: "var(--success, #73c991)", "?": "var(--success, #73c991)", D: "var(--danger)", U: "var(--danger)", R: "var(--accent)" };

function render(branches, log) {
  if (!git.repo) {
    root.innerHTML = `<div class="tree-empty">This workspace isn't a Git repository yet.
      <button class="btn primary block" style="margin-top:10px" data-act="init">Initialize Repository</button></div>`;
    return;
  }
  const staged = git.files.filter((f) => f.index !== " " && f.index !== "?");
  const changes = git.files.filter((f) => f.worktree !== " ");
  const row = (f, isStaged) => {
    const code = isStaged ? f.index : f.worktree === "?" ? "?" : f.worktree;
    return `<div class="tree-row git-row" data-path="${esc(f.path)}" data-staged="${isStaged ? 1 : 0}" title="${esc(f.path)} · ${LABEL[code] ?? code}">
      ${fileIcon(f.path, 16)}<span class="tree-name" ${code === "D" ? 'style="text-decoration:line-through"' : ""}>${esc(basename(f.path))}</span>
      <span class="tree-desc">${esc(dirname(f.path))}</span>
      <button class="icon-btn git-act" data-act="${isStaged ? "unstage" : "stage"}" title="${isStaged ? "Unstage" : "Stage"} change">${icon(isStaged ? "Minus" : "Plus", 14)}</button>
      <span class="git-code" style="color:${COLOR[code] ?? "var(--text-2)"}">${code === "?" ? "U" : code}</span></div>`;
  };
  const section = (title, list, isStaged, all) => list.length ? `
    <div class="git-head"><span>${title}</span><span class="badge">${list.length}</span>
      <button class="icon-btn" data-act="${all}" title="${isStaged ? "Unstage" : "Stage"} all">${icon(isStaged ? "Minus" : "Plus", 14)}</button></div>
    ${list.map((f) => row(f, isStaged)).join("")}` : "";

  root.innerHTML = `
    <div class="git-top">
      <label class="field git-branch">${icon("GitBranch", 14)}<select title="Switch branch">
        ${branches.map((b) => `<option ${b.current ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>${esc(git.branch ?? "main")}</option>`}
        <option value="__new">+ New branch…</option></select></label>
      <textarea class="git-msg" rows="2" placeholder="Message (Ctrl+Enter to commit on '${esc(git.branch ?? "")}')" spellcheck="true"></textarea>
      <button class="btn primary block" data-act="commit" ${staged.length || changes.length ? "" : "disabled"}>${icon("Check", 14)} Commit${staged.length ? "" : " All"}</button>
    </div>
    ${section("Staged Changes", staged, true, "unstageAll")}
    ${section("Changes", changes, false, "stageAll")}
    ${!git.files.length ? `<div class="tree-empty">No changes. Edit a file and it shows up here.</div>` : ""}
    ${log.length ? `<div class="git-head"><span>Recent Commits</span></div>
      ${log.slice(0, 15).map((c) => `<div class="git-commit" title="${esc(c.hash)} · ${esc(c.author)}"><span>${esc(c.subject)}</span><span class="tree-desc">${esc(c.when)}</span></div>`).join("")}` : ""}
    <div class="tree-empty" style="font-size:12px">Push and pull in the <a href="#" data-command="view.terminal">terminal</a>: <code>git push</code></div>`;
}

async function act(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { toast(e.message, true); }
  busy = false;
  load();
}

function onClick(e) {
  const btn = e.target.closest("[data-act]");
  const row = e.target.closest(".git-row");
  if (e.target.closest("a[href='#']")) e.preventDefault();
  if (!btn) return row && openDiff(row.dataset.path, row.dataset.staged === "1");
  const pathsOf = (staged) => git.files.filter((f) => (staged ? f.index !== " " && f.index !== "?" : f.worktree !== " ")).map((f) => f.path);
  const a = btn.dataset.act;
  if (a === "init") act(() => http("init", {}));
  if (a === "stage" || a === "unstage") act(() => http(a, { paths: [row.dataset.path] }));
  if (a === "stageAll") act(() => http("stage", { paths: pathsOf(false) }));
  if (a === "unstageAll") act(() => http("unstage", { paths: pathsOf(true) }));
  if (a === "commit") commit();
}

function commit() {
  const message = root.querySelector(".git-msg")?.value.trim();
  if (!message) return toast("Write a commit message first", true);
  const nothingStaged = !git.files.some((f) => f.index !== " " && f.index !== "?");
  act(async () => {
    // like VS Code's "smart commit": nothing staged means commit every change
    if (nothingStaged) await http("stage", { paths: git.files.map((f) => f.path) });
    await http("commit", { message });
    toast("Committed");
  });
}

async function onBranch(e) {
  if (!e.target.matches(".git-branch select")) return;
  const value = e.target.value;
  if (value !== "__new") return act(() => http("checkout", { branch: value }));
  const name = await ask({ title: "New branch", placeholder: "feature/my-idea", confirmText: "Create and switch",
    validate: (v) => (/^[\w./-]+$/.test(v) && !v.startsWith("-") ? null : "Use letters, numbers, - _ . and /") });
  if (name) act(() => http("checkout", { branch: name, create: true }));
  else load();
}

// ───────────────────────── diff tab ─────────────────────────
export function openDiff(path, staged = false) {
  openVirtual(`${PREFIX}${staged ? "staged:" : ""}${path}`, `${basename(path)} (${staged ? "Staged" : "Working Tree"})`, { kind: "diff", icon: "GitBranch", path, staged });
}

registerVirtual(PREFIX, (p) => {
  const rest = p.slice(PREFIX.length);
  openDiff(rest.replace(/^staged:/, ""), rest.startsWith("staged:"));
});

registerPage(PREFIX, async (el, tab) => {
  const { path, staged } = tab.virtual;
  el.innerHTML = `<div class="preview-empty">Loading diff…</div>`;
  try {
    const { diff } = await http(`diff?path=${encodeURIComponent(path)}&staged=${staged ? 1 : 0}`);
    el.innerHTML = `<div class="diff"><div class="diff-title">${fileIcon(path, 16)} ${esc(path)} <span class="tree-desc">${staged ? "staged" : "working tree"} vs ${staged ? "HEAD" : "index"}</span></div>${renderDiff(diff)}</div>`;
  } catch (e) {
    el.innerHTML = `<div class="preview-empty error">${esc(e.message)}</div>`;
  }
});

/** Unified diff text → lines with old/new line numbers and +/- colouring. */
function renderDiff(diff) {
  if (!diff.trim()) return `<div class="preview-empty">No changes.</div>`;
  if (/^Binary files/m.test(diff)) return `<div class="preview-empty">Binary file changed.</div>`;
  let a = 0, b = 0;
  const out = [];
  for (const line of diff.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) { a = +hunk[1]; b = +hunk[2]; out.push(`<div class="dl hunk"><span></span><span></span><code>${esc(line)}</code></div>`); continue; }
    if (!a && !b) continue; // header lines before the first hunk
    if (line.startsWith("\\")) continue; // "\ No newline at end of file"
    const kind = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "ctx";
    const left = kind === "add" ? "" : a++;
    const right = kind === "del" ? "" : b++;
    out.push(`<div class="dl ${kind}"><span>${left}</span><span>${right}</span><code>${esc(line) || " "}</code></div>`);
  }
  return out.join("");
}

// ───────── agent changes: diff between two checkpoints (server/src/checkpoints.js) ─────────
const CP = "cp-diff:";
export function openCheckpointDiff(from, to, path) {
  openVirtual(`${CP}${from}..${to}:${path}`, `${basename(path)} (Agent changes)`, { kind: "diff", icon: "Sparkles", path, from, to });
}
registerVirtual(CP, (p) => {
  const m = /^cp-diff:([0-9a-f]{40})\.\.([0-9a-f]{40}):(.+)$/.exec(p);
  if (m) openCheckpointDiff(m[1], m[2], m[3]);
});
registerPage(CP, async (el, tab) => {
  const { path, from, to } = tab.virtual;
  el.innerHTML = `<div class="preview-empty">Loading diff…</div>`;
  try {
    const res = await fetch(`/api/checkpoints/diff?from=${from}&to=${to}&path=${encodeURIComponent(path)}`);
    const { diff, error } = await res.json();
    if (!res.ok) throw new Error(error);
    el.innerHTML = `<div class="diff"><div class="diff-title">${fileIcon(path, 16)} ${esc(path)} <span class="tree-desc">changed by the agent</span></div>${renderDiff(diff)}</div>`;
  } catch (e) {
    el.innerHTML = `<div class="preview-empty error">${esc(e.message)}</div>`;
  }
});
