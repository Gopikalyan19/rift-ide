// Tiny global state + event bus (replaces React state / Zustand).
// Modules read `state` directly and call emit("event") after changing it.
// Panels subscribe with on("event", fn) and redraw themselves.

export const state = {
  mode: "demo",              // "server" (backend) | "local" (a folder on this device) | "demo" (browser storage)
  server: false,             // the backend answers (the agent needs it, even while a local folder is open)
  serverRoot: "",            // the backend's workspace folder, where the agent works
  local: true,               // this browser is on the computer running Rift (others log in with the access token)
  ephemeral: false,          // the server wipes its disk on restart (free hosting): push your work
  workspaceName: "workspace",
  pendingFolder: null,       // last local folder, waiting for permission to reopen
  tree: [],                  // [{ name, path, type: "file" | "dir", children? }]
  expanded: new Set(),       // folder paths that are open in the explorer
  selectedDir: "",           // where "New file" creates things
  tabs: [],                  // [{ path, content, saved }]
  active: null,              // path of the active tab
  cursor: { line: 1, col: 1, selected: 0 },

  problems: [],              // [{ path, message, severity: "error" | "warning" }]

  // layout (persisted)
  mobilePanel: "files",      // which panel is visible on phones
  sidebarView: "files",      // "files" | "search" | "scm" | "debug" | "extensions"
  panelTab: "terminal",      // bottom panel: "problems" | "output" | "terminal"
  panelMax: false,
  showSidebar: true,         // desktop toggles
  showPreview: false,
  showTerminal: false,       // the bottom panel
  showAI: false,             // the agent side bar (opens once you want it; the model arrives in step 10)
  sections: { open: true, workspace: true }, // explorer sections

  // settings (persisted)
  autoSave: false,
  wordWrap: true,            // long lines wrap instead of scrolling sideways (Alt+Z)
  aiMode: "agent",           // "agent" | "auto" | "ask" | "plan"
  aiAutoCommit: false,       // commit the agent's changes after each answer
  aiModel: "qwen2.5-coder:7b",
};

const handlers = new Map();

export function on(event, fn) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event).add(fn);
  return () => handlers.get(event).delete(fn);
}

export function emit(event, data) {
  handlers.get(event)?.forEach((fn) => fn(data));
}

export const activeTab = () => state.tabs.find((t) => t.path === state.active) ?? null;
export const isDirty = (tab) => tab.content !== tab.saved;
/** What a tab is called: a page's title, otherwise the file name. */
export const tabTitle = (tab) => tab.title ?? tab.path.split("/").pop();

/** Flat list of every file path in the tree. */
export function allFiles(nodes = state.tree, out = []) {
  for (const n of nodes) n.type === "dir" ? allFiles(n.children, out) : out.push(n.path);
  return out;
}
