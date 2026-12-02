# 8. Development process

How to work on MyIDE: the daily loop, Git workflow, milestones, testing and keeping notes.

## 8.1 The loop for every build step

```
1. READ     the step in 05-build-guide.md fully before coding
2. LEARN    look up the "Concepts" you don't know yet (docs links in file 09)
3. SERVER   build the backend part first
4. VERIFY   test it with curl / a tiny script BEFORE building UI
5. CLIENT   build the UI part
6. CHECK    go through the "✅ Done when" list, on laptop AND phone
7. COMMIT   with the suggested message (tag at milestones)
8. LOG      write 3–5 lines in DEVLOG.md: what I built, what broke, what I learned
```

Building and testing the server first means that when something breaks, you know which half is at fault.

## 8.2 Git workflow

- `main` always works.
- Use one branch per step: `git switch -c step-04-terminal`.
- Commit small and often, in the **Conventional Commits** style:
  - `feat: ...` for a new feature, `fix: ...` for a bug fix, `refactor: ...`, `docs: ...`, `test: ...`, `chore: ...`
- When the step is done, merge it: `git switch main && git merge step-04-terminal`.
- Tag milestones: `git tag v0.2`.
- Optional: push to a **private** GitHub repository (free) for backup.

## 8.3 Milestones

| Tag | Name | Steps | Target |
|---|---|---|---|
| `v0.1` | Editor | 0–3 | Week 1 |
| `v0.2` | Runner | 4–6 | Week 2 |
| `v0.3` | Workspace-aware | 7–9 | Week 3 |
| `v0.4` | AI | 10–11 | Week 4–5 |
| `v0.5` | Pro tools | 12–13 | Week 6–7 |
| `v1.0` | Mobile + plugins | 14–15 | Week 8–9 |

The timings assume about 1–2 hours a day. Going slower is fine, because understanding matters more than speed.

> **Tip:** after `v0.2`, try opening MyIDE on the phone over Wi-Fi early (without the token, *only on home Wi-Fi*, and
> only briefly) to find mobile problems sooner. Do step 14's auth before any regular phone use.

## 8.4 Definition of done (for every step)

- [ ] All "✅ Done when" checks pass
- [ ] No errors in the browser console or the server terminal
- [ ] Works after a full page reload and after a server restart
- [ ] Tested on the phone screen size (Chrome DevTools device mode at minimum)
- [ ] Committed with a clear message
- [ ] DEVLOG updated

## 8.5 Testing strategy

| Level | Tool | What to test | When |
|---|---|---|---|
| Unit | `vitest` | `safePath`, git status parser, rg output parser, LSP framing, `applyChange`/`undo` | From step 2 |
| API | `vitest` + `supertest` | Each route: success, bad input, path traversal, 401 without token | From step 2 |
| Manual | Checklists in the build guide | Every UI feature | Every step |
| Device | Real Android phone | Layout, keyboard, key row, touch, terminal input | Steps 3+, especially 14 |
| End-to-end (optional) | Playwright | "open file → edit → save → preview updates" | After v1.0 |

API test example:
```ts
import request from "supertest";
import express from "express";
import { fsRouter } from "../routes/fs.js";

const app = express().use(express.json()).use("/api/fs", fsRouter)
  .use((err: any, _q: any, res: any, _n: any) => res.status(400).json({ error: err.message }));

it("rejects traversal", async () => {
  const r = await request(app).get("/api/fs/file").query({ path: "../../etc/passwd" });
  expect(r.status).toBe(400);
});
```

## 8.6 DEVLOG template

Keep `DEVLOG.md` in the project root:

```markdown
## 2026-12-05 — Step 4: Terminal
**Built:** node-pty service, xterm component, resize handling.
**Broke:** node-pty failed to install → needed build-essential + python3.
**Learned:** A PTY makes programs think they're in a real terminal (colours, vim, Ctrl+C work).
**Next:** multiple terminal tabs.
```

This log becomes your own textbook on how IDEs work.

## 8.7 When you're stuck (in this order)

1. **Read the full error.** Copy the first line into a search engine.
2. **Isolate it.** Is it the server or the client? Test the server with curl.
3. **Check the troubleshooting table** in [09-troubleshooting-and-glossary.md](09-troubleshooting-and-glossary.md).
4. **Add logs** (`console.log`) at every boundary: request in, before the tool call, after the tool call.
5. **Shrink the problem.** Write a 10-line script that does only the failing part.
6. **Ask an AI assistant**, with the error, the relevant code and what you expected. Ask *why*, not only *how*.
7. **Take a break.** Seriously.

## 8.8 Using MyIDE to build MyIDE ("dogfooding")

Once `v0.2` works, open `~/myide` *itself* as the workspace (`WORKSPACE=~/myide` in `.env`) and make small
fixes to MyIDE from inside MyIDE. Every annoyance you hit becomes a task. This is how real IDE teams work.

⚠️ Keep the server in `tsx watch` mode carefully. Editing server files from inside MyIDE restarts the server and
drops your terminal. That's expected.

## 8.9 Code style

- TypeScript `strict` mode on both sides.
- Small files: one service or component per file.
- Server: never `throw` raw strings. Use `throw new Error("…")`.
- Client: state in Zustand stores, components stay presentational where possible.
- Optional: Prettier (`npx prettier --write .`) and ESLint.
