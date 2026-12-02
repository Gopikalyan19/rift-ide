// Rift editor themes: "Rift" (dark) and "Rift Dawn" (light), built from one recipe.
// Violets and blues for structure (the light through the rift), cyan/teal for functions, sage/green for
// strings, and a single warm colour for numbers/constants so values stand out.
// Font size and width come from CSS variables, so the Settings page can change them live.
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const DARK = {
  bg: "#111117", text: "#c8ccd8", strong: "#eef0f6",
  lineNo: "#55556c", lineNoActive: "#c0c0d2", fold: "#7a7a92",
  cursor: "#b3a8ff",
  keyword: "#c3a6ff", storage: "#8fb4ff", string: "#a8d5a2", number: "#f6c177", func: "#5fd4f0",
  variable: "#d6dbe7", prop: "#9cc4e4", type: "#7fd6c2", tag: "#ff9580", attr: "#f5c98a", regexp: "#ff9580",
  comment: "#7a7a92", punct: "#8b93a8", invalid: "#f2777a",
  ui: { panel: "#16161e", field: "#18181f", button: "#1c1b27", line: "#272734", hairline: "#1b1b24", picked: "#24223a" },
  accent: "154 140 255", selection: "rgb(143 180 255 / 0.22)", activeLine: "rgb(170 185 255 / 0.04)",
};

const LIGHT = {
  bg: "#ffffff", text: "#2b2b36", strong: "#121218",
  lineNo: "#a3a3b4", lineNoActive: "#2b2b36", fold: "#8a8aa0",
  cursor: "#6a5af9",
  keyword: "#7c3aed", storage: "#2f5bd3", string: "#2e7d32", number: "#b45309", func: "#0e7490",
  variable: "#1f2533", prop: "#1d5fa8", type: "#0f766e", tag: "#c2410c", attr: "#8a5a00", regexp: "#c2410c",
  comment: "#7d7d92", punct: "#5f6475", invalid: "#c62828",
  ui: { panel: "#ffffff", field: "#f3f3f7", button: "#ededf2", line: "#d6d6df", hairline: "#e2e2e9", picked: "#dcd8fb" },
  accent: "106 90 249", selection: "rgb(106 90 249 / 0.18)", activeLine: "rgb(40 30 90 / 0.035)",
};

function build(c, dark) {
  const theme = EditorView.theme(
    {
      "&": { color: c.text, backgroundColor: c.bg, fontSize: "var(--code-size)" },
      // Martian Mono is a wide face: generous line height, and an adjustable width (Settings → Code font)
      ".cm-scroller": { fontFamily: "var(--font-mono)", fontStretch: "var(--code-stretch)", lineHeight: "1.75" },
      ".cm-content": { caretColor: c.cursor, padding: "6px 0 40vh" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: c.cursor, borderLeftWidth: "2px" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        { backgroundColor: `${c.selection} !important` },
      ".cm-activeLine": { backgroundColor: c.activeLine },
      ".cm-selectionMatch": { backgroundColor: `rgb(${c.accent} / 0.12)` },
      "&.cm-focused .cm-matchingBracket": { backgroundColor: `rgb(${c.accent} / 0.12)`, outline: `1px solid rgb(${c.accent} / 0.5)`, borderRadius: "2px" },

      ".cm-gutters": { backgroundColor: c.bg, color: c.lineNo, border: "none" },
      ".cm-lineNumbers .cm-gutterElement": { padding: "0 16px 0 14px", minWidth: "42px" },
      ".cm-activeLineGutter": { backgroundColor: "transparent", color: c.lineNoActive },
      ".cm-foldGutter .cm-gutterElement": { color: c.fold, padding: "0 4px 0 0" },
      ".cm-foldPlaceholder": { backgroundColor: `rgb(${c.accent} / 0.1)`, border: "none", color: c.text, padding: "0 5px", borderRadius: "4px" },

      ".cm-tooltip": { backgroundColor: c.ui.panel, border: `1px solid ${c.ui.line}`, borderRadius: "8px", boxShadow: dark ? "0 12px 32px rgb(0 0 0 / .5)" : "0 10px 28px rgb(20 20 40 / .14)", overflow: "hidden" },
      ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", padding: "4px" },
      ".cm-tooltip-autocomplete > ul > li": { padding: "1px 8px !important", lineHeight: "22px", borderRadius: "4px" },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: c.ui.picked, color: c.strong },
      ".cm-completionMatchedText": { textDecoration: "none", color: c.number, fontWeight: "600" },

      ".cm-panels": { backgroundColor: c.ui.panel, color: c.text },
      ".cm-panels.cm-panels-top": { borderBottom: `1px solid ${c.ui.hairline}` },
      ".cm-panels.cm-panels-bottom": { borderTop: `1px solid ${c.ui.hairline}` },
      ".cm-search": { padding: "8px 12px", fontFamily: "var(--font-ui)", fontSize: "12px" },
      ".cm-search input, .cm-search button, .cm-search label": { fontFamily: "var(--font-ui)", fontSize: "12px" },
      ".cm-textfield": { backgroundColor: c.ui.field, border: `1px solid ${c.ui.line}`, borderRadius: "5px", padding: "4px 8px", color: c.text },
      ".cm-textfield:focus": { borderColor: `rgb(${c.accent} / 0.6)`, outline: "none" },
      ".cm-button": { backgroundImage: "none", backgroundColor: c.ui.button, border: `1px solid ${c.ui.line}`, borderRadius: "5px", color: c.text, padding: "3px 10px" },
      ".cm-searchMatch": { backgroundColor: `rgb(${c.accent} / 0.2)` },
      ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: `rgb(${c.accent} / 0.42)` },
      ".cm-reveal-line": { backgroundColor: `rgb(${c.accent} / 0.12)` },
    },
    { dark }
  );

  const highlight = HighlightStyle.define([
    { tag: [t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.keyword], color: c.keyword },
    { tag: [t.definitionKeyword, t.modifier, t.self], color: c.storage },
    { tag: [t.string, t.special(t.string), t.character, t.attributeValue], color: c.string },
    { tag: [t.regexp], color: c.regexp },
    { tag: [t.number, t.unit, t.bool, t.null, t.atom], color: c.number },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: c.func },
    { tag: [t.variableName, t.definition(t.variableName), t.special(t.variableName)], color: c.variable },
    { tag: [t.propertyName], color: c.prop },
    { tag: [t.attributeName], color: c.attr },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.tagName)], color: c.type },
    { tag: [t.tagName], color: c.tag },
    { tag: [t.angleBracket], color: c.punct },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: c.comment, fontStyle: "italic" },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket, t.paren, t.squareBracket, t.brace], color: c.punct },
    { tag: [t.heading], color: c.strong, fontWeight: "700" },
    { tag: [t.strong], fontWeight: "700", color: c.strong },
    { tag: [t.emphasis], fontStyle: "italic", color: c.keyword },
    { tag: [t.link, t.url], color: c.storage, textDecoration: "underline" },
    { tag: [t.monospace], color: c.number },
    { tag: [t.quote], color: c.comment },
    { tag: [t.list], color: c.number },
    { tag: [t.meta, t.processingInstruction, t.documentMeta], color: c.comment },
    { tag: [t.invalid], color: c.invalid },
  ]);

  return [theme, syntaxHighlighting(highlight)];
}

export const riftTheme = build(DARK, true);
export const riftDawnTheme = build(LIGHT, false);
/** The editor theme matching the current page theme. */
export const editorThemeFor = (light) => (light ? riftDawnTheme : riftTheme);
