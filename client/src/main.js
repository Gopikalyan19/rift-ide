import "@fontsource-variable/sora"; // UI font
import "@fontsource-variable/martian-mono/standard.css"; // code font (weight + width axes)
import "@xterm/xterm/css/xterm.css";
import "./style.css";

import { undo, redo, selectAll, selectLine } from "@codemirror/commands";
import { openSearchPanel, gotoLine, selectNextOccurrence } from "@codemirror/search";

import { state, on, emit, activeTab, isDirty, tabTitle } from "./store.js";
import { initApi } from "./api.js";
import { accountItems, openConnectPhone, logOut } from "./access.js";
import { renderIcons } from "./icons.js";
import { initLayout, showPanel, toggle, setSidebarView, setPanelTab, toggleMaximizePanel, saveLayout, isPhone } from "./layout.js";
import { register, run, initCommands } from "./commands.js";
import { initMenubar } from "./menubar.js";
import { openPalette } from "./palette.js";
import { initStatusbar } from "./statusbar.js";
import { initKeyrow } from "./keyrow.js";
import { initNav, back, forward, canBack, canForward } from "./nav.js";
import { choose } from "./dialog.js";
import {
  refreshTree, openFile, saveFile, saveAll, closeTab, closeOthers, createEntry, renameEntry, resetDemoFiles,
} from "./files.js";
import { initExplorer, collapseAll } from "./panels/explorer.js";
import { initSearch, focusSearch, refresh as searchRefresh, clearResults as searchClear, collapseAll as searchCollapse, toggleReplace as searchToggleReplace } from "./panels/search.js";
import { initViews } from "./panels/views.js";
import { initTabs } from "./panels/tabs.js";
import { initEditor, getView } from "./panels/editor.js";
import { initPreview, reloadPreview, openExternal } from "./panels/preview.js";
import { initTerminal, clearTerminal } from "./panels/terminal.js";
import { initOutput, clearOutput } from "./panels/output.js";
import { initAI } from "./panels/ai.js";
import { initRun, startRun, stopRun, runState, appUrl } from "./run.js";
import { initWatch } from "./watch.js";
import { toast, showMenu, extname } from "./ui.js";
import { logo, NAME, TAGLINE, VERSION } from "./brand.js";
import {
  openFolder, openFileFromDevice, importFiles, saveAs, downloadFile, closeFolder, reopenFolder, restoreLastFolder,
} from "./workspace.js";
import { clearRecent } from "./panels/welcome.js";
import "./panels/extensions.js"; // registers extension detail pages
import { initLiveServer, goLive, setLive, live } from "./liveServer.js";
import { applySettings, openSettings, toggleTheme, downloadWorkspaceZip, isLightTheme } from "./settings.js";

const $ = (sel) => document.querySelector(sel);
const hasTab = () => !!state.active;
/** Run a CodeMirror command on the active editor. */
const cm = (fn) => () => {
  const v = getView();
  if (v) { fn(v); v.focus(); }
};
/** Open a menu next to a button (activity bar, editor actions). */
const menuAt = (selector, items, above = false) => {
  const r = $(selector).getBoundingClientRect();
  showMenu(above ? r.right + 4 : r.left, above ? r.bottom : r.bottom + 2, items);
  if (above) {
    const m = $("#menu");
    m.style.top = `${Math.max(8, r.bottom - m.getBoundingClientRect().height)}px`;
  }
};

