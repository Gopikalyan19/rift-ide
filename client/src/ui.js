// Small UI helpers shared by all panels: escaping, paths, toast, context menu.
import { icon } from "./icons.js";
import { emit } from "./store.js";

/** Escape text before putting it into innerHTML. Always use this for file names and user text. */
export function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const basename = (p) => p.split("/").pop();
export const dirname = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export const extname = (p) => (basename(p).includes(".") ? basename(p).split(".").pop().toLowerCase() : "");

/** Join a directory and a relative path, resolving "." and "..". Returns null if it escapes the root. */
export function joinPath(dir, rel) {
  const parts = dir ? dir.split("/") : [];
  for (const seg of rel.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

let toastTimer;
export function toast(msg, isError = false) {
  emit("log", { msg, isError });
  const el = document.getElementById("toast");
  el.className = `toast show${isError ? " error" : ""}`;
  el.innerHTML = `<span class="ic">${icon(isError ? "X" : "Check", 15)}</span><span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), isError ? 3600 : 1600);
}

/**
 * Show a menu at (x, y).
 * items: [{ label, icon?, keys?, checked?, disabled?, danger?, run } | "-"]
 */
export function showMenu(x, y, items, { onClose } = {}) {
  const menu = document.getElementById("menu");
  menu.innerHTML = "";
  menuCloseHandler?.();
  menuCloseHandler = onClose ?? null;
  const showChecks = items.some((i) => i !== "-" && (i.checked !== undefined || i.icon));
  for (const item of items) {
    if (item === "-") {
      menu.appendChild(document.createElement("hr"));
      continue;
    }
    const b = document.createElement("button");
    if (item.danger) b.className = "danger";
    b.disabled = !!item.disabled;
    if (item.title) b.title = item.title;
    const lead = item.checked ? icon("Check", 14) : item.icon ? icon(item.icon, 14) : "";
    b.innerHTML = `${showChecks ? `<span class="check">${lead}</span>` : ""}<span>${esc(item.label)}</span>${item.keys ? `<kbd>${esc(item.keys)}</kbd>` : ""}`;
    b.addEventListener("click", () => {
      hideMenu();
      item.run?.();
    });
    menu.appendChild(b);
  }
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
}

let menuCloseHandler = null;

export function hideMenu() {
  document.getElementById("menu").hidden = true;
  const h = menuCloseHandler;
  menuCloseHandler = null;
  h?.();
}

export const menuOpen = () => !document.getElementById("menu").hidden;

document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#menu") && !e.target.closest("[data-menu]")) hideMenu();
});
document.addEventListener("keydown", (e) => e.key === "Escape" && hideMenu());

/** Debounce helper. */
export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/** A random id. crypto.randomUUID only exists on HTTPS / localhost pages, and phones open Rift over plain http. */
export const uuid = () => crypto.randomUUID?.() ?? ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
