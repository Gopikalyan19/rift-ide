// Who may use this server (build guide step 14).
// - This computer (a browser on localhost) is always allowed, with no login, as before.
// - Every other device (your phone over Wi-Fi or Tailscale) must log in once with the access token. It's random,
//   made on first start and kept in server/.data/access-token (or set RIFT_TOKEN). A logged-in device gets a cookie
//   and can then use everything: files, terminal, Run, agents, language servers.
// Requests count as "this computer" only if they come from loopback, every proxy hop was loopback, AND the browser
// addressed the server as localhost. So an HTTPS proxy on this machine (tailscale serve) or a DNS-rebinding page
// can't pass as local, and still needs the token.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.data");
const TOKEN_FILE = path.join(DATA, "access-token");
const COOKIE = "rift_token";
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** The access token: RIFT_TOKEN, or the one saved on first start. */
export const TOKEN = (() => {
  if (process.env.RIFT_TOKEN) return process.env.RIFT_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, "utf8").trim(); } catch { /* first start */ }
  const t = crypto.randomBytes(24).toString("base64url");
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
  return t;
})();

const hostname = (h) => { try { return new URL(`http://${h}`).hostname.toLowerCase(); } catch { return ""; } };
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** A browser on this computer, talking to localhost (directly or through the Vite dev proxy). */
export function isFromThisComputer(req) {
  if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
  const fwd = req.headers["x-forwarded-for"];
  if (fwd && !String(fwd).split(",").every((ip) => LOOPBACK.has(ip.trim()))) return false;
  if (!LOCAL_NAMES.has(hostname(req.headers.host ?? ""))) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return LOCAL_NAMES.has(new URL(origin).hostname.toLowerCase()); } catch { return false; }
}

const cookieToken = (req) => decodeURIComponent(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie ?? "")?.[1] ?? "");
/** Logged in with the access token (the cookie set by POST /api/login). */
export const isLoggedIn = (req) => !!TOKEN && same(cookieToken(req), TOKEN);

/** Allowed to do anything: this computer, or a logged-in device. */
export const isTrusted = (req) => isFromThisComputer(req) || isLoggedIn(req);

/** A page from another site can't open our sockets with your cookie: its Origin must be this server. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // not a browser page (curl, the agents' own helpers)
  try { return new URL(origin).host.toLowerCase() === String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").toLowerCase(); } catch { return false; }
}

/** WebSocket upgrades: same rule as requests. */
export const mayUpgrade = (req) => isFromThisComputer(req) || (isLoggedIn(req) && sameOrigin(req));

// ───────── Express ─────────
const OPEN = new Set(["/api/login", "/api/logout", "/api/session"]);

/** Everything under /api and /preview needs this computer or a login. The app's own files (HTML, JS) stay public. */
export function requireAuth(req, res, next) {
  if (OPEN.has(req.path) || !/^\/(api|preview)(\/|$)/.test(req.path) || isTrusted(req)) return next();
  res.status(401).json({ error: "Log in with the access token shown on the computer running Rift", login: true });
}

/** Routes that run commands or show account details (terminal-like powers). */
export const trustedOnly = (req, _res, next) =>
  next(isTrusted(req) ? undefined : Object.assign(new Error("Log in first"), { status: 401 }));

// a few wrong tokens per minute per address, then a pause (the token is long, this just stops hammering)
const tries = new Map();
function tooMany(ip) {
  const now = Date.now();
  const t = (tries.get(ip) ?? []).filter((x) => now - x < 60_000);
  tries.set(ip, t);
  return t.length >= 8;
}

const isHttps = (req) => req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https";

/** POST /api/login { token } → sets the cookie for 30 days. */
export function login(req, res) {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",").pop().trim();
  if (tooMany(ip)) return res.status(429).json({ error: "Too many tries. Wait a minute and try again." });
  if (!same(String(req.body?.token ?? "").trim(), TOKEN)) {
    tries.get(ip).push(Date.now());
    return res.status(401).json({ error: "That token isn't right. Check it on the computer running Rift." });
  }
  res.cookie(COOKIE, TOKEN, { httpOnly: true, sameSite: "strict", secure: isHttps(req), maxAge: 30 * 86400_000, path: "/" });
  res.json({ ok: true });
}

export function logout(req, res) {
  res.clearCookie(COOKIE, { path: "/", sameSite: "strict", secure: isHttps(req) });
  res.json({ ok: true });
}

/** GET /api/session → { trusted, local }: is this browser in, and is it this computer? */
export const session = (req, res) => res.json({ trusted: isTrusted(req), local: isFromThisComputer(req) });

/** GET /api/access: the token and the addresses a phone can use. For this computer or a logged-in device
 *  (on a hosted server nobody is "this computer"; a logged-in browser already knows the token anyway). */
export function access(req, res) {
  if (!isTrusted(req)) return res.status(401).json({ error: "Log in first", login: true });
  const addresses = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const tailscale = /tailscale/i.test(name) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address);
      if (!tailscale && /vethernet|wsl|docker|virtualbox|vmware|hyper-v/i.test(name)) continue; // virtual adapters a phone can't reach
      addresses.push({ address: a.address, kind: tailscale ? "tailscale" : "wifi", name });
    }
  }
  res.json({ token: TOKEN, addresses, hostname: os.hostname() });
}