function registerCommands() {
  const cmds = [
    // ── palette
    { id: "palette.files", title: "Go to File…", menuTitle: "Go to File…", icon: "Search", keys: "Ctrl+P", run: () => openPalette("") },
    { id: "palette.commands", title: "Show All Commands", menuTitle: "Command Palette…", icon: "Command", keys: ["Ctrl+Shift+P", "Ctrl+K"], run: () => openPalette(">") },

    // ── file
    { id: "file.new", title: "New File…", icon: "FilePlus", keys: "Alt+N", run: () => createEntry("file") },
    { id: "file.newFolder", title: "New Folder…", icon: "FolderPlus", run: () => createEntry("dir") },
    { id: "file.openFile", title: "Open File…", icon: "File", keys: "Ctrl+O", run: () => openFileFromDevice() },
    { id: "file.openFolder", title: "Open Folder…", icon: "FolderOpen", keys: "Ctrl+Alt+O", run: () => openFolder() },
    { id: "file.import", title: "Import Files…", icon: "Download", run: () => importFiles() },
    { id: "file.saveAs", title: "Save As…", icon: "Save", keys: "Ctrl+Shift+S", when: hasTab, run: () => saveAs() },
    { id: "file.download", title: "Download File", icon: "Download", when: hasTab, run: () => downloadFile() },
    { id: "file.closeFolder", title: "Close Folder", icon: "X", when: () => state.mode === "local", disabledHint: "No folder is open", run: () => closeFolder() },
    { id: "settings.open", title: "Settings", icon: "Settings", keys: "Ctrl+,", run: () => openSettings() },
    { id: "view.toggleTheme", title: "Toggle Light / Dark Theme", icon: "Eye", keys: "Ctrl+Alt+T", checked: () => isLightTheme(), run: () => toggleTheme() },
    { id: "file.downloadZip", title: "Download Workspace (.zip)", icon: "Download", run: () => downloadWorkspaceZip() },
    { id: "file.clearRecent", title: "Clear Recently Opened…", icon: "Trash", run: () => clearRecent() },
    { id: "file.reopenFolder", title: "Reopen Last Folder", icon: "FolderOpen", hideWhenDisabled: true, when: () => !!state.pendingFolder, run: () => reopenFolder(state.pendingFolder) },
    { id: "file.save", title: "Save", icon: "Save", keys: "Ctrl+S", when: hasTab, run: () => saveFile() },
    { id: "file.saveAll", title: "Save All", icon: "Save", keys: "Ctrl+Alt+S", run: () => saveAll() },
    { id: "file.close", title: "Close Editor", icon: "X", keys: "Alt+W", when: hasTab, run: () => closeTab() },
    { id: "file.closeAll", title: "Close All Editors", icon: "X", when: hasTab, run: async () => { for (const t of [...state.tabs]) await closeTab(t.path); } },
    {
      id: "settings.autoSave", title: "Auto Save", icon: "Settings", checked: () => state.autoSave,
      run: () => {
        state.autoSave = !state.autoSave;
        saveLayout();
        emit("settings");
        toast(`Auto Save ${state.autoSave ? "on" : "off"}`);
        if (state.autoSave) saveAll();
      },
    },
    { id: "demo.reset", title: "Reset Demo Files…", icon: "RotateCw", when: () => state.mode === "demo", run: () => resetDemoFiles() },

    // ── edit / selection (CodeMirror already handles these keys; `shortcut` is display only)
    { id: "edit.undo", title: "Undo", icon: "Undo2", shortcut: "Ctrl+Z", when: hasTab, run: cm(undo) },
    { id: "edit.redo", title: "Redo", icon: "Redo2", shortcut: "Ctrl+Y", when: hasTab, run: cm(redo) },
    { id: "edit.find", title: "Find", icon: "Search", shortcut: "Ctrl+F", when: hasTab, run: cm(openSearchPanel) },
    { id: "edit.replace", title: "Replace", icon: "Search", shortcut: "Ctrl+H", when: hasTab, run: cm(openSearchPanel) },
    { id: "edit.selectAll", title: "Select All", shortcut: "Ctrl+A", when: hasTab, run: cm(selectAll) },
    { id: "edit.selectLine", title: "Expand Line Selection", shortcut: "Ctrl+L", when: hasTab, run: cm(selectLine) },
    { id: "edit.selectNext", title: "Add Next Occurrence", shortcut: "Ctrl+D", when: hasTab, run: cm(selectNextOccurrence) },

    // ── view
    { id: "view.sidebar", title: "Toggle Primary Side Bar", icon: "PanelLeft", keys: "Ctrl+B", run: () => toggle("sidebar") },
    { id: "view.explorer", title: "Explorer", icon: "Files", keys: "Ctrl+Shift+E", run: () => setSidebarView("files") },
    { id: "view.search", title: "Search", icon: "Search", keys: "Ctrl+Shift+F", run: () => { setSidebarView("search"); focusSearch(); } },
    { id: "search.replace", title: "Replace in Files", icon: "Replace", keys: "Ctrl+Shift+H", run: () => { setSidebarView("search"); focusSearch({ replace: true }); } },
    { id: "search.refresh", title: "Search: Refresh", icon: "RefreshCw", run: () => searchRefresh() },
    { id: "search.clear", title: "Search: Clear Search Results", icon: "Eraser", run: () => searchClear() },
    { id: "search.collapse", title: "Search: Collapse / Expand All", icon: "ChevronsDownUp", run: () => searchCollapse() },
    { id: "search.toggleReplace", title: "Search: Toggle Replace", icon: "Replace", run: () => { setSidebarView("search"); searchToggleReplace(); } },
    { id: "view.scm", title: "Source Control", icon: "GitBranch", keys: "Ctrl+Shift+G", run: () => setSidebarView("scm") },
    { id: "view.debug", title: "Run and Debug", icon: "Bug", keys: "Ctrl+Shift+D", run: () => setSidebarView("debug") },
    { id: "view.extensions", title: "Extensions", icon: "Blocks", keys: "Ctrl+Shift+X", run: () => setSidebarView("extensions") },
    { id: "view.terminal", title: "Terminal", icon: "Terminal", keys: ["Ctrl+J", "Ctrl+`"], run: () => (state.showTerminal && state.panelTab === "terminal" && !isPhone() ? toggle("terminal") : setPanelTab("terminal")) },
    { id: "view.output", title: "Output", icon: "FileText", run: () => setPanelTab("output") },
    { id: "view.problems", title: "Problems", icon: "CircleX", keys: "Ctrl+Shift+M", run: () => setPanelTab("problems") },
    { id: "view.preview", title: "Open Preview to the Side", icon: "Columns2", keys: "Ctrl+Shift+V", run: () => toggle("preview") },
    { id: "view.ai", title: "Toggle Agent", icon: "Sparkles", keys: "Ctrl+Shift+A", run: () => toggle("ai") },
    {
      id: "ai.claude", title: "Open in Claude Code", icon: "Claude", keys: "Ctrl+Escape",
      run: () => { // like the VS Code extension's button: the Agent panel, on Claude Code
        state.aiModel = "claude-code:default";
        saveLayout();
        if (!state.showAI) toggle("ai");
        emit("settings");
        document.querySelector("#ai textarea")?.focus();
      },
    },
    {
      id: "ai.antigravity", title: "Open in Antigravity", icon: "Antigravity",
      run: () => { // same as the Claude button, on Antigravity (Gemini) when it's installed
        state.aiModel = "antigravity:default";
        saveLayout();
        if (!state.showAI) toggle("ai");
        emit("settings");
        document.querySelector("#ai textarea")?.focus();
      },
    },
    { id: "panel.maximize", title: "Maximize Panel Size", icon: "ChevronUp", checked: () => state.panelMax, run: () => toggleMaximizePanel() },
    { id: "panel.clear", title: "Clear Panel", icon: "Eraser", run: () => (state.panelTab === "output" ? clearOutput() : clearTerminal()) },

    // ── go
    { id: "nav.back", title: "Go Back", icon: "ArrowLeft", keys: "Alt+ArrowLeft", when: canBack, run: () => back() },
    { id: "nav.forward", title: "Go Forward", icon: "ArrowRight", keys: "Alt+ArrowRight", when: canForward, run: () => forward() },
    { id: "go.line", title: "Go to Line…", icon: "ArrowDown", keys: "Ctrl+G", when: hasTab, run: cm(gotoLine) },

    // ── run
    // ── Live Server extension
    { id: "live.start", title: "Live Server: Go Live (open in browser)", icon: "Radio", keys: "Alt+L", run: () => goLive() },
    { id: "live.open", title: "Live Server: Open in Browser", icon: "ExternalLink", when: () => live.enabled, hideWhenDisabled: true, run: () => goLive() },
    { id: "live.stop", title: "Live Server: Stop", icon: "Power", when: () => live.supported && live.enabled, hideWhenDisabled: true, run: () => setLive(false) },
    {
      id: "run.start", title: "Run Without Debugging", icon: "Play", keys: "Ctrl+F5",
      run: () => {
        const tab = activeTab();
        if (state.mode !== "server" && tab && /^(html?|md|svg|json)$/.test(extname(tab.path))) return showPanel("preview");
        if (runState.running) return toast("Already running. Stop it first (Shift+F5).");
        startRun(setPanelTab);
      },
    },
    { id: "run.debug", title: "Start Debugging", icon: "Bug", keys: "F5", run: () => toast("The debugger arrives in step 13 of the build guide.") },
    { id: "run.stop", title: "Stop", icon: "X", keys: "Shift+F5", when: () => runState.running, disabledHint: "Nothing is running", run: () => stopRun() },
    { id: "run.open", title: "Open Running App in Browser", icon: "ExternalLink", when: () => !!appUrl(), hideWhenDisabled: true, run: () => window.open(appUrl(), "_blank", "noopener") },
    { id: "terminal.new", title: "New Terminal", icon: "Terminal", keys: "Ctrl+Shift+`", run: () => setPanelTab("terminal") },
    { id: "terminal.clear", title: "Clear Terminal", icon: "Eraser", run: () => clearTerminal() },

    // ── explorer
    { id: "explorer.collapse", title: "Collapse Folders in Explorer", icon: "ChevronsDownUp", run: () => collapseAll() },
    { id: "explorer.refresh", title: "Refresh Explorer", icon: "RefreshCw", run: () => refreshTree() },
    { id: "explorer.rename", title: "Rename File…", icon: "Pencil", keys: "F2", when: hasTab, run: () => renameEntry(state.active) },

    // ── preview
    { id: "preview.reload", title: "Reload Preview", icon: "RotateCw", run: () => reloadPreview() },
    { id: "preview.external", title: "Open Preview in Browser", icon: "ExternalLink", run: () => openExternal() },

    // ── menus behind icons
    {
      id: "menu.editor", hidden: true, run: () => menuAt('[data-command="menu.editor"]', [
        { label: "Save", keys: "Ctrl+S", disabled: !hasTab(), run: () => saveFile() },
        { label: "Save All", keys: "Ctrl+Alt+S", run: () => saveAll() },
        "-",
        { label: "Close", keys: "Alt+W", disabled: !hasTab(), run: () => closeTab() },
        { label: "Close Others", disabled: state.tabs.length < 2, run: () => closeOthers(state.active) },
        { label: "Close All", disabled: !hasTab(), run: () => run("file.closeAll") },
        "-",
        { label: "Reveal in Explorer", disabled: !hasTab(), run: () => { setSidebarView("files"); emit("tree"); } },
      ]),
    },
    {
      id: "menu.manage", hidden: true, run: () => menuAt('[data-command="menu.manage"]', [
        { label: "Settings", keys: "Ctrl+,", run: () => openSettings() },
        { label: isLightTheme() ? "Dark Theme" : "Light Theme", keys: "Ctrl+Alt+T", run: () => toggleTheme() },
        "-",
        { label: "Command Palette…", keys: "Ctrl+Shift+P", run: () => openPalette(">") },
        "-",
        { label: "Auto Save", checked: state.autoSave, run: () => run("settings.autoSave") },
        { label: "Keyboard Shortcuts", run: () => openPalette(">") },
        "-",
        { label: "Reset Demo Files…", disabled: state.mode !== "demo", run: () => resetDemoFiles() },
      ], true),
    },
    {
      id: "menu.account", hidden: true, run: () => menuAt('[data-command="menu.account"]', accountItems(), true),
    },
    { id: "access.connect", title: "Connect Your Phone…", icon: "Smartphone", when: () => state.server, disabledHint: "Needs the Rift backend", run: () => openConnectPhone() },
    { id: "access.logout", title: "Log Out of This Device", icon: "LogOut", when: () => state.server && !state.local, disabledHint: "This computer never needs a login", run: () => logOut() },

    // ── help
    { id: "help.shortcuts", title: "Keyboard Shortcuts Reference", icon: "Command", run: () => openPalette(">") },
    {
      id: "help.about", title: "About Rift", icon: "Info",
      run: () => choose({
        title: `${NAME} ${VERSION}: ${TAGLINE}`,
        message: `A personal, browser-based IDE you're building yourself. Mode: ${state.mode === "server" ? "connected to backend" : "demo (browser storage)"}. Editor: CodeMirror 6 · Terminal: xterm.js.`,
        buttons: [{ id: "ok", label: "OK", variant: "primary" }],
      }),
    },

    // ── focus
    {
      id: "view.zen", title: "Toggle Zen Mode", icon: "Maximize2", keys: "Ctrl+Alt+Z",
      checked: () => document.body.classList.contains("zen"),
      run: () => {
        const on = document.body.classList.toggle("zen");
        if (on) toast("Zen mode. Press Esc to exit.");
        emit("layout");
        getView()?.focus();
      },
    },
    {
      id: "view.wordWrap", title: "Word Wrap", icon: "TextWrap", keys: "Alt+Z", checked: () => state.wordWrap,
      run: () => {
        state.wordWrap = !state.wordWrap;
        saveLayout();
        emit("settings");
        toast(`Word wrap ${state.wordWrap ? "on" : "off"}`);
      },
    },
    { id: "view.zenExit", hidden: true, keys: "Escape", when: () => document.body.classList.contains("zen"), run: () => run("view.zen") },
  ];
  cmds.forEach(register);
}

