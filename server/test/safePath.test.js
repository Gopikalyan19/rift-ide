import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ROOT } from "../src/config.js";
import { safePath, toRel } from "../src/safePath.js";

test("allows paths inside the workspace", () => {
  assert.equal(safePath("a/b.txt"), path.join(ROOT, "a", "b.txt"));
  assert.equal(toRel(safePath("a/b.txt")), "a/b.txt");
});

test("refuses escapes, absolute paths and the workspace itself", () => {
  for (const bad of ["../x", "a/../../x", "..\\x",path.parse(ROOT).root + "Windows", "../workspace-evil/x", "", ".", undefined, "a\0b", ".git/config", "sub/.GIT/hooks/pre-commit"]) {
    assert.throws(() => safePath(bad), `should refuse ${JSON.stringify(bad)}`);
  }
});
