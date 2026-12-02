// Side bar views that are placeholders until their build step: Source Control, Run and Debug, Extensions.
// They look and read like VS Code's own welcome views, and say honestly when the feature arrives.
import { state, on } from "../store.js";
import { icon } from "../icons.js";
import { esc, toast } from "../ui.js";
import { renderLiveCard } from "../liveServer.js";

export function initViews({ scm, debug, extensions }) {
  const renderScm = () => {
    scm.innerHTML = `
      <div class="view-welcome">
        <p>${state.mode === "server"
          ? "Source control features are being built. The Git panel arrives in step 9 of the build guide."
          : "The workspace is running in demo mode, so there's no Git repository yet."}</p>
        <button class="btn primary block" data-soon="Git integration arrives in step 9">Initialize Repository</button>
        <p class="muted">You'll be able to see changes, view diffs, stage and commit, and switch branches here. Step 9 of the build guide.</p>
      </div>`;
  };

  debug.innerHTML = `
    <div class="view-welcome">
      <button class="btn primary block" data-soon="The debugger arrives in step 13">${icon("Play", 14)} Run and Debug</button>
      <p class="muted">Set breakpoints by clicking the gutter, then step through code and inspect variables. The Node.js debugger arrives in step 13.</p>
      <p>To run a web page now, open an <b>.html</b> file and use the <a href="#" data-command="view.preview">Preview</a>.</p>
    </div>`;

  const builtIns = [
    ["JavaScript & TypeScript", "Syntax highlighting, bracket matching, folding", "FileCode", "#cbcb41"],
    ["HTML", "Syntax highlighting and live preview", "Code", "#e37933"],
    ["CSS", "Syntax highlighting, colour-aware preview", "Palette", "#519aba"],
    ["JSON", "Highlighting and syntax error checking", "Braces", "#cbcb41"],
    ["Markdown", "Highlighting and rendered preview", "Info", "#519aba"],
    ["Python", "Syntax highlighting", "FileCode", "#3572a5"],
  ];
  extensions.innerHTML = `
    <div class="ext-search"><label class="field">${icon("Search", 14)}<input placeholder="Search Extensions" spellcheck="false"></label></div>
    <div class="section"><div class="section-head">${icon("ChevronDown", 16)}Installed<span class="badge">${builtIns.length + 1}</span></div>
      <div id="ext-live" data-name="live server preview web server"></div>
      <div class="ext-list">
        ${builtIns.map(([name, desc, ic, color]) => `
          <div class="ext-item" data-name="${esc(name.toLowerCase())}">
            <div class="ext-icon">${icon(ic, 20, color)}</div>
            <div style="min-width:0"><div class="ext-name">${esc(name)}</div><div class="ext-desc">${esc(desc)}</div><div class="ext-meta">Built-in · Rift</div></div>
          </div>`).join("")}
      </div>
    </div>
    <div class="view-welcome"><p class="muted">Your own plugin system arrives in step 15 of the build guide.</p></div>`;

  renderLiveCard(extensions.querySelector("#ext-live"));

  extensions.querySelector("input").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    extensions.querySelectorAll(".ext-list .ext-item, #ext-live").forEach((it) => (it.style.display = it.dataset.name.includes(q) ? "" : "none"));
  });

  for (const el of [scm, debug]) {
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-soon]");
      if (b) toast(b.dataset.soon);
      if (e.target.closest("a[href='#']")) e.preventDefault();
    });
  }

  renderScm();
  on("mode", renderScm);
}
