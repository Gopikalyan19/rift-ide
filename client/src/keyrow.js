// Phone key row: the symbols and keys phone keyboards make hard to reach.
// Shown above the keyboard while the editor has focus (body.typing).
import { indentMore, indentLess, cursorCharLeft, cursorCharRight, cursorLineUp, cursorLineDown, undo, redo } from "@codemirror/commands";
import { getView } from "./panels/editor.js";
import { icon } from "./icons.js";
import { saveFile } from "./files.js";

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

export function initKeyrow(el) {
  el.innerHTML = KEYS.map(
    (k, i) => `<button data-k="${i}" class="${k.wide ? "wide" : ""}" title="${k.title ?? ""}">${k.html ?? k.label}</button>`
  ).join("");

  // pointerdown + preventDefault keeps focus (and the keyboard) on the editor
  el.addEventListener("pointerdown", (e) => {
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
