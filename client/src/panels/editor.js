// CodeMirror 6 editor. One EditorView; each tab keeps its own EditorState,
// so undo history, cursor and scroll position survive switching tabs.
import { EditorView, basicSetup } from "codemirror";
import { EditorState, StateEffect, StateField, Compartment } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { indentUnit } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { state, on, emit, activeTab } from "../store.js";
import { updateContent } from "../files.js";
import { extname } from "../ui.js";
import { editorThemeFor } from "../editorTheme.js";
import { initWelcome } from "./welcome.js";
import { renderViewer } from "./viewer.js";
import { isEnabled, languageExtensionFor } from "../extensions.js";
import { lspExtension } from "../lsp.js";

let view;
let welcome;
let pageEl;          // container for page tabs (e.g. extension details)
let currentPath = null;
const states = new Map(); // path -> EditorState
const pages = new Map();  // path prefix -> render(el, tab)

/** Let a module draw a page tab (a tab whose path starts with `prefix`) in the editor area. */
export function registerPage(prefix, render) {
  pages.set(prefix, render);
}

// language support can be switched off from the Extensions view
const lang = new Compartment();
// dark / light theme follows Settings → Theme
const themeC = new Compartment();
const isLight = () => document.documentElement.dataset.theme === "light";

function languageFor(path) {
  const owner = languageExtensionFor(extname(path));
  if (owner && !isEnabled(owner)) return [];
  switch (extname(path)) {
    case "js": case "mjs": case "cjs": return javascript();
    case "jsx": return javascript({ jsx: true });
    case "ts": return javascript({ typescript: true });
    case "tsx": return javascript({ jsx: true, typescript: true });
    case "html": case "htm": return html();
    case "css": return css();
    case "json": return json();
    case "md": case "markdown": return markdown();
    case "py": return python();
    default: return [];
  }
}

// briefly highlight a line after jumping to it (search results)
const flash = StateEffect.define();
const flashField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flash)) deco = e.value === null ? Decoration.none : Decoration.set([Decoration.line({ class: "cm-reveal-line" }).range(e.value)]);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// word wrap can be switched on/off at runtime (View → Word Wrap, Alt+Z)
const wrap = new Compartment();
const wrapExt = () => (state.wordWrap ? EditorView.lineWrapping : []);

function extensionsFor(path) {
  return [
    basicSetup,
    themeC.of(editorThemeFor(isLight())),
    lang.of(languageFor(path)),
    indentUnit.of("  "),
    EditorState.tabSize.of(2),
    wrap.of(wrapExt()),
    flashField,
    lspExtension(path), // language server: completion, hover, errors, F12 (lsp.js)
    EditorView.contentAttributes.of({ autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) updateContent(path, u.state.doc.toString());
      if (u.selectionSet || u.docChanged) reportCursor(u.state);
    }),
  ];
}

function reportCursor(s) {
  const head = s.selection.main.head;
  const line = s.doc.lineAt(head);
  state.cursor = {
    line: line.number,
    col: head - line.from + 1,
    selected: s.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0),
  };
  emit("cursor");
}

