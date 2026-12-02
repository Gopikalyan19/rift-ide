// Command palette (Ctrl+K) and quick open (Ctrl+P).
// Type to fuzzy-search files; start with ">" to search commands.
import { state, allFiles } from "./store.js";
import { listCommands, keysLabel } from "./commands.js";
import { icon, fileIcon } from "./icons.js";
import { esc, basename, dirname } from "./ui.js";
import { openFile } from "./files.js";

/** Fuzzy match: every query char must appear in order. Returns { score, idx } or null. */
function fuzzy(query, text) {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let from = 0, prev = -2, score = 0;
  const idx = [];
  for (const ch of q) {
    if (ch === " ") continue;
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    const boundary = i === 0 || "/._- ".includes(t[i - 1]);
    score += (i === prev + 1 ? 4 : 1) + (boundary ? 3 : 0);
    idx.push(i);
    prev = i;
    from = i + 1;
  }
  return { score: score - t.length * 0.02, idx };
}

function highlight(text, idx = []) {
  const set = new Set(idx);
  return [...text].map((c, i) => (set.has(i) ? `<b>${esc(c)}</b>` : esc(c))).join("");
}

function fileItems(query) {
  const recent = [...state.tabs].reverse().filter((t) => !t.virtual).map((t) => t.path);
  const files = allFiles();
  if (!query) {
    const ordered = [...new Set([...recent, ...files])];
    return ordered.map((path) => ({ kind: "file", path, label: esc(basename(path)), detail: dirname(path), section: recent.includes(path) ? "Open" : "Files" }));
  }
  return files
    .map((path) => {
      const name = basename(path);
      const m = fuzzy(query, name);
      if (m) return { path, score: m.score + 10, label: highlight(name, m.idx) };
      const full = fuzzy(query, path);
      return full ? { path, score: full.score, label: esc(name) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 50)
    .map((r) => ({ kind: "file", path: r.path, label: r.label, detail: dirname(r.path), section: "Files" }));
}

function commandItems(query) {
  return listCommands()
    .filter((c) => !c.hidden)
    .map((c) => {
      const m = query ? fuzzy(query, c.title) : { score: 0, idx: [] };
      return m && { kind: "command", cmd: c, score: m.score, label: highlight(c.title, m.idx), section: "Commands" };
    })
    .filter(Boolean)
    .sort((a, b) => (query ? b.score - a.score : 0));
}

export function openPalette(initial = "") {
  if (document.querySelector(".palette")) return;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `
    <div class="palette" role="dialog" aria-label="Command palette">
      <div class="palette-input">${icon("Search", 17)}<input spellcheck="false" autocomplete="off"></div>
      <div class="palette-list" role="listbox"></div>
      <div class="palette-foot desk"><span>↑↓ navigate</span><span>↵ open</span><span>&gt; commands</span><span>esc close</span></div>
    </div>`;
  document.getElementById("overlay-root").appendChild(overlay);

  const input = overlay.querySelector("input");
  const list = overlay.querySelector(".palette-list");
  const prevFocus = document.activeElement;
  let items = [];
  let sel = 0;

  const close = () => {
    overlay.remove();
    prevFocus?.focus?.();
  };

  const render = () => {
    const v = input.value;
    const isCmd = v.startsWith(">");
    input.placeholder = isCmd ? "Run a command…" : "Search files by name…  (type > for commands)";
    items = isCmd ? commandItems(v.slice(1).trim()) : fileItems(v.trim());
    sel = Math.min(sel, Math.max(0, items.length - 1));
    if (!items.length) {
      list.innerHTML = `<div class="palette-empty">No ${isCmd ? "commands" : "files"} match “${esc(v.replace(/^>/, "").trim())}”</div>`;
      return;
    }
    let lastSection = "";
    list.innerHTML = items
      .map((it, i) => {
        const head = it.section !== lastSection ? `<div class="palette-section">${it.section}</div>` : "";
        lastSection = it.section;
        const lead = it.kind === "file" ? fileIcon(it.path, 16) : icon(it.cmd.icon ?? "Command", 16);
        const tail = it.kind === "file"
          ? `<span class="detail">${esc(it.detail)}</span>`
          : keysLabel(it.cmd) ? `<kbd>${esc(keysLabel(it.cmd))}</kbd>` : "";
        return `${head}<button class="palette-item${i === sel ? " selected" : ""}" data-i="${i}" role="option">${lead}<span class="label">${it.label}</span>${tail}</button>`;
      })
      .join("");
    list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  };

  const choose = (i) => {
    const it = items[i];
    if (!it) return;
    close();
    if (it.kind === "file") openFile(it.path);
    else it.cmd.run();
  };

  input.addEventListener("input", () => {
    sel = 0;
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(items.length, 1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + items.length) % Math.max(items.length, 1); render(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });
  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (b) choose(Number(b.dataset.i));
  });
  list.addEventListener("pointermove", (e) => {
    const b = e.target.closest("[data-i]");
    if (b && Number(b.dataset.i) !== sel) {
      sel = Number(b.dataset.i);
      list.querySelectorAll(".palette-item").forEach((el) => el.classList.toggle("selected", Number(el.dataset.i) === sel));
    }
  });
  overlay.addEventListener("pointerdown", (e) => e.target === overlay && close());

  input.value = initial;
  render();
  input.focus();
}
