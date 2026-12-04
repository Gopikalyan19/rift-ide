import { test } from "node:test";
import assert from "node:assert/strict";
import { isFromThisComputer } from "../src/terminal.js";

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers: { host: "localhost:5173", ...headers } });

test("this computer may open a terminal", () => {
  assert.ok(isFromThisComputer(req("127.0.0.1")));
  assert.ok(isFromThisComputer(req("::1", { origin: "http://localhost:5173" })));
  assert.ok(isFromThisComputer(req("127.0.0.1", { "x-forwarded-for": "::ffff:127.0.0.1" })));
  assert.ok(isFromThisComputer(req("127.0.0.1", { host: "127.0.0.1:4000" }))); // the agents' own helpers
});

test("other devices may not, even if they fake headers", () => {
  assert.ok(!isFromThisComputer(req("192.168.1.7")));
  assert.ok(!isFromThisComputer(req("127.0.0.1", { "x-forwarded-for": "192.168.1.7" })));             // phone via Vite proxy
  assert.ok(!isFromThisComputer(req("127.0.0.1", { "x-forwarded-for": "127.0.0.1, 192.168.1.7" })));  // spoofed first entry
  assert.ok(!isFromThisComputer(req("127.0.0.1", { origin: "http://192.168.1.2:5173" })));            // proxy without xfwd
});

test("a local proxy or DNS rebinding can't pass as this computer", () => {
  assert.ok(!isFromThisComputer(req("127.0.0.1", { host: "laptop.tail1234.ts.net" })));               // tailscale serve (HTTPS)
  assert.ok(!isFromThisComputer(req("127.0.0.1", { host: "192.168.1.15:5173" })));                    // phone through Vite (Host kept)
  assert.ok(!isFromThisComputer(req("127.0.0.1", { host: "evil.example:4000", origin: "http://evil.example:4000" }))); // rebinding
});
