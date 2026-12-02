// Command registry + keyboard shortcuts. Buttons, the palette and shortcuts all run commands by id.

const commands = new Map();

/** cmd: { id, title, icon?, keys?: "Ctrl+Shift+P", when?: () => boolean, run } */
export function register(cmd) {
  commands.set(cmd.id, cmd);
}

export function run(id) {
  const cmd = commands.get(id);
  if (cmd && (!cmd.when || cmd.when())) cmd.run();
}

export const getCommand = (id) => commands.get(id);

export const listCommands = () => [...commands.values()].filter((c) => c.title && (!c.when || c.when()));

function comboOf(e) {
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (!["Control", "Shift", "Alt", "Meta"].includes(key)) parts.push(key);
  return parts.join("+");
}

export function initCommands() {
  // capture phase: runs before CodeMirror, so shortcuts work inside the editor too
  window.addEventListener(
    "keydown",
    (e) => {
      if (document.querySelector(".overlay")) return; // dialogs/palette handle their own keys
      const combo = comboOf(e);
      for (const cmd of commands.values()) {
        const keys = Array.isArray(cmd.keys) ? cmd.keys : [cmd.keys];
        if (keys.includes(combo) && (!cmd.when || cmd.when())) {
          e.preventDefault();
          e.stopPropagation();
          cmd.run();
          return;
        }
      }
    },
    true
  );

  // any element with data-command="id" runs that command on click
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-command]");
    if (el) run(el.dataset.command);
  });
}

/** Shortcut text for display ("Ctrl+Shift+P" → "Ctrl Shift P"). */
export const keysLabel = (cmd) => {
  // `shortcut` is display-only (for keys the editor already handles itself, like Ctrl+Z)
  const k = cmd.shortcut ?? (Array.isArray(cmd.keys) ? cmd.keys[0] : cmd.keys);
  return k ? k.replaceAll("+", " ") : "";
};