export function initEditor(host) {
  welcome = document.createElement("div");
  welcome.className = "welcome";
  host.appendChild(welcome);
  initWelcome(welcome); // start page: ask the agent, start actions, recent files, templates

  pageEl = document.createElement("div");
  pageEl.className = "page-host";
  pageEl.style.display = "none";
  host.appendChild(pageEl);

  view = new EditorView({ parent: host, state: EditorState.create({ doc: "" }) });

  // phone: show the key row while typing
  view.contentDOM.addEventListener("focus", () => document.body.classList.add("typing"));
  view.contentDOM.addEventListener("blur", () => setTimeout(() => {
    if (!view.hasFocus) document.body.classList.remove("typing");
  }, 120));

  on("active", show);
  on("closed", (path) => {
    states.delete(path);
    if (path === currentPath) currentPath = null;
  });
  on("renamed", ({ from, to }) => {
    if (states.has(from)) {
      const old = currentPath === from ? view.state : states.get(from);
      states.set(to, EditorState.create({ doc: old.doc, selection: old.selection, extensions: extensionsFor(to) }));
      states.delete(from);
    }
    if (currentPath === from) currentPath = null;
  });
  // file changed on disk (watch.js): swap in the new text, keeping undo history
  on("reloaded", (path) => {
    const tab = state.tabs.find((t) => t.path === path);
    if (tab?.binary) return path === currentPath && renderViewer(pageEl, tab);
    const doc = state.tabs.find((t) => t.path === path)?.content ?? "";
    const st = path === currentPath ? view.state : states.get(path);
    if (!st || st.doc.toString() === doc) return;
    const tr = { changes: { from: 0, to: st.doc.length, insert: doc } };
    if (path === currentPath) view.dispatch(tr);
    else states.set(path, st.update(tr).state);
  });
  on("reveal", ({ path, line, col, len }) => path === currentPath && revealLine(line, col, len));
  on("layout", () => view.requestMeasure());
  // an extension was enabled/disabled: re-apply language support to every open file
  // theme changed in Settings: re-theme every open file
  on("theme", () => {
    const effects = themeC.reconfigure(editorThemeFor(isLight()));
    for (const [p, st] of states) {
      if (p === currentPath) view.dispatch({ effects });
      else states.set(p, st.update({ effects }).state);
    }
    view.requestMeasure();
  });
  on("extensions", () => {
    for (const [p, st] of states) {
      const effects = lang.reconfigure(languageFor(p));
      if (p === currentPath) view.dispatch({ effects });
      else states.set(p, st.update({ effects }).state);
    }
  });
  on("settings", () => {
    const effects = wrap.reconfigure(wrapExt());
    if (currentPath) view.dispatch({ effects });
    for (const [p, s] of states) if (p !== currentPath) states.set(p, s.update({ effects }).state);
  });
  on("resize", () => view.requestMeasure());

  show();
}

function show() {
  if (currentPath && states.has(currentPath)) states.set(currentPath, view.state);

  const tab = activeTab();

  // page tabs (extension details…) replace the code editor
  const render = tab?.binary ? renderViewer : tab?.virtual && [...pages].find(([prefix]) => tab.path.startsWith(prefix))?.[1];
  pageEl.style.display = render ? "block" : "none";
  if (render) {
    welcome.style.display = "none";
    view.dom.style.setProperty("display", "none", "important");
    if (currentPath !== tab.path) pageEl.scrollTop = 0;
    currentPath = tab.path;
    render(pageEl, tab);
    return;
  }

  welcome.style.display = tab ? "none" : "flex";
  // CodeMirror's base theme sets `display: flex !important` on the editor, so a plain
  // `style.display = "none"` is ignored. An inline !important wins.
  if (tab) view.dom.style.removeProperty("display");
  else view.dom.style.setProperty("display", "none", "important");
  if (!tab) {
    currentPath = null;
    return;
  }
  if (tab.path === currentPath) return;

  let s = states.get(tab.path);
  if (!s) {
    s = EditorState.create({ doc: tab.content, extensions: extensionsFor(tab.path) });
    states.set(tab.path, s);
  }
  view.setState(s);
  currentPath = tab.path;
  reportCursor(s);
}

function revealLine(n, col, len) {
  const doc = view.state.doc;
  const line = doc.line(Math.max(1, Math.min(n, doc.lines)));
  const at = col == null ? line.from : Math.min(line.from + col, doc.length);
  view.dispatch({
    selection: { anchor: at, head: len ? Math.min(at + len, doc.length) : at }, // search results select the match
    effects: [EditorView.scrollIntoView(line.from, { y: "center" }), flash.of(line.from)],
  });
  view.focus();
  setTimeout(() => view.dispatch({ effects: flash.of(null) }), 1200);
}

/** Used by the phone key row, commands and (later) plugins. */
export const getView = () => (state.active ? view : null);
