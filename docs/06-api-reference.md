# 6. API reference

All paths in requests are **workspace-relative** and use `/` separators (for example `src/app.js`).
Errors return `4xx` with `{ "error": "message" }`.
From step 14, every request needs the `myide_token` cookie, which you get from `/api/login`.

## 6.1 HTTP endpoints

### General
| Method | Path | Body / query | Response |
|---|---|---|---|
| POST | `/api/login` | `{ token }` | sets cookie, `{ ok: true }` |
| GET | `/api/info` | — | `{ root, version }` |

### Files (step 2)
| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/fs/tree` | — | `Node[]` where `Node = { name, path, type: "file"\|"dir", children? }` |
| GET | `/api/fs/file` | `?path=` | `{ path, content }` |
| GET | `/api/fs/raw` | `?path=` | raw bytes (images, PDF) |
| PUT | `/api/fs/file` | `{ path, content }` | `{ ok: true }` |
| POST | `/api/fs/create` | `{ path, type: "file"\|"dir" }` | `{ ok: true }` |
| POST | `/api/fs/rename` | `{ from, to }` | `{ ok: true }` |
| DELETE | `/api/fs/file` | `?path=` | `{ ok: true }` |

### Search (step 8)
| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/api/search` | `?q=` | `[{ path, line, text }]` (maximum 500) |

### Run (step 5)
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/run/start` | `{ command }` | `{ ok: true, pid }` |
| POST | `/api/run/stop` | — | `{ ok: true }` |
| GET | `/api/run/status` | — | `{ running: boolean }` |

### Preview (step 5)
| Method | Path | Notes |
|---|---|---|
| ANY | `/preview/:port/*` | Proxied to `http://127.0.0.1:<port>/*`. Port must be between 1024 and 65535. |

### Git (step 9)
| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/git/status` | — | `{ branch, files: [{ index, worktree, path }] }` |
| GET | `/api/git/diff` | `?path=&staged=0\|1` | `{ diff }` (unified diff text) |
| GET | `/api/git/show` | `?path=&ref=HEAD` | `{ content }` |
| POST | `/api/git/stage` | `{ paths: [] }` | `{ ok: true }` |
| POST | `/api/git/unstage` | `{ paths: [] }` | `{ ok: true }` |
| POST | `/api/git/commit` | `{ message }` | `{ ok: true, output }` |
| GET | `/api/git/log` | — | `[{ hash, author, when, subject }]` |
| GET | `/api/git/branches` | — | `[{ name, current }]` |
| POST | `/api/git/checkout` | `{ branch, create?: boolean }` | `{ ok: true }` |
| POST | `/api/git/init` | — | `{ ok: true }` |

### Plugins (step 15)
| Method | Path | Response |
|---|---|---|
| GET | `/api/plugins` | `[{ id, name, version, main, enabled }]` |
| GET | `/plugins/<id>/<file>` | static plugin files |

## 6.2 WebSocket channels

Every message is a JSON string.

### `/ws/terminal` (step 4)
| Direction | Message |
|---|---|
| client → server | `{ t: "in", d: "<keystrokes>" }` |
| client → server | `{ t: "resize", cols, rows }` |
| server → client | `{ t: "out", d: "<terminal output>" }` |

### `/ws/events` (step 7)
| Direction | Message |
|---|---|
| server → client | `{ type: "fs", event: "add"\|"addDir"\|"change"\|"unlink"\|"unlinkDir", path }` |

### `/ws/run` (step 5)
| Direction | Message |
|---|---|
| server → client | `{ type: "started", command, pid }` |
| server → client | `{ type: "out", d }` |
| server → client | `{ type: "exit", code }` |

### `/ws/agent` (steps 10–11)
| Direction | Message | Meaning |
|---|---|---|
| client → server | `{ type: "chat", messages: [{role, content}] }` | Plain chat |
| client → server | `{ type: "task", text }` | Start an agent task |
| client → server | `{ type: "approve", id, ok }` | Answer a command approval |
| client → server | `{ type: "accept", path }` | Write a pending change to disk |
| client → server | `{ type: "reject", path }` | Discard a pending change |
| client → server | `{ type: "undo", snapshot }` | Restore a snapshot |
| server → client | `{ type: "token", d }` | Streaming chat text |
| server → client | `{ type: "assistant", text }` | Agent message |
| server → client | `{ type: "tool", name, args }` | Agent called a tool |
| server → client | `{ type: "pending", path, before, after }` | Proposed file change |
| server → client | `{ type: "approval", id, command }` | Agent wants to run a command |
| server → client | `{ type: "applied", path, snapshot }` | Change written, undo id |
| server → client | `{ type: "rejected", path }` / `{ type: "undone", snapshot }` | Confirmations |
| server → client | `{ type: "done" }` / `{ type: "error", message }` | End of a reply or task |

### `/ws/lsp/:lang` (step 12)
Plain LSP JSON-RPC messages in both directions (without `Content-Length` headers).
`lang` is one of `typescript`, `python`, `html`, `css` or `json`.

### `/ws/debug` (step 13)
| Direction | Message |
|---|---|
| client → server | `{ type: "start", file, breakpoints: [{ path, line }] }` |
| client → server | `{ type: "continue" \| "stepOver" \| "stepInto" \| "stepOut" \| "stop" }` |
| server → client | `{ type: "paused", reason, path, line, vars: [{ name, value }] }` |
| server → client | `{ type: "resumed" }` |
| server → client | `{ type: "out", d }` |
| server → client | `{ type: "exit", code }` |

## 6.3 Project config file: `workspace/.myide.json`
```json
{
  "run": "npm run dev",
  "previewPort": 5173,
  "debugEntry": "src/index.js"
}
```

## 6.4 Server environment variables: `server/.env`
| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | Server port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` only with `MYIDE_TOKEN` set. |
| `WORKSPACE` | `../workspace` | Folder the IDE edits |
| `MYIDE_TOKEN` | (empty) | Login secret (`openssl rand -hex 32`) |
| `AI_URL` | — | OpenAI-compatible base URL |
| `AI_KEY` | — | API key (`ollama` for local) |
| `AI_MODEL` | `qwen2.5-coder:7b` | Model name |
