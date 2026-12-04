// Checkpoints: a snapshot of the workspace before every agent turn, so its changes can be reviewed and undone.
// Kept in a hidden git repo (server/.data/checkpoints/<workspace>) with the workspace as its work tree, separate from
// the project's own .git, so it works for any agent (Claude Code, Codex) and never touches your commits.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { ROOT } from "./config.js";
import { trustedOnly } from "./auth.js";

// one store per workspace folder, so a checkpoint can never be restored into a different project
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.data/checkpoints", createHash("sha1").update(ROOT).digest("hex").slice(0, 12));
const ENV = { ...process.env, GIT_DIR: DIR, GIT_WORK_TREE: ROOT, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };
const ID = { "user.name": "Rift", "user.email": "rift@localhost", "core.autocrlf": "false", "core.quotepath": "false" };
const cfg = Object.entries(ID).flatMap(([k, v]) => ["-c", `${k}=${v}`]);

const run = (args) => new Promise((resolve, reject) =>
  execFile("git", [...cfg, ...args], { cwd: ROOT, env: ENV, maxBuffer: 50 * 1024 * 1024, windowsHide: true }, (err, out, stderr) =>
    err ? reject(Object.assign(new Error((stderr || err.message).trim().split("\n").pop()), { status: 400 })) : resolve(out)));

let ready = null;
const init = () => (ready ??= (async () => {
  await fs.mkdir(DIR, { recursive: true });
  await run(["init", "-q"]);
  await fs.mkdir(path.join(DIR, "info"), { recursive: true });
  await fs.writeFile(path.join(DIR, "info", "exclude"), "node_modules/\n.git/\ndist/\n.venv/\n__pycache__/\n");
})().catch((e) => { ready = null; throw e; }));

let queue = Promise.resolve(); // one snapshot at a time: they share the index
const serial = (fn) => (queue = queue.then(fn, fn));

/** Snapshot the whole workspace now → commit id. */
export const snapshot = (label = "checkpoint") => serial(async () => {
  await init();
  await run(["add", "-A", "."]);
  await run(["commit", "-q", "--allow-empty", "--no-verify", "-m", label]);
  return (await run(["rev-parse", "HEAD"])).trim();
});

const HASH = /^[0-9a-f]{40}$/;
const hash = (h) => {
  if (!HASH.test(String(h))) throw Object.assign(new Error("Bad checkpoint"), { status: 400 });
  return h;
};

/** Files that differ between two checkpoints → [{ path, status: "A"|"M"|"D", add, del }]. */
export async function changes(from, to) {
  const [names, nums] = await Promise.all([
    run(["diff", "--name-status", "--no-renames", "-z", hash(from), hash(to)]),
    run(["diff", "--numstat", "--no-renames", "-z", from, to]),
  ]);
  const n = names.split("\0").filter(Boolean);
  const stat = new Map();
  for (const rec of nums.split("\0").filter(Boolean)) {
    const [add, del, p] = rec.split("\t");
    stat.set(p, { add: add === "-" ? 0 : +add, del: del === "-" ? 0 : +del });
  }
  const out = [];
  for (let i = 0; i < n.length; i += 2) out.push({ path: n[i + 1], status: n[i][0], ...(stat.get(n[i + 1]) ?? { add: 0, del: 0 }) });
  return out;
}

/** Put the workspace back as it was at `to`. The current state is saved first, so a restore can be undone too. */
export async function restore(to) {
  hash(to);
  const now = await snapshot("before restore");
  await serial(async () => {
    const added = (await run(["diff", "--name-only", "--diff-filter=A", "--no-renames", "-z", to, now])).split("\0").filter(Boolean);
    for (const rel of added) await fs.rm(path.join(ROOT, rel), { force: true });
    await run(["checkout", "-f", to, "--", "."]);
  });
  return now;
}

export const checkpointsRouter = express.Router();
// GET /api/checkpoints/diff?from=&to=&path= → { diff }
checkpointsRouter.get("/diff", async (req, res) => {
  const p = String(req.query.path ?? "");
  if (!p || p.startsWith("-")) throw Object.assign(new Error("Bad path"), { status: 400 });
  res.json({ diff: await run(["diff", "--no-renames", hash(req.query.from), hash(req.query.to), "--", p]) });
});
// POST /api/checkpoints/restore { to } → { undo: id of the state just replaced }
checkpointsRouter.post("/restore", trustedOnly, async (req, res) => res.json({ undo: await restore(req.body?.to) }));
