// xterm.js terminal. With the backend running it connects to /ws/terminal (a real shell);
// in demo mode it explains that a backend is needed.
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { state, on } from "../store.js";

let host, term, fit, ws;

// light theme ("Rift Dawn") colours for the terminal; dark ones are set when it's created
const LIGHT_THEME = {
  background: "#f4f4f7", foreground: "#2b2b36", cursor: "#6a5af9", cursorAccent: "#f4f4f7",
  selectionBackground: "rgba(106,90,249,0.22)",
  black: "#2b2b36", brightBlack: "#6b6b80", red: "#c62828", brightRed: "#e53935",
  green: "#2e7d32", brightGreen: "#388e3c", yellow: "#a15c00", brightYellow: "#b26a00",
  blue: "#2f5bd3", brightBlue: "#4169e1", magenta: "#7c3aed", brightMagenta: "#8b5cf6",
  cyan: "#0e7490", brightCyan: "#0891b2", white: "#d6d6df", brightWhite: "#ffffff",
};
let darkTheme = null;
const applyTheme = () => {
  if (!term) return;
  darkTheme ??= term.options.theme;
  term.options.theme = document.documentElement.dataset.theme === "light" ? LIGHT_THEME : darkTheme;
};

export function initTerminal(el) {
  host = el;
  on("theme", applyTheme);
  on("layout", () => requestAnimationFrame(start));
  on("resize", () => requestAnimationFrame(resize));
  new ResizeObserver(() => resize()).observe(host);
}

export function clearTerminal() {
  term?.clear();
}

const visible = () => host.offsetParent !== null && host.clientWidth > 0;

function start() {
  if (term || !visible()) return; // created lazily the first time it's shown
  term = new Terminal({
    cursorBlink: true,
    fontSize: matchMedia("(max-width: 767px)").matches ? 12 : 13,
    lineHeight: 1.35,
    fontFamily: '"Martian Mono Variable", "Cascadia Code", Consolas, monospace',
    theme: {
      background: "#0d0d12",
      foreground: "#c5cad6",
      cursor: "#b3a8ff",
      cursorAccent: "#0d0d12",
      selectionBackground: "rgba(154,140,255,0.28)",
      black: "#1c2029", brightBlack: "#5a6175",
      red: "#f2777a", brightRed: "#ff9a9c",
      green: "#a8d5a2", brightGreen: "#c4e8bf",
      yellow: "#f2b55c", brightYellow: "#ffd28f",
      blue: "#8f9bff", brightBlue: "#b3baff",
      magenta: "#c3a6ff", brightMagenta: "#dccaff",
      cyan: "#5fd4f0", brightCyan: "#9be6f7",
      white: "#c5cad6", brightWhite: "#eef0f6",
    },
  });
  fit = new FitAddon();
  term.loadAddon(fit);
  // open inside a padding-free wrapper: FitAddon measures the parent's box, and padding on it
  // made the terminal a few columns too wide (text cut off on phones)
  const inner = document.createElement("div");
  inner.style.cssText = "width:100%;height:100%;overflow:hidden";
  host.appendChild(inner);
  term.open(inner);
  // phone: the key row switches to terminal keys while the terminal has the keyboard (keyrow.js)
  term.textarea?.addEventListener("focus", () => document.body.classList.add("typing", "term-typing"));
  term.textarea?.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement !== term.textarea) document.body.classList.remove("typing", "term-typing");
  }, 120));
  applyTheme();
  fit.fit();

  if (state.mode === "server") connect();
  else {
    term.writeln("\x1b[38;2;154;140;255m/\x1b[38;2;95;212;240m/\x1b[0m \x1b[1mRift terminal\x1b[0m \x1b[90m· not connected\x1b[0m");
    term.writeln("");
    term.writeln("\x1b[90mThe terminal runs on the Rift backend (build guide, step 4).\x1b[0m");
    term.writeln("\x1b[90mStart the server and reload. This panel connects to a real shell.\x1b[0m");
  }
}

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/terminal`);
  ws.onopen = () => sendResize();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "out") term.write(m.d);
  };
  ws.onclose = () => term.writeln("\r\n\x1b[31m[disconnected]\x1b[0m");
  term.onData((d) => {
    // sticky Ctrl from the key row: the next letter becomes Ctrl+letter
    if (ctrlNext && /^[a-z]$/i.test(d)) { d = String.fromCharCode(d.toUpperCase().charCodeAt(0) - 64); setCtrl(false); }
    send(d);
  });
}

const send = (d) => ws?.readyState === 1 && ws.send(JSON.stringify({ t: "in", d }));
let ctrlNext = false;
function setCtrl(on) {
  ctrlNext = on;
  document.querySelector('.keyrow [data-ctrl]')?.classList.toggle("on", on);
}

/** The phone key row: send keys to the shell (Tab, Esc, arrows…), or arm Ctrl for the next letter. */
export function terminalKey(data) {
  if (data === "ctrl") return setCtrl(!ctrlNext);
  send(data);
  term?.focus();
}

function sendResize() {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "resize", cols: term.cols, rows: term.rows }));
}

function resize() {
  if (!term || !visible()) return;
  fit.fit();
  sendResize();
}
