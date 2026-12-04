// Search across all files, like VS Code's Search view: match case / whole word / regex, replace (one, per file or
// everywhere, with $1 groups and preserve case), files to include / exclude, dismissing results, live updates.
// Matching runs here in the browser, so it works the same for the backend, an opened folder and the demo workspace.
import * as api from "../api.js";
import { state, on, emit, allFiles } from "../store.js";
import { fileIcon, icon } from "../icons.js";
import { esc, basename, dirname, debounce, toast } from "../ui.js";
import { openFile } from "../files.js";
import { isBinary } from "./viewer.js";
import { getView } from "./editor.js";
import { choose } from "../dialog.js";

const MAX_RESULTS = 10000; // like VS Code: stop collecting past this
const MAX_FILE = 2_000_000; // skip files bigger than ~2 MB (minified bundles, data dumps)

const opts = { query: "", replace: "", matchCase: false, wholeWord: false, regex: false, preserveCase: false, include: "", exclude: "", showReplace: false, showDetails: false };
let results = new Map(); // path → { matches: [{ start, end, line, col, text, groups }], collapsed }
let limitHit = false;
let error = "";
let runId = 0;
let root, resultsEl, metaEl, queryInput, replaceInput;

export function initSearch(el) {
  root = el;
  try { Object.assign(opts, JSON.parse(localStorage.getItem("rift.search") ?? "{}"), { query: "", replace: "" }); } catch {}
  el.innerHTML = `
    <div class="sx">
      <button class="sx-toggle-replace icon-btn xs" data-act="toggle-replace" title="Toggle Replace (Ctrl+Shift+H)"></button>
      <div class="sx-inputs">
        <label class="field sx-field">
          <textarea class="sx-query" rows="1" placeholder="Search" spellcheck="false" autocomplete="off" aria-label="Search"></textarea>
          <span class="sx-opts">
            ${optBtn("matchCase", "CaseSensitive", "Match Case (Alt+C)")}
            ${optBtn("wholeWord", "WholeWord", "Match Whole Word (Alt+W)")}
            ${optBtn("regex", "Regex", "Use Regular Expression (Alt+R)")}
          </span>
        </label>
        <div class="sx-replace-row">
          <label class="field sx-field">
            <textarea class="sx-replace" rows="1" placeholder="Replace" spellcheck="false" autocomplete="off" aria-label="Replace"></textarea>
            <span class="sx-opts">${optBtn("preserveCase", "CaseSensitive", "Preserve Case (Alt+P)", "AB")}</span>
          </label>
          <button class="icon-btn xs" data-act="replace-all" title="Replace All (Ctrl+Alt+Enter)">${icon("ReplaceAll", 16)}</button>
        </div>
      </div>
    </div>
    <div class="sx-details-toggle"><button class="icon-btn xs" data-act="toggle-details" title="Toggle Search Details">${icon("Ellipsis", 16)}</button></div>
    <div class="sx-details">
      <div class="sx-label">files to include</div>
      <label class="field"><input class="sx-include" placeholder="e.g. *.ts, src/**/include" spellcheck="false" autocomplete="off"></label>
      <div class="sx-label">files to exclude</div>
      <label class="field"><input class="sx-exclude" placeholder="e.g. *.min.js, dist/**" spellcheck="false" autocomplete="off"></label>
    </div>
    <div class="search-meta"></div>
    <div class="search-results" role="tree"></div>`;

  queryInput = el.querySelector(".sx-query");
  replaceInput = el.querySelector(".sx-replace");
  metaEl = el.querySelector(".search-meta");
  resultsEl = el.querySelector(".search-results");
  el.querySelector(".sx-include").value = opts.include;
  el.querySelector(".sx-exclude").value = opts.exclude;

  const later = debounce(run, 250);
  queryInput.addEventListener("input", () => { opts.query = queryInput.value; autosize(queryInput); later(); });
  replaceInput.addEventListener("input", () => { opts.replace = replaceInput.value; autosize(replaceInput); render(); });
  el.querySelector(".sx-include").addEventListener("input", (e) => { opts.include = e.target.value; save(); later(); });
  el.querySelector(".sx-exclude").addEventListener("input", (e) => { opts.exclude = e.target.value; save(); later(); });
  el.addEventListener("keydown", onKey);
  el.addEventListener("click", onClick);

  // keep results current: edits in open tabs, saves, new / deleted files, a different workspace
  const refreshFile = debounce((path) => opts.query && searchOne(path), 300);
  on("content", (path) => refreshFile(path));
  on("tree", debounce(() => opts.query && run(), 400));
  on("workspace", () => opts.query && run());
  renderChrome();
  renderMeta();
}

