// Decides which parts of the workbench are visible and how big they are.
// Desktop: VS Code layout (activity bar, side bar, editor, panel, agent), toggled from the title bar.
// Phone: one panel at a time, chosen with the bottom nav.
import { state, on, emit } from "./store.js";

// Must match the breakpoints in style.css.
// Phone layout: narrow screens, and phones held sideways (touch + short screen).
const phone = matchMedia("(max-width: 767px), (max-height: 500px) and (pointer: coarse)");
// Tablets / small laptops: the Agent (and below 1024px the side bar) become drawers over the editor.
const agentDrawer = matchMedia("(max-width: 1279px)");
const sidebarDrawer = matchMedia("(max-width: 1023px)");
export const isPhone = () => phone.matches;
export const isDrawer = (name) =>
  !isPhone() && ((name === "ai" && agentDrawer.matches) || (name === "files" && sidebarDrawer.matches));

const LAYOUT_KEY = "rift.layout.v2"; // v2: agent closed by default
const PERSIST = ["mobilePanel", "sidebarView", "panelTab", "showSidebar", "showPreview", "showTerminal", "showAI", "sections", "autoSave", "aiMode", "aiModel", "aiAutoCommit", "wordWrap"];
const FLAG = { files: "showSidebar", preview: "showPreview", terminal: "showTerminal", ai: "showAI" };
const VIEW_TITLES = { files: "Explorer", search: "Search", scm: "Source Control", debug: "Run and Debug", extensions: "Extensions" };

// preview is a fraction of the editor area (0.5 = side-by-side 50/50, like VS Code split editors)
const DEFAULT_SIZES = { sidebar: 260, preview: 0.5, terminal: 240, ai: 380 };
const LIMITS = { sidebar: [170, 600], preview: [0.15, 0.85], terminal: [90, 900], ai: [280, 720] };
let sizes = { ...DEFAULT_SIZES };

export function initLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)) ?? {};
    for (const k of PERSIST) if (k in saved) state[k] = saved[k];
    Object.assign(sizes, saved.sizes ?? {});
    if (!(sizes.preview > 0 && sizes.preview < 1)) sizes.preview = DEFAULT_SIZES.preview;
  } catch { /* ignore */ }

  document.querySelectorAll("[data-nav]").forEach((b) => b.addEventListener("click", () => showPanel(b.dataset.nav)));
  // phone bar badges: unsaved files on Code, errors on Terminal, a dot on Agent while it works
  for (const ev of ["tabs", "problems", "agent-busy"]) on(ev, navBadges);
  navBadges();
  document.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => toggle(b.dataset.toggle)));
  document.querySelectorAll("[data-activity]").forEach((b) => b.addEventListener("click", () => activity(b.dataset.activity)));
  document.querySelectorAll("[data-panel-tab]").forEach((b) => b.addEventListener("click", () => setPanelTab(b.dataset.panelTab)));

  initResizers();
  on("open", () => {
    if (isPhone()) return showPanel("editor");
    if (isDrawer("files") && state.showSidebar) closeDrawers(); // picked a file: get out of the way
  });
  on("active", updateTitle);
  on("tabs", updateTitle);

  // On smaller screens, start with drawers closed so the code gets the space
  closeDrawers(false);
  for (const mq of [phone, agentDrawer, sidebarDrawer]) mq.addEventListener("change", () => closeDrawers());
  // tapping the code (or the panel) closes any open drawer
  document.querySelector(".center").addEventListener("pointerdown", () => closeDrawers());

  applySizes();
  apply();
}

/** Close the Agent / side bar when they're drawers (tablets, small laptops). */
function closeDrawers(render = true) {
  let changed = false;
  if (isDrawer("ai") && state.showAI) { state.showAI = false; changed = true; }
  if (isDrawer("files") && state.showSidebar) { state.showSidebar = false; changed = true; }
  if (changed && render) apply();
}

/** Activity bar click: switch view, or hide the side bar when clicking the current view (like VS Code). */
function activity(view) {
  if (!isPhone() && state.sidebarView === view && state.showSidebar) {
    state.showSidebar = false;
    return apply();
  }
  setSidebarView(view);
}

export function toggle(name) {
  if (name === "sidebar") name = "files";
  if (isPhone()) return showPanel(name);
  state[FLAG[name]] = !state[FLAG[name]];
  // only one drawer at a time on small screens
  if (state[FLAG[name]] && isDrawer(name)) {
    if (name === "ai" && isDrawer("files")) state.showSidebar = false;
    if (name === "files" && isDrawer("ai")) state.showAI = false;
  }
  if (name === "terminal" && !state.showTerminal) state.panelMax = false;
  apply();
}

export function showPanel(name) {
  state.mobilePanel = name;
  if (FLAG[name]) state[FLAG[name]] = true;
  if (name === "files" && isDrawer("ai")) state.showAI = false;
  if (name === "ai" && isDrawer("files")) state.showSidebar = false;
  apply();
}

export function setSidebarView(view) {
  state.sidebarView = view;
  showPanel("files");
  if (view === "search") requestAnimationFrame(() => document.querySelector("#search .sx-query")?.focus());
}

export function setPanelTab(tab) {
  state.panelTab = tab;
  showPanel("terminal");
}

