// Lucide icons as inline SVG. Only the icons we use are imported, to keep the bundle small.
import {
  createElement,
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, AtSign, Bell, Blocks, Braces, Bug, Check, ChevronDown,
  ChevronRight, ChevronUp, ChevronsDownUp, CircleUser, CircleX, Clock, Code, Columns2, Command, Copy,
  Cpu, Ellipsis, Eraser, ExternalLink, Eye, File, FileCode, FilePlus, FileText, Files, Folder,
  FolderOpen, FolderPlus, GitBranch, Globe, Image, Infinity as InfinityIcon, Info, ListChecks,
  Download, Lightbulb, Maximize2, Radio, Server, Menu, MessageSquare, Minus, Monitor, Moon, TextWrap, PanelBottom, PanelLeft, PanelRight, Palette, Pencil, Play, Plus, Redo2, RefreshCw,
  RotateCw, Save, Search, Send, Settings, Sparkles, SquarePen, Terminal, Trash,
  TriangleExclamationPoint, Undo2, X, Zap, CaseSensitive, WholeWord, Regex, Replace, ReplaceAll, ChevronsUpDown, Lock, Smartphone, LogOut,
} from "lucide";

const ICONS = {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, AtSign, Bell, Blocks, Braces, Bug, Check, ChevronDown,
  ChevronRight, ChevronUp, ChevronsDownUp, CircleUser, CircleX, Clock, Code, Columns2, Command, Copy,
  Cpu, Ellipsis, Eraser, ExternalLink, Eye, File, FileCode, FilePlus, FileText, Files, Folder,
  FolderOpen, FolderPlus, GitBranch, Globe, Image, Infinity: InfinityIcon, Info, ListChecks,
  Download, Lightbulb, Maximize2, Radio, Server, Menu, MessageSquare, Minus, Monitor, Moon, TextWrap, PanelBottom, PanelLeft, PanelRight, Palette, Pencil, Play, Plus, Redo2, RefreshCw,
  RotateCw, Save, Search, Send, Settings, Sparkles, SquarePen, Terminal, Trash,
  Warning: TriangleExclamationPoint, Undo2, X, Zap, CaseSensitive, WholeWord, Regex, Replace, ReplaceAll, ChevronsUpDown, Lock, Smartphone, LogOut,
};

// Claude's orange burst (not in Lucide): solid rays, wide at the centre and tapering to a point,
// with slightly uneven angles and lengths so it looks hand-drawn rather than like an asterisk.
const CLAUDE_RAYS = [
  [0, 10.6], [31, 9.2], [58, 10.2], [92, 8.9], [119, 10.4], [148, 9.4],
  [181, 10.5], [209, 8.8], [238, 10.1], [271, 9.3], [299, 10.6], [329, 9],
].map(([deg, len]) => {
  const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a), w = 0.9;
  const p = (x, y) => `${(12 + x).toFixed(2)} ${(12 + y).toFixed(2)}`;
  return `M${p(-c * w, -s * w)}L${p(s * len, -c * len)}L${p(c * w, s * w)}Z`;
}).join("");

// Gemini's four-pointed sparkle (not in Lucide), blue to purple; each copy needs its own gradient id
let gemId = 0;
const GEMINI = "M12 1.5C12.6 7 17 11.4 22.5 12 17 12.6 12.6 17 12 22.5 11.4 17 7 12.6 1.5 12 7 11.4 11.4 7 12 1.5Z";

// Antigravity's mark, from the logo the Antigravity IDE ships (extensions/agy/img/logo.svg)
const ANTIGRAVITY = "M89.6992 93.695C94.3659 97.195 101.366 94.8617 94.9492 88.445C75.6992 69.7783 79.7825 18.445 55.8659 18.445C31.9492 18.445 36.0325 69.7783 16.7825 88.445C9.78251 95.445 17.3658 97.195 22.0325 93.695C40.1159 81.445 38.9492 59.8617 55.8659 59.8617C72.7825 59.8617 71.6159 81.445 89.6992 93.695Z";

export function icon(name, size = 16, color) {
  if (name === "Antigravity")
    return `<svg width="${size}" height="${size}" viewBox="0 0 113 113" style="flex-shrink:0" fill="${color ?? "currentColor"}"><path d="${ANTIGRAVITY}"/></svg>`;
  if (name === "Gemini") {
    const id = `gem${++gemId}`;
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="flex-shrink:0">${color ? "" : `<defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#4f8ff7"/><stop offset=".55" stop-color="#7b6cf6"/><stop offset="1" stop-color="#c58af9"/></linearGradient></defs>`}<path d="${GEMINI}" fill="${color ?? `url(#${id})`}"/></svg>`;
  }
  if (name === "Claude")
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="flex-shrink:0" fill="${color ?? "#d97757"}" stroke="${color ?? "#d97757"}" stroke-width="1.1" stroke-linejoin="round"><path d="${CLAUDE_RAYS}"/><circle cx="12" cy="12" r="1.3"/></svg>`;
  const node = ICONS[name];
  if (!node) return "";
  const svg = createElement(node, { width: size, height: size, "stroke-width": 1.6 });
  svg.style.flexShrink = "0";
  if (color) svg.style.color = color;
  return svg.outerHTML;
}

/** Fill every element that has a data-icon attribute (once). */
export function renderIcons(root = document) {
  root.querySelectorAll("[data-icon]:not([data-icon-done])").forEach((el) => {
    el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon, Number(el.dataset.size) || 16));
    el.dataset.iconDone = "1";
  });
}

/** Icon + colour per file type (Seti-like colours, as in VS Code). */
const TYPES = {
  js: ["FileCode", "#cbcb41"], mjs: ["FileCode", "#cbcb41"], cjs: ["FileCode", "#cbcb41"], jsx: ["FileCode", "#519aba"],
  ts: ["FileCode", "#519aba"], tsx: ["FileCode", "#519aba"],
  html: ["Code", "#e37933"], htm: ["Code", "#e37933"],
  css: ["Palette", "#519aba"],
  json: ["Braces", "#cbcb41"],
  md: ["Info", "#519aba"], txt: ["FileText", "#cccccc"],
  py: ["FileCode", "#3572a5"],
  svg: ["Image", "#a074c4"], png: ["Image", "#a074c4"], jpg: ["Image", "#a074c4"], gif: ["Image", "#a074c4"],
};

export function fileIcon(path, size = 16) {
  const ext = path.split(".").pop().toLowerCase();
  const [name, color] = TYPES[ext] ?? ["File", "#9d9d9d"];
  return icon(name, size, color);
}

const LANGS = {
  js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript JSX", ts: "TypeScript", tsx: "TypeScript JSX",
  html: "HTML", htm: "HTML", css: "CSS", json: "JSON", md: "Markdown", py: "Python", svg: "SVG", txt: "Plain Text",
};
export const languageName = (path) => LANGS[path.split(".").pop().toLowerCase()] ?? "Plain Text";