const optBtn = (key, ic, title, text) =>
  `<button class="sx-opt" data-opt="${key}" title="${title}" aria-pressed="false">${text ? `<span>${text}</span>` : icon(ic, 16)}</button>`;

function save() {
  const { query, replace, ...rest } = opts;
  localStorage.setItem("rift.search", JSON.stringify(rest));
}

function autosize(t) {
  t.style.height = "auto";
  t.style.height = `${Math.min(t.scrollHeight, 120)}px`;
}

function renderChrome() {
  root.classList.toggle("show-replace", opts.showReplace);
  root.classList.toggle("show-details", opts.showDetails);
  root.querySelector(".sx-toggle-replace").innerHTML = icon(opts.showReplace ? "ChevronDown" : "ChevronRight", 16);
  root.querySelectorAll("[data-opt]").forEach((b) => b.setAttribute("aria-pressed", String(!!opts[b.dataset.opt])));
  root.querySelector(".sx-field").classList.toggle("invalid", !!error);
}

// ───────── public: commands in the view header and keyboard shortcuts (main.js) ─────────
/** Ctrl+Shift+F / Ctrl+Shift+H: focus the box, filled with the editor's selection when there is one. */
export function focusSearch({ replace = false } = {}) {
  const view = getView();
  const sel = view?.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to) ?? "";
  if (sel && !sel.includes("\n") && sel.length < 200) {
    queryInput.value = opts.query = sel;
    autosize(queryInput);
    run();
  }
  if (replace && !opts.showReplace) toggleReplace();
  requestAnimationFrame(() => {
    const target = replace ? replaceInput : queryInput;
    target.focus();
    target.select();
  });
}
export const refresh = () => run();
export function clearResults() {
  queryInput.value = replaceInput.value = opts.query = opts.replace = "";
  autosize(queryInput); autosize(replaceInput);
  results = new Map(); error = ""; limitHit = false; runId++;
  renderChrome(); render();
  queryInput.focus();
}
export function collapseAll() {
  const anyOpen = [...results.values()].some((r) => !r.collapsed);
  for (const r of results.values()) r.collapsed = anyOpen;
  render();
}
export function toggleReplace() {
  opts.showReplace = !opts.showReplace;
  save(); renderChrome(); render();
}

function onKey(e) {
  const t = e.target;
  if (e.altKey && !e.ctrlKey && !e.shiftKey) {
    const key = { c: "matchCase", w: "wholeWord", r: "regex", p: "preserveCase" }[e.key.toLowerCase()];
    if (key) { e.preventDefault(); return toggleOpt(key); }
  }
  if (t === queryInput || t === replaceInput) {
    if (e.key === "Enter" && e.ctrlKey && e.altKey) { e.preventDefault(); return replaceAll(); }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); return t === replaceInput ? replaceAll() : run(); }
    if (e.key === "Escape" && t === queryInput && queryInput.value) { e.preventDefault(); return clearResults(); }
    if (e.key === "ArrowDown" && t === queryInput && !queryInput.value.includes("\n")) {
      const first = resultsEl.querySelector(".search-hit");
      if (first) { e.preventDefault(); first.focus(); }
    }
  }
  if (t.closest?.(".search-results") && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    const rows = [...resultsEl.querySelectorAll(".search-file, .search-hit")];
    const i = rows.indexOf(t.closest(".search-file, .search-hit"));
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  }
  if (t.closest?.(".search-hit") && e.key === "Delete") { e.preventDefault(); dismiss(t.closest(".search-hit")); }
}

function toggleOpt(key) {
  opts[key] = !opts[key];
  save(); renderChrome();
  key === "preserveCase" ? render() : run();
}

