# 7. Security

> **MyIDE is remote code execution by design.** Its terminal runs any command on your laptop.
> Anyone who can reach it *is you* on that machine. Treat it like an open SSH session.

## 7.1 Threats and protections

| # | Threat | Protection | Step |
|---|---|---|---|
| T1 | Someone on the same Wi-Fi opens your IDE | Bind to `127.0.0.1` until auth exists. Then require a token. | 1, 14 |
| T2 | Exposed to the internet | **Never** port-forward on your router. Use Tailscale (private network). | 14 |
| T3 | Path traversal (`../../etc/passwd`) | `safePath()` on every path, with unit tests | 2 |
| T4 | Command injection through search or Git inputs | `execFile` with argument arrays, never `exec` with string concatenation | 8, 9 |
| T5 | AI agent does something destructive | Pending writes, approval for every command, step cap, timeouts, undo | 11 |
| T6 | Prompt injection (a file or web page tells the AI to "delete everything") | Same as T5. The agent can't act without your approval. | 11 |
| T7 | Leaked AI API keys | Keys only in `server/.env` (git-ignored), never sent to the browser | 10 |
| T8 | Malicious website in the preview iframe attacks the IDE | Preview served from a proxied path. Use `sandbox` on `srcDoc` iframes. Consider serving previews on a different port later (separate origin). | 5, 6 |
| T9 | Token stolen through JavaScript | `httpOnly` + `sameSite=strict` cookie, constant-time comparison | 14 |
| T10 | Malicious plugin | Only install plugins you wrote or have read | 15 |
| T11 | Symlink escape (a link inside the workspace pointing to `/etc`) | Optional hardening: `fs.realpath()` the result and re-check it's inside ROOT | 2 (later) |

## 7.2 Rules

1. **No auth means localhost only.** The server refuses to bind to `0.0.0.0` without `MYIDE_TOKEN`.
2. **Every path goes through `safePath`.** No exceptions, including AI tools and plugins.
3. **No shell string building.** Use `execFile(cmd, [args])`. The only places that intentionally run a shell are the terminal, the
   run manager and *approved* agent commands.
4. **AI never writes or runs anything without you.** Pending changes plus approvals.
5. **Secrets stay in `.env`.** Check `.gitignore` before every first commit in a new repository.
6. **Tailscale, not port forwarding**, for access away from home.

## 7.3 Pre-flight checklist before using MyIDE from the phone

- [ ] `MYIDE_TOKEN` set to 32+ random hex characters
- [ ] Login works, and requests without the cookie get 401 (test with `curl`)
- [ ] WebSocket upgrades without the cookie are rejected
- [ ] `../` paths rejected (`npm test` passes)
- [ ] `.env` is in `.gitignore`, and `git status` doesn't show it
- [ ] No router port forwarding. Access only through home Wi-Fi or Tailscale.
- [ ] Agent approvals are working
