// Search across all files. Click a result to jump to that line.
import * as api from "../api.js";
import { state } from "../store.js";
import { fileIcon, icon } from "../icons.js";
import { esc, basename, dirname, debounce } from "../ui.js";
import { openFile } from "../files.js";

let resultsEl, metaEl, input;

export function initSearch(el) {
  el.innerHTML = `
    <div class="search-box">
      <label class="field"><input placeholder="Search" spellcheck="false" autocomplete="off">${icon("Search", 14)}</label>
    </div>
    <div class="search-meta"></div>
    <div class="search-results"></div>`;
  input = el.querySelector("input");
  metaEl = el.querySelector(".search-meta");
  resultsEl = el.querySelector(".search-results");

  input.addEventListener("input", debounce(run, 200));
  input.addEventListener("keydown", (e) => e.key === "Enter" && run());
  resultsEl.addEventListener("click", (e) => {
    const hit = e.target.closest("[data-path]");
    if (hit) openFile(hit.dataset.path, Number(hit.dataset.line));
  });
  metaEl.textContent = "Type to search text in every file.";
}

async function run() {
  const q = input.value.trim();
  if (!q) {
    metaEl.textContent = "Type to search text in every file.";
    resultsEl.innerHTML = "";
    return;
  }
  // unsaved edits count too: search open tabs' current text, everything else from storage
  let results = await api.search(q).catch(() => []);
  const openPaths = new Set(state.tabs.map((t) => t.path));
  results = results.filter((r) => !openPaths.has(r.path));
  const lower = q.toLowerCase();
  for (const t of state.tabs) {
    t.content.split("\n").forEach((text, i) => text.toLowerCase().includes(lower) && results.push({ path: t.path, line: i + 1, text }));
  }
  results.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);

  const byFile = Map.groupBy ? Map.groupBy(results, (r) => r.path) : group(results);
  metaEl.textContent = results.length
    ? `${results.length} result${results.length > 1 ? "s" : ""} in ${byFile.size} file${byFile.size > 1 ? "s" : ""}`
    : `No results for “${q}”`;

  resultsEl.innerHTML = [...byFile]
    .map(([path, hits]) => `
      <div class="search-file">${icon("ChevronDown", 16)}${fileIcon(path, 16)}<span>${esc(basename(path))}</span><span class="muted">${esc(dirname(path))}</span><span class="badge">${hits.length}</span></div>
      ${hits.slice(0, 50).map((h) => `
        <button class="search-hit" data-path="${esc(path)}" data-line="${h.line}">
          <span class="tx">${mark(h.text.trim(), q)}</span>
        </button>`).join("")}`)
    .join("");
}

function group(list) {
  const m = new Map();
  for (const r of list) m.has(r.path) ? m.get(r.path).push(r) : m.set(r.path, [r]);
  return m;
}

function mark(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text);
  // keep the match visible in long lines
  const start = Math.max(0, i - 24);
  const pre = (start > 0 ? "…" : "") + text.slice(start, i);
  return `${esc(pre)}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}