function onClick(e) {
  const opt = e.target.closest("[data-opt]");
  if (opt) return toggleOpt(opt.dataset.opt);
  const act = e.target.closest("[data-act]");
  if (act) {
    e.stopPropagation();
    const row = act.closest("[data-path]");
    const a = act.dataset.act;
    if (a === "toggle-replace") toggleReplace();
    else if (a === "toggle-details") { opts.showDetails = !opts.showDetails; save(); renderChrome(); }
    else if (a === "replace-all") replaceAll();
    else if (a === "replace-file") replaceIn(row.dataset.path);
    else if (a === "replace-one") replaceIn(row.dataset.path, Number(row.dataset.i));
    else if (a === "dismiss-file") { results.delete(row.dataset.path); render(); }
    else if (a === "dismiss-one") dismiss(row);
    return;
  }
  const file = e.target.closest(".search-file");
  if (file) {
    const r = results.get(file.dataset.path);
    r.collapsed = !r.collapsed;
    return render();
  }
  const hit = e.target.closest(".search-hit");
  if (hit) {
    const m = results.get(hit.dataset.path)?.matches[Number(hit.dataset.i)];
    if (m) openFile(hit.dataset.path, m.line, { col: m.col, len: m.end - m.start });
  }
}

function dismiss(row) {
  const r = results.get(row.dataset.path);
  if (!r) return;
  r.matches.splice(Number(row.dataset.i), 1);
  if (!r.matches.length) results.delete(row.dataset.path);
  render();
  resultsEl.querySelector(`.search-hit[data-path="${CSS.escape(row.dataset.path)}"][data-i="${row.dataset.i}"]`)?.focus();
}

// ───────── matching ─────────
function buildRegex() {
  if (!opts.query) return null;
  let src = opts.regex ? opts.query : opts.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (opts.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  // smart case like VS Code's default is off; Match Case decides
  return new RegExp(src, `gmu${opts.matchCase ? "" : "i"}`);
}

/** Every match in a text → [{ start, end, line, col, text (the whole line), groups }] */
function findIn(content, re, budget = Infinity) {
  const out = [];
  let lineStarts = null;
  const lineOf = (pos) => {
    lineStarts ??= [0, ...[...content.matchAll(/\n/g)].map((m) => m.index + 1)];
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; lineStarts[mid] <= pos ? (lo = mid) : (hi = mid - 1); }
    return lo;
  };
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(content)) && out.length < budget) {
    if (m[0] === "") { re.lastIndex++; continue; } // empty matches (e.g. ^) aren't useful results
    const ln = lineOf(m.index);
    const from = lineStarts[ln];
    const lineEnd = content.indexOf("\n", from);
    out.push({
      start: m.index, end: m.index + m[0].length, line: ln + 1, col: m.index - from,
      text: content.slice(from, lineEnd < 0 ? content.length : lineEnd).replace(/\r$/, ""),
      groups: [...m], named: m.groups ?? null,
    });
  }
  return out;
}

// files to include / exclude: comma-separated globs (*, **, ?, {a,b}); "src" or "*.js" match at any depth, like VS Code
function globList(text) {
  return text.split(",").map((s) => s.trim()).filter(Boolean).map((g) => {
    g = g.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/$/, "");
    if (!g.includes("/") && !g.startsWith("**")) g = `**/${g}`;
    let re = "";
    for (let i = 0; i < g.length; i++) {
      const c = g[i];
      if (c === "*" && g[i + 1] === "*") { re += g[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += g[i + 2] === "/" ? 2 : 1; }
      else if (c === "*") re += "[^/]*";
      else if (c === "?") re += "[^/]";
      else if (c === "{") re += "(?:";
      else if (c === "}") re += ")";
      else if (c === ",") re += "|";
      else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
    }
    return new RegExp(`^${re}(?:/.*)?$`, "i"); // a folder also matches everything inside it
  });
}

async function contentOf(path) {
  const tab = state.tabs.find((t) => t.path === path);
  if (tab && !tab.binary && !tab.virtual) return tab.content; // unsaved edits count
  const text = await api.readFile(path).catch(() => null);
  return text && text.length <= MAX_FILE && !text.includes("\0") ? text : null;
}

function searchableFiles() {
  const inc = globList(opts.include), exc = globList(opts.exclude);
  const paths = new Set(allFiles());
  for (const t of state.tabs) if (!t.virtual && !t.binary && !t.external) paths.add(t.path);
  return [...paths].filter((p) =>
    !isBinary(p) && !/(^|\/)(node_modules|\.git)\//.test(p) &&
    (!inc.length || inc.some((r) => r.test(p))) && !exc.some((r) => r.test(p)));
}

