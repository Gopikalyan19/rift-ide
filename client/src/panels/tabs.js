// Tab bar + breadcrumbs. A dot marks unsaved changes (hover shows ×). Middle-click closes.
import { state, on, isDirty, tabTitle } from "../store.js";
import { icon, fileIcon } from "../icons.js";
import { esc, basename, showMenu } from "../ui.js";
import { activate, closeTab, closeOthers, saveFile } from "../files.js";

let root, crumbs;

export function initTabs(el, breadcrumbsEl) {
  root = el;
  crumbs = breadcrumbsEl;
  on("tabs", render);
  on("active", render);

  root.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    if (e.target.closest(".tab-close")) closeTab(tab.dataset.path);
    else activate(tab.dataset.path);
  });
  root.addEventListener("auxclick", (e) => {
    const tab = e.target.closest(".tab");
    if (tab && e.button === 1) closeTab(tab.dataset.path);
  });
  root.addEventListener("contextmenu", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    e.preventDefault();
    const path = tab.dataset.path;
    showMenu(e.clientX, e.clientY, [
      { label: "Save", icon: "Save", run: () => saveFile(path) },
      "-",
      { label: "Close", icon: "X", run: () => closeTab(path) },
      { label: "Close others", icon: "X", run: () => closeOthers(path) },
    ]);
  });
  // vertical mouse wheel scrolls the tab strip sideways
  root.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      root.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });
}

function render() {
  root.innerHTML = state.tabs
    .map((t) => {
      const cls = `tab${t.path === state.active ? " is-active" : ""}${isDirty(t) ? " dirty" : ""}`;
      return `
        <div class="${cls}" data-path="${esc(t.path)}" title="${esc(t.path)}">
          ${t.virtual ? icon(t.virtual.icon, 16, t.virtual.color) : fileIcon(t.path, 16)}
          <span class="tab-name">${esc(tabTitle(t))}</span>
          <span class="tab-end">
            <span class="tab-dot"></span>
            <button class="tab-close" aria-label="Close ${esc(tabTitle(t))}">${icon("X", 15)}</button>
          </span>
        </div>`;
    })
    .join("");
  root.querySelector(".tab.is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });

  if (!state.active) {
    crumbs.innerHTML = "";
    return;
  }
  const page = state.tabs.find((t) => t.path === state.active)?.virtual;
  if (page) {
    const title = esc(tabTitle(state.tabs.find((t) => t.path === state.active)).replace(/^Extension: /, ""));
    crumbs.innerHTML = page.kind === "extension"
      ? `<span class="crumb">Extensions</span>${icon("ChevronRight", 14)}<span class="crumb">${icon(page.icon, 14, page.color)}${title}</span>`
      : `<span class="crumb">${icon(page.icon, 14, page.color)}${title}</span>`;
    return;
  }
  const parts = state.active.split("/");
  crumbs.innerHTML = parts
    .map((part, i) => `<span class="crumb">${i === parts.length - 1 ? fileIcon(state.active, 14) : ""}${esc(part)}</span>`)
    .join(icon("ChevronRight", 14));
}
