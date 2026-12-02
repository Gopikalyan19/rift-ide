// "Rift" editor theme.
// Violets and blues for structure (the light through the rift), cyan for functions, sage for strings,
// and a single warm peach for numbers/constants so values stand out.
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const c = {
  bg: "#111117",
  text: "#c5cad6",
  lineNo: "#3a3a4c",
  lineNoActive: "#b3b3c6",
  cursor: "#b3a8ff",
  keyword: "#c3a6ff",    // violet: keywords, control flow
  storage: "#8fb4ff",    // moon blue: const/let/function, tags
  string: "#a8d5a2",     // sage
  number: "#f6c177",     // warm peach
  func: "#5fd4f0",       // sky
  variable: "#d6dbe7",
  prop: "#9cc4e4",
  type: "#7fd6c2",       // teal
  tag: "#ff9580",        // coral
  attr: "#f5c98a",
  comment: "#5c5c74",
  punct: "#7d869b",
};

const theme = EditorView.theme(
  {
    // Martian Mono is a wide face, so it's set a touch smaller with more line height
    "&": { color: c.text, backgroundColor: c.bg, fontSize: "13px" },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.75" },
    ".cm-content": { caretColor: c.cursor, padding: "6px 0 40vh" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: c.cursor, borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      { backgroundColor: "rgb(143 180 255 / 0.2) !important" },
    ".cm-activeLine": { backgroundColor: "rgb(170 185 255 / 0.035)" },
    ".cm-selectionMatch": { backgroundColor: "rgb(143 180 255 / 0.12)" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "rgb(154 140 255 / 0.12)", outline: "1px solid rgb(154 140 255 / 0.45)", borderRadius: "2px" },

    ".cm-gutters": { backgroundColor: c.bg, color: c.lineNo, border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 16px 0 14px", minWidth: "42px" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: c.lineNoActive },
    ".cm-foldGutter .cm-gutterElement": { color: "#6b7388", padding: "0 4px 0 0" },
    ".cm-foldPlaceholder": { backgroundColor: "rgb(170 185 255 / 0.08)", border: "none", color: "#a9b0c2", padding: "0 5px", borderRadius: "4px" },

    ".cm-tooltip": { backgroundColor: "#16161e", border: "1px solid #272734", borderRadius: "8px", boxShadow: "0 12px 32px rgb(0 0 0 / .5)", overflow: "hidden" },
    ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", padding: "4px" },
    ".cm-tooltip-autocomplete > ul > li": { padding: "1px 8px !important", lineHeight: "22px", borderRadius: "4px" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#24223a", color: "#eef0f6" },
    ".cm-completionMatchedText": { textDecoration: "none", color: c.number, fontWeight: "600" },

    ".cm-panels": { backgroundColor: "#16161e", color: c.text },
    ".cm-panels.cm-panels-top": { borderBottom: "1px solid #1b1b24" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid #1b1b24" },
    ".cm-search": { padding: "8px 12px", fontFamily: "var(--font-ui)", fontSize: "12px" },
    ".cm-search input, .cm-search button, .cm-search label": { fontFamily: "var(--font-ui)", fontSize: "12px" },
    ".cm-textfield": { backgroundColor: "#18181f", border: "1px solid #272734", borderRadius: "5px", padding: "4px 8px", color: c.text },
    ".cm-textfield:focus": { borderColor: "rgb(154 140 255 / 0.45)", outline: "none" },
    ".cm-button": { backgroundImage: "none", backgroundColor: "#1c1b27", border: "1px solid #272734", borderRadius: "5px", color: c.text, padding: "3px 10px" },
    ".cm-searchMatch": { backgroundColor: "rgb(154 140 255 / 0.18)" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgb(154 140 255 / 0.42)" },
    ".cm-reveal-line": { backgroundColor: "rgb(154 140 255 / 0.1)" },
  },
  { dark: true }
);

const highlight = HighlightStyle.define([
  { tag: [t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.keyword], color: c.keyword },
  { tag: [t.definitionKeyword, t.modifier, t.self], color: c.storage },
  { tag: [t.string, t.special(t.string), t.character, t.attributeValue], color: c.string },
  { tag: [t.regexp], color: "#ff9580" },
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
  { tag: [t.heading], color: "#eef0f6", fontWeight: "700" },
  { tag: [t.strong], fontWeight: "700", color: "#eef0f6" },
  { tag: [t.emphasis], fontStyle: "italic", color: c.keyword },
  { tag: [t.link, t.url], color: c.storage, textDecoration: "underline" },
  { tag: [t.monospace], color: c.number },
  { tag: [t.quote], color: c.comment },
  { tag: [t.list], color: c.number },
  { tag: [t.meta, t.processingInstruction, t.documentMeta], color: c.comment },
  { tag: [t.invalid], color: "#f2777a" },
]);

export const riftTheme = [theme, syntaxHighlighting(highlight)];
