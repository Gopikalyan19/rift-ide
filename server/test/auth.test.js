// Login for other devices (auth.js): every /api route, the preview and the sockets need this computer or the token.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

process.env.RIFT_TOKEN = "test-token-1234567890";
const { requireAuth, login, logout, session, mayUpgrade, access, TOKEN } = await import("../src/auth.js");

let server, base;
before(async () => {
  const app = express();
  app.use(requireAuth);
  app.use(express.json());
  app.post("/api/login", login);
  app.post("/api/logout", logout);
  app.get("/api/session", session);
  app.get("/api/access", access);
  app.get("/api/fs/tree", (_req, res) => res.json(["secret.txt"]));
  app.get("/preview/3000/", (_req, res) => res.send("app"));
  app.get("/", (_req, res) => res.send("<html>shell</html>"));
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// requests "from the phone": through a proxy that adds the phone's address, with a non-local Host
const phone = (path, init = {}) => fetch(base + path, { ...init, headers: { "x-forwarded-for": "192.168.1.7", host: "192.168.1.15:5173", "content-type": "application/json", ...init.headers } });

test("this computer needs no login", async () => {
  assert.equal(TOKEN, "test-token-1234567890");
  const res = await fetch(`${base}/api/fs/tree`, { headers: { host: "localhost:4000" } });
  assert.equal(res.status, 200);
});

test("another device gets 401 for the API and the preview, but can load the app and log in", async () => {
  assert.equal((await phone("/api/fs/tree")).status, 401);
  assert.equal((await phone("/preview/3000/")).status, 401);
  assert.equal((await phone("/")).status, 200);
  assert.deepEqual(await (await phone("/api/session")).json(), { trusted: false, local: false });
});

test("a wrong token is refused; the right one gives a cookie that works", async () => {
  assert.equal((await phone("/api/login", { method: "POST", body: JSON.stringify({ token: "nope" }) })).status, 401);
  const ok = await phone("/api/login", { method: "POST", body: JSON.stringify({ token: "test-token-1234567890" }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie");
  assert.match(cookie, /rift_token=.*HttpOnly.*SameSite=Strict/i);
  const jar = cookie.split(";")[0];
  assert.equal((await phone("/api/fs/tree", { headers: { cookie: jar } })).status, 200);
  assert.deepEqual(await (await phone("/api/session", { headers: { cookie: jar } })).json(), { trusted: true, local: false });
});

test("the token and addresses (Connect Your Phone) only for this computer or a logged-in device", async () => {
  assert.equal((await phone("/api/access")).status, 401);
  const jar = `rift_token=${TOKEN}`;
  const res = await phone("/api/access", { headers: { cookie: jar } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).token, TOKEN);
});

test("sockets: logged-in devices from this site only", () => {
  const up = (headers) => mayUpgrade({ socket: { remoteAddress: "127.0.0.1" }, headers: { host: "192.168.1.15:5173", "x-forwarded-for": "192.168.1.7", ...headers } });
  const cookie = `rift_token=${TOKEN}`;
  assert.ok(!up({}), "no cookie");
  assert.ok(up({ cookie, origin: "http://192.168.1.15:5173" }), "cookie, same site");
  assert.ok(!up({ cookie, origin: "http://evil.example" }), "cookie, but another site's page");
});

test("too many wrong tokens are slowed down", async () => {
  const bad = () => fetch(`${base}/api/login`, { method: "POST", headers: { "x-forwarded-for": "10.0.0.9", host: "x:1", "content-type": "application/json" }, body: '{"token":"bad"}' });
  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await bad()).status);
  assert.ok(codes.includes(429));
});