async function run() {
  const id = ++runId;
  error = "";
  limitHit = false;
  let re;
  try { re = buildRegex(); } catch (e) { error = e.message.replace(/^Invalid regular expression: \/.*\/[a-z]*: /, "Invalid regex: "); }
  renderChrome();
  if (!re) { results = new Map(); return render(); }

  metaEl.textContent = "Searching…";
  const next = new Map();
  const old = results;
  let count = 0;
  const files = searchableFiles().sort();
  // a few files at a time: fast over the network, without flooding it
  for (let i = 0; i < files.length && !limitHit; i += 12) {
    const batch = files.slice(i, i + 12);
    const texts = await Promise.all(batch.map(contentOf));
    if (id !== runId) return; // a newer search started
    batch.forEach((path, k) => {
      if (texts[k] == null || limitHit) return;
      const matches = findIn(texts[k], re, MAX_RESULTS - count);
      if (!matches.length) return;
      count += matches.length;
      if (count >= MAX_RESULTS) limitHit = true;
      next.set(path, { matches, collapsed: old.get(path)?.collapsed ?? false });
    });
  }
  results = new Map([...next].sort(([a], [b]) => a.localeCompare(b)));
  render();
}

/** Search one file again (it was edited or replaced in). */
async function searchOne(path) {
  let re;
  try { re = buildRegex(); } catch { return; }
  if (!re || !searchableFiles().includes(path)) return;
  const text = await contentOf(path);
  const matches = text == null ? [] : findIn(text, re);
  if (matches.length) results.set(path, { matches, collapsed: results.get(path)?.collapsed ?? false });
  else results.delete(path);
  results = new Map([...results].sort(([a], [b]) => a.localeCompare(b)));
  render();
}

// ───────── replacing ─────────
function applyCase(text, like) {
  if (!opts.preserveCase || !/[a-z]/i.test(like)) return text;
  if (like === like.toUpperCase()) return text.toUpperCase();
  if (like === like.toLowerCase()) return text.toLowerCase();
  if (like[0] === like[0].toUpperCase() && like.slice(1) === like.slice(1).toLowerCase()) return text[0].toUpperCase() + text.slice(1).toLowerCase();
  return text;
}

/** The replacement for one match: $1, $&, $<name>, $$ and \n \t in regex mode (like VS Code). */
function replacementFor(m) {
  let out = opts.replace;
  if (opts.regex) {
    out = out.replace(/\$(\$|&|\d{1,2}|<([^>]+)>)|\\(n|t|\\)/g, (all, tok, name, esc2) => {
      if (esc2) return esc2 === "n" ? "\n" : esc2 === "t" ? "\t" : "\\";
      if (tok === "$") return "$";
      if (tok === "&") return m.groups[0];
      if (name) return m.named?.[name] ?? "";
      return m.groups[Number(tok)] ?? all;
    });
  }
  return applyCase(out, m.groups[0]);
}

/** Replace every match in a file, or only match number `only`. Uses the file's current text, not a stale copy. */
async function replaceIn(path, only = null) {
  let re;
  try { re = buildRegex(); } catch { return; }
  const shown = results.get(path)?.matches ?? [];
  const text = await contentOf(path);
  if (text == null || !re) return;
  let current = findIn(text, re);
  if (only !== null) {
    const want = shown[only];
    current = current.filter((m) => want && m.start === want.start && m.groups[0] === want.groups[0]);
    if (!current.length) { toast("That match changed. Results were refreshed.", true); return searchOne(path); }
  } else {
    // dismissed matches stay as they are
    const keep = new Set(shown.map((m) => `${m.start}:${m.groups[0]}`));
    current = current.filter((m) => keep.has(`${m.start}:${m.groups[0]}`));
  }
  if (!current.length) return;
  await writeEdits(path, text, current.map((m) => ({ from: m.start, to: m.end, insert: replacementFor(m) })));
  await searchOne(path);
  return current.length;
}

async function writeEdits(path, text, edits) {
  const tab = state.tabs.find((t) => t.path === path);
  const view = getView();
  if (tab && path === state.active && view && view.state.doc.toString() === text) {
    view.dispatch({ changes: edits }); // one undo step in the editor
    return;
  }
  let out = "";
  let pos = 0;
  for (const e of [...edits].sort((a, b) => a.from - b.from)) { out += text.slice(pos, e.from) + e.insert; pos = e.to; }
  out += text.slice(pos);
  if (tab) {
    // open file: change the tab (undoable, unsaved), like VS Code
    tab.content = out;
    emit("reloaded", path);
    emit("content", path);
    emit("tabs");
  } else {
    await api.writeFile(path, out);
  }
}

