import path from "node:path";
import { ROOT } from "./config.js";

/** Workspace-relative path → absolute path. Refuses anything outside the workspace, and the workspace folder itself. */
export function safePath(rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0")) throw Object.assign(new Error("Invalid path"), { status: 400 });
  const full = path.resolve(ROOT, rel);
  // shortcut: a symlink inside the workspace can still point outside; add fs.realpath checks before exposing beyond localhost
  if (!full.startsWith(ROOT + path.sep)) throw Object.assign(new Error("Path is outside the workspace"), { status: 400 });
  // .git/config and .git/hooks can make git run programs, so the file API never touches them
  if (path.relative(ROOT, full).split(path.sep).some((s) => s.toLowerCase() === ".git")) throw Object.assign(new Error("The .git folder is managed by Git"), { status: 403 });
  return full;
}

/** Absolute path → workspace-relative path with forward slashes (what the client uses). */
export const toRel = (abs) => path.relative(ROOT, abs).split(path.sep).join("/");
