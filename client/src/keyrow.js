// Phone key row: the symbols and keys phone keyboards make hard to reach.
// Shown above the keyboard while the editor or the terminal has focus (body.typing); each gets its own keys.
import { indentMore, indentLess, cursorCharLeft, cursorCharRight, cursorLineUp, cursorLineDown, undo, redo } from "@codemirror/commands";
import { getView } from "./panels/editor.js";
import { icon } from "./icons.js";
import { saveFile } from "./files.js";
import { terminalKey } from "./panels/terminal.js";

const KEYS = [
  { label: "Tab", wide: true, run: (v) => indentMore(v) },
  { label: "⇤", title: "Outdent", run: (v) => indentLess(v) },
  { html: icon("Undo2", 17), title: "Undo", run: (v) => undo(v) },
  { html: icon("Redo2", 17), title: "Redo", run: (v) => redo(v) },
  { html: icon("ArrowLeft", 17), run: (v) => cursorCharLeft(v) },
  { html: icon("ArrowRight", 17), run: (v) => cursorCharRight(v) },
  { html: icon("ArrowUp", 17), run: (v) => cursorLineUp(v) },
  { html: icon("ArrowDown", 17), run: (v) => cursorLineDown(v) },
  ...["{", "}", "(", ")", "[", "]", "<", ">", "/", "=", ";", ":", '"', "'", "`", ".", ",", "_", "-", "+", "!", "&", "|", "$", "#"].map((ch) => ({ label: ch, insert: ch })),
  { label: "Save", wide: true, run: () => saveFile() },
];

// in the terminal: the keys a shell needs that phone keyboards don't have (sent as terminal escape codes)
const TERM_KEYS = [
  { label: "Esc", wide: true, send: "\x1b" },
  { label: "Tab", wide: true, send: "\t" },
  { label: "Ctrl", wide: true, send: "ctrl", ctrl: true },
  { label: "^C", wide: true, title: "Stop (Ctrl+C)", send: "\x03" },
  { html: icon("ArrowUp", 17), title: "Previous command", send: "\x1b[A" },
  { html: icon("ArrowDown", 17), title: "Next command", send: "\x1b[B" },
  { html: icon("ArrowLeft", 17), send: "\x1b[D" },
  { html: icon("ArrowRight", 17), send: "\x1b[C" },
  { label: "Home", wide: true, send: "\x1b[H" },
  { label: "End", wide: true, send: "\x1b[F" },
  ...["|", "-", "/", "~", ".", "*", ">", "&", "$", '"', "'", "=", ":", "\\"].map((ch) => ({ label: ch, send: ch })),
];

export function initKeyrow(el) {
  const btn = (k, attr) => `<button ${attr} class="${k.wide ? "wide" : ""}" title="${k.title ?? ""}"${k.ctrl ? " data-ctrl" : ""}>${k.html ?? k.label}</button>`;
  el.innerHTML = `<div class="kr kr-editor">${KEYS.map((k, i) => btn(k, `data-k="${i}"`)).join("")}</div>
    <div class="kr kr-term">${TERM_KEYS.map((k, i) => btn(k, `data-t="${i}"`)).join("")}</div>`;

  // pointerdown + preventDefault keeps focus (and the keyboard) on the editor
  el.addEventListener("pointerdown", (e) => {
    const t = e.target.closest("[data-t]");
    if (t) {
      e.preventDefault();
      terminalKey(TERM_KEYS[Number(t.dataset.t)].send);
      navigator.vibrate?.(5);
      return;
    }
    const b = e.target.closest("[data-k]");
    if (!b) return;
    e.preventDefault();
    const key = KEYS[Number(b.dataset.k)];
    const view = getView();
    if (!view) return;
    if (key.insert) view.dispatch(view.state.replaceSelection(key.insert), { scrollIntoView: true, userEvent: "input" });
    else key.run(view);
    navigator.vibrate?.(5);
  });
}
