// Phone access (build guide step 14): the login screen other devices see, logging in from a scanned QR code,
// "Connect your phone" on the computer (addresses, token, QR code), and logging out. The rules live in
// server/src/auth.js: this computer never needs a login; every other device needs the access token once.
import qrcode from "qrcode-generator";
import { state } from "./store.js";
import { icon } from "./icons.js";
import { logo } from "./brand.js";
import { esc, toast } from "./ui.js";
import { openDialog } from "./dialog.js";

/** Before the app starts: { trusted, local } for this browser. Logs in from a #token=… link (the QR code) first. */
export async function checkSession() {
  const fromLink = new URLSearchParams(location.hash.slice(1)).get("token");
  if (fromLink) {
    history.replaceState(null, "", location.pathname + location.search); // don't leave the token in the address bar
    const ok = await sendToken(fromLink);
    if (!ok.ok) toast(ok.error, true);
  }
  try {
    const res = await fetch("/api/session", { signal: AbortSignal.timeout(4000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return null; // no backend
    return await res.json();
  } catch {
    return null;
  }
}

async function sendToken(token) {
  try {
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true } : { ok: false, error: data.error ?? "Couldn't log in" };
  } catch {
    return { ok: false, error: "Can't reach the computer running Rift" };
  }
}

let shown = false;
/** Full-screen login for other devices. Reloads into the app once the token is right. */
export function showLogin() {
  if (shown) return;
  shown = true;
  const el = document.createElement("div");
  el.className = "login-screen";
  el.innerHTML = `
    <form class="login-card">
      <div class="login-mark">${logo(28)}</div>
      <h1>Log in to Rift</h1>
      <p>This device needs Rift's access token. On a device that's already in, open <b>Connect Your Phone</b> (the person
        icon at the bottom left) and scan the QR code, or type the token here. On a hosted server it's the
        <code>RIFT_TOKEN</code> you set when deploying.</p>
      <label class="field login-field">${icon("Lock", 15)}<input name="token" type="password" placeholder="Access token" autocomplete="current-password" autocapitalize="off" spellcheck="false" required /></label>
      <p class="login-error" role="alert"></p>
      <button class="btn primary login-go" type="submit">Log in</button>
      <p class="login-note">You stay logged in on this device for 30 days.</p>
    </form>`;
  document.body.appendChild(el);
  const form = el.querySelector("form");
  const input = form.querySelector("input");
  setTimeout(() => input.focus(), 50);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector(".login-go");
    btn.disabled = true;
    const res = await sendToken(input.value);
    btn.disabled = false;
    if (res.ok) return location.reload();
    form.querySelector(".login-error").textContent = res.error;
    input.select();
  });
}

export async function logOut() {
  await fetch("/api/logout", { method: "POST" }).catch(() => {});
  location.reload();
}

// ───────── "Connect your phone" (on the computer running Rift) ─────────
function qrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

export async function openConnectPhone() {
  const res = await fetch("/api/access").catch(() => null);
  if (!res?.ok) return toast("Needs the Rift backend", true);
  const { token, addresses, hostname } = await res.json();
  const port = location.port ? `:${location.port}` : "";
  const proto = location.protocol;
  // Tailscale's name works from anywhere; its IP and the Wi-Fi address need the same network
  const here = !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname); // a hosted server: its own address first
  const options = [
    ...(here ? [{ label: location.protocol === "https:" ? "This server (HTTPS)" : "This address", url: location.origin }] : []),
    ...addresses.filter((a) => a.kind === "tailscale").map((a) => ({ label: "Tailscale (from anywhere)", url: `${proto}//${a.address}${port}` })),
    ...(here ? [] : addresses.filter((a) => a.kind === "wifi").map((a) => ({ label: `Same Wi-Fi · ${a.name}`, url: `${proto}//${a.address}${port}` }))),
  ];
  if (!options.length) return toast("No network address found. Connect this computer to Wi-Fi or Tailscale first.", true);
  let pick = 0;
  let reveal = false;

  openDialog(`<div class="connect"></div>`, (dlg, close) => {
    dlg.classList.add("connect-dialog");
    const draw = () => {
      const o = options[pick];
      const link = `${o.url}/#token=${encodeURIComponent(token)}`;
      dlg.querySelector(".connect").innerHTML = `
        <h3>Connect your phone</h3>
        <p>Scan this with your phone's camera. It opens Rift and logs that phone in for 30 days.</p>
        ${options.length > 1 ? `<div class="connect-tabs">${options.map((x, i) => `<button class="${i === pick ? "on" : ""}" data-i="${i}">${esc(x.label)}</button>`).join("")}</div>` : ""}
        <div class="connect-qr">${qrSvg(link)}</div>
        <div class="connect-row"><span class="connect-k">Address</span><code>${esc(o.url)}</code><button class="icon-btn xs" data-copy="${esc(o.url)}" title="Copy">${icon("Copy", 14)}</button></div>
        <div class="connect-row"><span class="connect-k">Token</span><code>${reveal ? esc(token) : "•".repeat(16)}</code>
          <button class="icon-btn xs" data-act="reveal" title="${reveal ? "Hide" : "Show"}">${icon("Eye", 14)}</button>
          <button class="icon-btn xs" data-copy="${esc(token)}" title="Copy">${icon("Copy", 14)}</button></div>
        <p class="connect-note">${location.hostname === "localhost" && location.port === "5173" ? "Keep this computer awake and Rift running. " : ""}Not on the same Wi-Fi? Install <a href="https://tailscale.com/download" target="_blank" rel="noopener">Tailscale</a> on both devices with the same account and this computer (<b>${esc(hostname)}</b>) shows up here. Anyone with the token can use Rift as you, so only share it with your own devices.</p>
        <div class="dialog-actions"><button class="btn primary" data-act="done">Done</button></div>`;
    };
    draw();
    dlg.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.i) { pick = Number(b.dataset.i); draw(); }
      else if (b.dataset.act === "reveal") { reveal = !reveal; draw(); }
      else if (b.dataset.copy) navigator.clipboard ? navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Copied"), () => toast("Couldn't copy", true)) : toast("Copying needs HTTPS here. Select the text instead.", true);
      else if (b.dataset.act === "done") close();
    });
  });
}

/** Account menu items, depending on whether this is the computer or a logged-in device. */
export function accountItems() {
  return state.local
    ? [{ label: "This computer · full access", disabled: true }, "-", { label: "Connect Your Phone…", run: () => openConnectPhone() }]
    : [{ label: "Logged in with the access token", disabled: true }, "-", { label: "Connect Your Phone…", run: () => openConnectPhone() }, { label: "Log Out of This Device", run: () => logOut() }];
}
