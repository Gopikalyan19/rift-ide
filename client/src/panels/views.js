// Side bar views that are placeholders until their build step: Source Control, Run and Debug, Extensions.
// They look and read like VS Code's own welcome views, and say honestly when the feature arrives.
import { state, on } from "../store.js";
import { icon } from "../icons.js";
import { esc, toast } from "../ui.js";
import { initExtensionsView } from "./extensions.js";

/** One consistent "coming soon" card, so unfinished views read as planned, not broken. */
function soonCard({ ic, title, text, step, try: tryHtml = "" }) {
  return `
    <div class="soon">
      <div class="soon-icon">${icon(ic, 22)}</div>
      <div class="soon-title">${title}</div>
      <p>${text}</p>
      <span class="soon-chip">Planned · build guide step ${step}</span>
      ${tryHtml ? `<div class="soon-try">${tryHtml}</div>` : ""}
    </div>`;
}

export function initViews({ scm, debug, extensions }) {
  const renderScm = () => {
    scm.innerHTML = soonCard({
      ic: "GitBranch",
      title: "Source Control",
      text: "See what changed, compare versions, commit and switch branches, without the terminal.",
      step: 9,
      try: state.mode === "local" ? "" : "Until then, keep a backup with <a href=\"#\" data-command=\"file.downloadZip\">Download Workspace (.zip)</a>.",
    });
  };

  debug.innerHTML = soonCard({
    ic: "Bug",
    title: "Run and Debug",
    text: "Set breakpoints by clicking beside a line number, then step through your code and inspect variables.",
    step: 13,
    try: "Web pages already run: open an <b>.html</b> file and press <a href=\"#\" data-command=\"live.start\">Go Live</a>.",
  });

  initExtensionsView(extensions); // list + clickable details pages (panels/extensions.js)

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