function syncSaveButton() {
  const tab = activeTab();
  $("#btn-save").classList.toggle("dirty", !!tab && isDirty(tab));
  // command center reads like VS Code's window title: "file — workspace"
  const ws = state.mode === "local" ? state.workspaceName : "workspace";
  $("#cc-label").textContent = tab ? `${tabTitle(tab)} — ${ws}` : ws;
  document.title = tab ? `${isDirty(tab) ? "● " : ""}${tabTitle(tab)} — ${NAME}` : NAME;
}

async function start() {
  $("#brand").innerHTML = logo(17);
  renderIcons();
  registerCommands();
  initCommands();
  initMenubar($("#menubar"));
  initNav();

  initExplorer($("#explorer"));
  initSearch($("#search"));
  initViews({ scm: $("#scm"), debug: $("#debug"), extensions: $("#extensions") });
  initTabs($("#tabs"), $("#breadcrumbs"));
  initEditor($("#editor"));
  initPreview($("#preview"));
  initTerminal($("#terminal"));
  initOutput($("#output"), $("#problems"));
  initAI($("#ai"));
  initRun();
  initWatch();
  initStatusbar($("#statusbar"));
  initKeyrow($("#keyrow"));

  on("tabs", syncSaveButton);
  on("active", syncSaveButton);
  on("workspace", syncSaveButton);

  window.addEventListener("beforeunload", (e) => {
    if (state.tabs.some(isDirty)) e.preventDefault();
  });

  await initApi();
  // reopen the folder from last time, if the browser allows it. Never let a slow or
  // unavailable browser database (some phones, private mode) hold up startup.
  await Promise.race([restoreLastFolder().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
  initLayout();
  await refreshTree();

  // Deep links: ?open=index.html&panel=preview&cmd=view.search  (handy for phone bookmarks)
  const params = new URLSearchParams(location.search);
  // Nothing opens automatically: Rift starts on the start page (desktop) or the Explorer (phone).
  if (params.get("open")) await openFile(params.get("open"));
  if (params.get("panel")) showPanel(params.get("panel"));
  if (params.get("cmd")) run(params.get("cmd"));

}

/** Fade out the boot screen (safe to call more than once). */
function hideBoot() {
  const boot = $("#boot");
  if (!boot || boot.classList.contains("done")) return;
  boot.classList.add("done");
  setTimeout(() => boot.remove(), 400);
}

// A /live/… address opened before the Live Server was installed lands on Rift itself.
// Install the server, then reload: the page is then served from the workspace.
if (location.pathname.startsWith(`${import.meta.env.BASE_URL}live/`)) {
  document.body.innerHTML = `<p style="font:14px system-ui;color:#8a8a9e;padding:2rem;background:#0d0d12;margin:0;min-height:100vh">Starting Rift Live Server…</p>`;
  navigator.serviceWorker?.register(`${import.meta.env.BASE_URL}sw.js`, { scope: `${import.meta.env.BASE_URL}live/` })
    .then(() => navigator.serviceWorker.ready)
    .then(() => location.reload());
} else {
  // Safety net: the boot screen always clears, even if something at startup is slow or fails.
  setTimeout(hideBoot, 4000);
  boot();
}

function boot() {
  applySettings(); // theme + fonts before anything is drawn
  initLiveServer().catch(() => {});
  start()
    .catch((e) => {
      console.error(e);
      toast(`Something went wrong while starting: ${e.message}`, true);
    })
    .finally(() => setTimeout(hideBoot, 350)); // short pause so the logo doesn't flicker
}
