// Git (build guide step 9): status, diffs, stage, commit, branches and log for the workspace repo.
import { execFile } from "node:child_process";
import path from "node:path";
import express from "express";
import { ROOT } from "./config.js";
import { trustedOnly } from "./auth.js";

// GIT_CEILING_DIRECTORIES: don't walk up into a repo *around* the workspace (e.g. Rift's own)
const ENV = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(ROOT), GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };

/** Run git in the workspace. okCodes: exit codes that aren't errors (diff --no-index exits 1 when files differ). */
export const git = (args, okCodes = [0]) =>
  new Promise((resolve, reject) =>
    execFile("git", args, { cwd: ROOT, env: ENV, maxBuffer: 20 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : -1) : 0;
      if (okCodes.includes(code)) return resolve(stdout);
      reject(Object.assign(new Error((stderr || err.message).trim().split("\n").slice(-3).join("\n")), { status: 400 }));
    }));

const paths = (body) => {
  const list = body?.paths;
  if (!Array.isArray(list) || !list.length || list.some((p) => typeof p !== "string" || !p || p.startsWith("-")))
    throw Object.assign(new Error("Bad paths"), { status: 400 });
  return list;
};

/** `git status --porcelain=v1 -b -z` → { branch, files: [{ index, worktree, path, from? }] } */
export function parseStatus(out) {
  const parts = out.split("\0");
  let branch = null;
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (p.startsWith("## ")) {
      branch = p.slice(3).replace(/^No commits yet on /, "").split("...")[0];
      continue;
    }
    const f = { index: p[0], worktree: p[1], path: p.slice(3) };
    if (f.index === "R" || f.index === "C") f.from = parts[++i]; // renames carry the old path next
    files.push(f);
  }
  return { branch, files };
}

export const gitRouter = express.Router();
const isRepo = () => git(["rev-parse", "--show-toplevel"]).then(() => true, () => false);

gitRouter.get("/status", async (_req, res) => {
  if (!(await isRepo())) return res.json({ repo: false });
  res.json({ repo: true, ...parseStatus(await git(["status", "--porcelain=v1", "-b", "-z", "-uall"])) });
});

gitRouter.get("/diff", async (req, res) => {
  const p = String(req.query.path ?? "");
  if (!p || p.startsWith("-")) throw Object.assign(new Error("Bad path"), { status: 400 });
  let diff = await git(["diff", ...(req.query.staged === "1" ? ["--cached"] : []), "--", p]);
  // untracked file: diff it against nothing so it shows as all-new
  if (!diff && req.query.staged !== "1") diff = await git(["diff", "--no-index", "--", "/dev/null", p], [0, 1]);
  res.json({ diff });
});

gitRouter.get("/log", async (_req, res) => {
  const out = await git(["log", "--pretty=format:%h%x09%an%x09%ar%x09%s", "-n", "50"]).catch(() => ""); // no commits yet
  res.json(out.split("\n").filter(Boolean).map((l) => {
    const [hash, author, when, ...subject] = l.split("\t");
    return { hash, author, when, subject: subject.join("\t") };
  }));
});

gitRouter.get("/branches", async (_req, res) => {
  const out = await git(["branch", "--format=%(HEAD)%09%(refname:short)"]);
  res.json(out.split("\n").filter(Boolean).map((l) => ({ name: l.slice(2), current: l[0] === "*" })));
});

// Changing the repo: only from this computer, like Run and the terminal (git can run hooks)
gitRouter.post("/init", trustedOnly, async (_req, res) => {
  await git(["init", "-b", "main"]);
  res.json({ ok: true });
});

gitRouter.post("/stage", trustedOnly, async (req, res) => {
  await git(["add", "-A", "--", ...paths(req.body)]);
  res.json({ ok: true });
});

gitRouter.post("/unstage", trustedOnly, async (req, res) => {
  const list = paths(req.body);
  // `restore --staged` needs a first commit; before that, `rm --cached` does the same job
  await git(["restore", "--staged", "--", ...list]).catch(() => git(["rm", "-r", "-q", "--cached", "--", ...list]));
  res.json({ ok: true });
});

gitRouter.post("/commit", trustedOnly, async (req, res) => {
  const message = String(req.body?.message ?? "").trim();
  if (!message) throw Object.assign(new Error("Write a commit message first"), { status: 400 });
  res.json({ ok: true, output: await git(["commit", "-m", message]) });
});

gitRouter.post("/checkout", trustedOnly, async (req, res) => {
  const branch = String(req.body?.branch ?? "").trim();
  if (!branch || branch.startsWith("-")) throw Object.assign(new Error("Bad branch name"), { status: 400 });
  await git(["switch", ...(req.body.create ? ["-c"] : []), branch]);
  res.json({ ok: true });
});
