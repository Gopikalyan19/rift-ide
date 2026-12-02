// Title-bar menus (File, Edit, Selection, View, Go, Run, Terminal, Help), like VS Code.
// Each item runs a registered command, so menus, shortcuts and the palette always agree.
import { run, getCommand, keysLabel } from "./commands.js";
import { showMenu, hideMenu, menuOpen, esc } from "./ui.js";

// "-" = separator; string = command id; object = custom item
const MENUS = {
  File: ["file.new", "file.newFolder", "-", "file.openFile", "file.openFolder", "file.reopenFolder", "file.import", "file.clearRecent", "-", "file.save", "file.saveAs", "file.saveAll", "file.download", "file.downloadZip", "-", "settings.autoSave", "-", "file.close", "file.closeAll", "file.closeFolder", "-", "demo.reset"],
  Edit: ["edit.undo", "edit.redo", "-", "edit.find", "edit.replace", "-", "view.search"],
  Selection: ["edit.selectAll", "edit.selectLine", "edit.selectNext"],
  View: ["palette.commands", "-", "view.explorer", "view.search", "view.scm", "view.debug", "view.extensions", "-", "view.terminal", "view.output", "view.problems", "-", "view.preview", "view.ai", "view.sidebar", "panel.maximize", "-", "view.wordWrap", "view.zen", "-", "view.toggleTheme", "settings.open"],
  Go: ["nav.back", "nav.forward", "-", "palette.files", "go.line"],
  Run: ["live.start", "live.stop", "-", "run.start", "run.debug", "-", "run.stop", "run.open"],
  Terminal: ["terminal.new", "terminal.clear"],
  Help: ["palette.commands", "help.shortcuts", "-", "help.about"],
};

let openName = null;

export function initMenubar(el) {
  el.innerHTML = Object.keys(MENUS).map((name) => `<button data-menu="${name}">${esc(name)}</button>`).join("");

  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-menu]");
    if (!b) return;
    if (openName === b.dataset.menu) return hideMenu();
    open(b);
  });
  // once a menu is open, hovering another title switches to it (like a native menu bar)
  el.addEventListener("pointerover", (e) => {
    const b = e.target.closest("[data-menu]");
    if (b && openName && openName !== b.dataset.menu && menuOpen()) open(b);
  });

  // Tablets / small laptops: one "≡" button lists the menus (VS Code's compact menu)
  const compact = document.getElementById("menu-compact");
  compact.dataset.menu = "__compact";
  compact.addEventListener("click", () => {
    if (openName === "__compact") return hideMenu();
    const r = compact.getBoundingClientRect();
    openName = "__compact";
    showMenu(r.left, r.bottom + 2, Object.keys(MENUS).map((name) => ({
      label: name,
      run: () => setTimeout(() => open(compact, name)), // open the chosen menu in the same spot
    })), { onClose: () => (openName = null) });
  });
}

function open(button, name = button.dataset.menu) {
  const items = MENUS[name]
    .map((id) => {
      if (id === "-") return "-";
      const cmd = getCommand(id);
      if (!cmd) return null;
      const enabled = !cmd.when || cmd.when();
      if (!enabled && cmd.hideWhenDisabled) return null;
      return {
        label: cmd.menuTitle ?? cmd.title,
        keys: keysLabel(cmd).replaceAll(" ", "+"),
        checked: cmd.checked?.() ?? undefined,
        disabled: !enabled,
        title: !enabled ? cmd.disabledHint : undefined,
        run: () => run(id),
      };
    })
    .filter(Boolean)
    .filter((it, i, arr) => !(it === "-" && (i === 0 || arr[i - 1] === "-" || i === arr.length - 1)));

  document.querySelectorAll("[data-menu]").forEach((b) => b.classList.toggle("open", b === button));
  openName = name;
  const r = button.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, items, {
    onClose: () => {
      openName = null;
      document.querySelectorAll("[data-menu]").forEach((b) => b.classList.remove("open"));
    },
  });
}
