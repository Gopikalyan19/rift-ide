import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatus } from "../src/git.js";

test("parses branch, changes, untracked files and renames", () => {
  const out = ["## main...origin/main [ahead 1]", "M  staged.js", " M edited.js", "?? new file.txt", "R  new.js", "old.js", ""].join("\0");
  assert.deepEqual(parseStatus(out), {
    branch: "main",
    files: [
      { index: "M", worktree: " ", path: "staged.js" },
      { index: " ", worktree: "M", path: "edited.js" },
      { index: "?", worktree: "?", path: "new file.txt" },
      { index: "R", worktree: " ", path: "new.js", from: "old.js" },
    ],
  });
});

test("a repo with no commits yet", () => {
  assert.equal(parseStatus("## No commits yet on main\0").branch, "main");
});
