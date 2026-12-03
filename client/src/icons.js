// Lucide icons as inline SVG. Only the icons we use are imported, to keep the bundle small.
import {
  createElement,
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, AtSign, Bell, Blocks, Braces, Bug, Check, ChevronDown,
  ChevronRight, ChevronUp, ChevronsDownUp, CircleUser, CircleX, Clock, Code, Columns2, Command, Copy,
  Cpu, Ellipsis, Eraser, ExternalLink, Eye, File, FileCode, FilePlus, FileText, Files, Folder,
  FolderOpen, FolderPlus, GitBranch, Globe, Image, Infinity as InfinityIcon, Info, ListChecks,
  Download, Lightbulb, Maximize2, Radio, Server, Menu, MessageSquare, Minus, Monitor, Moon, TextWrap, PanelBottom, PanelLeft, PanelRight, Palette, Pencil, Play, Plus, Redo2, RefreshCw,
  RotateCw, Save, Search, Send, Settings, Sparkles, SquarePen, Terminal, Trash,
  TriangleExclamationPoint, Undo2, X, Zap,
} from "lucide";

const ICONS = {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, AtSign, Bell, Blocks, Braces, Bug, Check, ChevronDown,
  ChevronRight, ChevronUp, ChevronsDownUp, CircleUser, CircleX, Clock, Code, Columns2, Command, Copy,
  Cpu, Ellipsis, Eraser, ExternalLink, Eye, File, FileCode, FilePlus, FileText, Files, Folder,
  FolderOpen, FolderPlus, GitBranch, Globe, Image, Infinity: InfinityIcon, Info, ListChecks,
  Download, Lightbulb, Maximize2, Radio, Server, Menu, MessageSquare, Minus, Monitor, Moon, TextWrap, PanelBottom, PanelLeft, PanelRight, Palette, Pencil, Play, Plus, Redo2, RefreshCw,
  RotateCw, Save, Search, Send, Settings, Sparkles, SquarePen, Terminal, Trash,
  Warning: TriangleExclamationPoint, Undo2, X, Zap,
};

// Claude's orange spark (not in Lucide): rays from the centre
const CLAUDE_RAYS = [0, 40, 80, 120, 160, 200, 240, 280, 320].map((a, i) => {
  const r = (a * Math.PI) / 180, len = i % 2 ? 8.5 : 10.5;
  return `M12 12L${(12 + len * Math.sin(r)).toFixed(2)} ${(12 - len * Math.cos(r)).toFixed(2)}`;
}).join("");

export function icon(name, size = 16, color) {
  if (name === "Claude")
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="flex-shrink:0" fill="none" stroke="${color ?? "#d97757"}" stroke-width="2.6" stroke-linecap="round"><path d="${CLAUDE_RAYS}"/></svg>`;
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