export function toggleMaximizePanel() {
  state.panelMax = !state.panelMax;
  if (state.panelMax) state.showTerminal = true;
  apply();
}

export function saveLayout() {
  const out = { sizes };
  for (const k of PERSIST) out[k] = state[k];
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(out));
}

function apply() {
  document.querySelectorAll("[data-panel]").forEach((el) => {
    const name = el.dataset.panel;
    el.classList.toggle("active", name === state.mobilePanel);
    el.classList.toggle("desk-hidden", FLAG[name] ? !state[FLAG[name]] : false);
  });
  document.querySelectorAll("[data-for]").forEach((el) => el.classList.toggle("desk-hidden", !state[FLAG[el.dataset.for]]));

  document.querySelectorAll("[data-nav]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.nav === state.mobilePanel)));
  document.querySelectorAll("[data-toggle]").forEach((b) => {
    const key = FLAG[b.dataset.toggle === "sidebar" ? "files" : b.dataset.toggle];
    b.setAttribute("aria-pressed", String(state[key]));
  });

  // activity bar + side bar view
  const sidebarVisible = isPhone() ? state.mobilePanel === "files" : state.showSidebar;
  document.querySelectorAll("[data-activity]").forEach((b) =>
    b.setAttribute("aria-selected", String(sidebarVisible && b.dataset.activity === state.sidebarView))
  );
  document.querySelectorAll(".sidebar-view").forEach((v) => v.classList.toggle("shown", v.dataset.view === state.sidebarView));
  document.querySelectorAll("[data-view-actions]").forEach((a) => (a.style.display = a.dataset.viewActions === state.sidebarView ? "" : "none"));
  document.getElementById("sidebar-title").textContent = VIEW_TITLES[state.sidebarView] ?? "";

  // bottom panel tabs
  document.querySelectorAll("[data-panel-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.panelTab === state.panelTab)));
  document.querySelectorAll(".panel-view").forEach((v) => v.classList.toggle("shown", v.dataset.ptab === state.panelTab));
  document.body.classList.toggle("panel-max", state.panelMax && !isPhone());
  const maxBtn = document.getElementById("btn-max");
  if (maxBtn) maxBtn.style.transform = state.panelMax ? "rotate(180deg)" : "";

  updateTitle();
  saveLayout();
  emit("layout");
}

function updateTitle() {
  const el = document.getElementById("mobile-title");
  const names = { files: VIEW_TITLES[state.sidebarView], editor: "Code", preview: "Preview", terminal: "Panel", ai: "Agent" };
  const tab = state.tabs.find((t) => t.path === state.active);
  el.textContent = (state.mobilePanel === "editor" || state.mobilePanel === "preview") && tab ? (tab.title ?? tab.path.split("/").pop()) : names[state.mobilePanel] ?? "";
}

// ───────── resizing ─────────
function applySizes() {
  const root = document.documentElement.style;
  root.setProperty("--sidebar-w", `${sizes.sidebar}px`);
  root.setProperty("--preview-w", `${(sizes.preview * 100).toFixed(2)}%`);
  root.setProperty("--terminal-h", `${sizes.terminal}px`);
  root.setProperty("--ai-w", `${sizes.ai}px`);
}

function initResizers() {
  document.querySelectorAll("[data-resize]").forEach((handle) => {
    const kind = handle.dataset.resize;
    handle.addEventListener("dblclick", () => {
      sizes[kind] = DEFAULT_SIZES[kind];
      applySizes();
      saveLayout();
      emit("layout");
    });
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add("dragging");
      document.body.classList.add("resizing");
      document.body.style.cursor = kind === "terminal" ? "row-resize" : "col-resize";
      const start = { x: e.clientX, y: e.clientY, size: sizes[kind] };
      const areaWidth = document.querySelector(".center-top").clientWidth || 1;

      const move = (ev) => {
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        const [min, max] = LIMITS[kind];
        if (kind === "preview") {
          // fraction of the editor area; dragging left makes the preview wider
          sizes.preview = Math.max(min, Math.min(max, start.size - dx / areaWidth));
        } else {
          // sidebar grows to the right; agent grows to the left; panel grows upward
          const next = kind === "sidebar" ? start.size + dx : kind === "terminal" ? start.size - dy : start.size - dx;
          sizes[kind] = Math.round(Math.max(min, Math.min(max, next)));
        }
        applySizes();
        emit("resize");
      };
      const up = () => {
        handle.classList.remove("dragging");
        document.body.classList.remove("resizing");
        document.body.style.cursor = "";
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        saveLayout();
        emit("layout");
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  });
}

function navBadges() {
  const set = (nav, text, kind) => {
    const b = document.querySelector(`[data-nav="${nav}"] .nav-badge`);
    if (!b) return;
    b.textContent = text;
    b.className = `nav-badge${kind ? ` ${kind}` : ""}`;
  };
  const unsaved = state.tabs.filter((t) => t.content !== t.saved).length;
  const errors = state.problems.filter((p) => p.severity === "error").length;
  set("editor", unsaved ? String(unsaved) : "", unsaved ? "count" : "");
  set("terminal", errors ? String(errors) : "", errors ? "count error" : "");
  set("ai", "", state.aiBusy ? "dot busy" : "");
}