async function replaceAll() {
  if (!opts.query || error) return;
  if (!opts.showReplace) return toggleReplace();
  const files = [...results.keys()];
  const total = [...results.values()].reduce((n, r) => n + r.matches.length, 0);
  if (!total) return;
  const label = opts.replace ? `“${opts.replace}”` : "nothing";
  const ok = await choose({
    title: "Replace All",
    message: `Replace ${total} occurrence${total > 1 ? "s" : ""} across ${files.length} file${files.length > 1 ? "s" : ""} with ${label}?`,
    buttons: [{ id: "cancel", label: "Cancel" }, { id: "ok", label: "Replace", variant: "primary" }],
  });
  if (ok !== "ok") return;
  let done = 0;
  for (const path of files) done += (await replaceIn(path).catch((e) => (toast(`${basename(path)}: ${e.message}`, true), 0))) ?? 0;
  toast(`Replaced ${done} occurrence${done === 1 ? "" : "s"} across ${files.length} file${files.length > 1 ? "s" : ""}`);
}

// ───────── drawing ─────────
function renderMeta() {
  const total = [...results.values()].reduce((n, r) => n + r.matches.length, 0);
  metaEl.classList.toggle("error", !!error);
  metaEl.textContent = error ? error
    : !opts.query ? ""
    : total ? `${total.toLocaleString()} result${total > 1 ? "s" : ""} in ${results.size} file${results.size > 1 ? "s" : ""}${limitHit ? ` (stopped at ${MAX_RESULTS.toLocaleString()})` : ""}`
    : `No results found.${opts.include || opts.exclude ? " Check the include / exclude patterns." : ""}`;
}

function preview(m) {
  const len = m.end - m.start;
  const before = m.text.slice(0, m.col);
  const match = m.text.slice(m.col, m.col + len) || m.groups[0].split("\n")[0];
  const after = m.text.slice(m.col + len);
  // keep the match in view on long lines
  const lead = before.length > 26 ? `…${before.slice(-24).trimStart()}` : before.trimStart();
  const replacing = opts.showReplace && opts.replace !== "";
  const repl = replacing ? replacementFor(m) : null;
  return `${esc(lead)}${replacing
    ? `<del>${esc(match)}</del>${repl ? `<ins>${esc(repl.split("\n")[0])}</ins>` : ""}`
    : `<mark>${esc(match)}</mark>`}${esc(after.slice(0, 200))}`;
}

const ROW_CAP = 3000; // rows drawn at once; more are counted but not drawn
function render() {
  renderMeta();
  let rows = 0;
  const html = [];
  for (const [path, r] of results) {
    if (rows > ROW_CAP) break;
    rows++;
    html.push(`
      <div class="search-file" tabindex="-1" data-path="${esc(path)}" role="treeitem" aria-expanded="${!r.collapsed}">
        <span class="chev">${icon(r.collapsed ? "ChevronRight" : "ChevronDown", 16)}</span>${fileIcon(path, 16)}
        <span class="sf-name">${esc(basename(path))}</span><span class="muted">${esc(dirname(path))}</span>
        <span class="sx-actions">
          ${opts.showReplace ? `<button class="icon-btn xs" data-act="replace-file" title="Replace All in File">${icon("ReplaceAll", 15)}</button>` : ""}
          <button class="icon-btn xs" data-act="dismiss-file" title="Dismiss">${icon("X", 15)}</button>
        </span>
        <span class="badge">${r.matches.length}</span>
      </div>`);
    if (r.collapsed) continue;
    r.matches.forEach((m, i) => {
      if (rows++ > ROW_CAP) return;
      html.push(`
        <div class="search-hit" tabindex="-1" role="treeitem" data-path="${esc(path)}" data-i="${i}" title="${esc(`${path}:${m.line}`)}">
          <span class="tx">${preview(m)}</span>
          <span class="sx-actions">
            ${opts.showReplace ? `<button class="icon-btn xs" data-act="replace-one" title="Replace">${icon("Replace", 15)}</button>` : ""}
            <button class="icon-btn xs" data-act="dismiss-one" title="Dismiss">${icon("X", 15)}</button>
          </span>
        </div>`);
    });
  }
  resultsEl.innerHTML = html.join("");
}

// Enter on a focused row opens it (rows are divs so they can hold buttons)
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.closest?.(".search-results")) return;
  e.target.click();
});
