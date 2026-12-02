# 2. Architecture

## 2.1 The big idea

**The browser is a remote control. The server does the work.**

A browser can't run bash, Git, Python or a debugger. So MyIDE splits into two parts:

- **Client:** a React app that only *displays* things and sends user actions.
- **Server:** a Node.js process on the laptop that owns the files, processes and tools.

They talk over **HTTP** (request and response: "give me this file") and **WebSockets** (live two-way
streams: terminal input and output, file change events, AI tokens).

VS Code works the same way. Its UI and its "extension host" or "remote server" are separate
processes that talk over a protocol. code-server and GitHub Codespaces put a network between them, which is
what this project does too.

## 2.2 System diagram

```
┌──────────────────────────── CLIENT (browser: phone or laptop) ────────────────────────────┐
│                                                                                            │
│  App shell ─ layout (desktop: side-by-side · mobile: bottom nav + one panel)               │
│     │                                                                                      │
│  ┌──┴───────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐           │
│  │ Explorer │ Editor   │ Terminal │ Preview  │ Debug    │ Git      │ AI chat  │           │
│  │ (tree)   │ (CM6+tabs│ (xterm)  │ (iframe/ │ (bp,vars)│ (status, │ (chat,   │           │
│  │          │  +LSP)   │          │ viewers) │          │  diff)   │  diffs)  │           │
│  └──┬───────┴────┬─────┴────┬─────┴────┬─────┴────┬─────┴────┬─────┴────┬─────┘           │
│     │  Zustand stores (files, tabs, layout, run state, agent state)     │                  │
│     │  api.ts (fetch wrapper)          ws.ts (WebSocket helpers)        │                  │
│     │  Plugin host (loads plugins, command registry, command palette)   │                  │
└─────┼───────────────────────────────────────────────────────────────────┼──────────────────┘
      │ HTTP /api/*  /preview/*                    WebSocket /ws/*         │
┌─────▼───────────────────────────────────────────────────────────────────▼──────────────────┐
│                          SERVER (Node.js + Express, inside WSL)                             │
│                                                                                             │
│  Auth middleware (token) ── Router                                                          │
│     │                                                                                       │
│  ┌──┴─────────┬────────────┬────────────┬────────────┬────────────┬────────────┬─────────┐ │
│  │ FS service │ Watcher    │ Terminal   │ Run        │ Preview    │ Git        │ Search  │ │
│  │ (safePath) │ (chokidar) │ (node-pty) │ manager    │ proxy      │ (execFile) │ (rg)    │ │
│  └────────────┴────────────┴────────────┴────────────┴────────────┴────────────┴─────────┘ │
│  ┌────────────┬────────────┬────────────┬────────────┐                                     │
│  │ LSP bridge │ Debugger   │ AI service │ Agent      │                                     │
│  │ (tsserver, │ (CDP via   │ (OpenAI-   │ (tool loop,│                                     │
│  │  pyright)  │  inspector)│  compat.)  │ pending,   │                                     │
│  │            │            │            │ snapshots) │                                     │
│  └────────────┴────────────┴─────┬──────┴────────────┘                                     │
└──────────────────────────────────┼──────────────────────────────────────────────────────────┘
                                   │
          ┌────────────────────────┼──────────────────────────┐
          │ workspace/ (files)     │ Ollama :11434 (local)    │
          │ .myide/ (history,      │ or Gemini / OpenRouter   │
          │  settings)             │ (free cloud tier)        │
          └────────────────────────┴──────────────────────────┘
```

## 2.3 Components

### Server components

| Component | Responsibility | Key library | Built in step |
|---|---|---|---|
| **FS service** | List, read, write, create, rename and delete. *Every* path goes through `safePath()` | `node:fs/promises` | 2 |
| **Terminal service** | One pseudo-terminal per WebSocket. Pipes keystrokes in and output out. | `node-pty` | 4 |
| **Run manager** | Starts and stops one configured command as a process group, and streams its output | `child_process.spawn` | 5 |
| **Preview proxy** | Forwards `/preview/:port/*` to `localhost:port` so the phone can see dev servers | `node:http` | 5 |
| **Watcher** | Detects file changes on disk and broadcasts events | `chokidar` | 7 |
| **Search service** | Full-text search across the workspace | `ripgrep` | 8 |
| **Git service** | Runs git commands safely | `execFile("git")` | 9 |
| **AI service** | Talks to any OpenAI-compatible model API and streams tokens | `openai` | 10 |
| **Agent** | Tool-calling loop, pending changes, approvals, snapshots and undo | (own code) | 11 |
| **LSP bridge** | Connects language servers (stdio) to the browser (WebSocket) | `typescript-language-server`, `pyright` | 12 |
| **Debugger** | Starts `node --inspect-brk` and drives it with the Chrome DevTools Protocol | `chrome-remote-interface` | 13 |
| **Auth** | Checks a secret token on every HTTP request and WebSocket connection | (own code) | 14 |

### Client components

| Component | Responsibility | Key library |
|---|---|---|
| **App shell / layout** | Desktop split panes. On mobile, a bottom nav and one visible panel. | React, CSS |
| **Explorer** | Tree view, context menu (long-press on mobile) | own component |
| **Editor** | CodeMirror 6 with language modes, tabs and dirty state | `@uiw/react-codemirror` |
| **Terminal** | xterm.js connected to `/ws/terminal` | `@xterm/xterm` |
| **Preview** | iframe for websites, viewers for each file type | `react-markdown`, `pdfjs-dist` |
| **Debug panel** | Breakpoints (editor gutter), call location, variables, step controls | own component |
| **Git panel** | Changed files, diff, commit box, branches | `@codemirror/merge` |
| **AI panel** | Chat, agent steps, pending diffs, approve, undo | own component |
| **Key row** | Extra keys above the phone keyboard | own component |
| **Plugin host** | Loads plugins and provides the `api` object | own code |
| **Stores** | Global state: files, tabs, layout, run, agent | `zustand` |

## 2.4 Key data flows

### Open and save a file
```
User taps file in tree
  → client: GET /api/fs/file?path=src/app.js
  → server: safePath() → fs.readFile → { content }
  → client: open tab { path, content, savedContent: content }
User edits → content changes → tab shows ● (content !== savedContent)
User saves (Ctrl+S / button)
  → client: PUT /api/fs/file { path, content }
  → server: safePath() → fs.writeFile
  → watcher fires "change" → /ws/events → preview iframe reloads
  → client: savedContent = content → ● disappears
```

### Terminal
```
xterm.onData("l","s","\r") ──ws {t:"in"}──► pty.write() ──► bash runs `ls`
xterm.write(output)      ◄──ws {t:"out"}── pty.onData(output)
window resized → fit addon → ws {t:"resize",cols,rows} → pty.resize()
```

### Run and preview
```
Run button → POST /api/run/start { command: "npm run dev" }
  → spawn("bash", ["-lc", cmd], { detached: true })  (new process group)
  → stdout/stderr → /ws/run → Output panel
User opens Preview with port 5173 → iframe src="/preview/5173/"
  → server proxies to http://127.0.0.1:5173/
Stop button → POST /api/run/stop → process.kill(-pid) (kills the whole group)
```

### AI agent edit (the "Claude Code loop")
```
User: "add a footer to index.html"
  → /ws/agent { type: "task", text }
  → agent loop:
       model ← messages + tool definitions
       model → tool_call read_file("index.html")    → server runs it → result back to model
       model → tool_call write_file("index.html",…)  → saved as PENDING (not on disk)
                                                       → client shows diff
       model → final text "I added a footer…"        → loop ends
  User taps Accept
  → server snapshots old file to .myide/history/<id>/ → writes new content
  User taps Undo → server restores the snapshot
```

### Debugging
```
Debug button → server spawns `node --inspect-brk=9229 file.js`
  → connects with CDP → Debugger.enable → set breakpoints → runIfWaitingForDebugger
  → Debugger.paused event → server reads scope variables → /ws/debug { paused, file, line, vars }
  → client highlights the line and shows variables
Step / Continue buttons → /ws/debug → Debugger.stepOver / resume
```

## 2.5 Communication channels

| Channel | Type | Purpose |
|---|---|---|
| `/api/fs/*` | HTTP | File operations |
| `/api/search` | HTTP | Search |
| `/api/git/*` | HTTP | Git operations |
| `/api/run/*` | HTTP | Start and stop the run command |
| `/api/info` | HTTP | Workspace root path, server version |
| `/preview/:port/*` | HTTP proxy | Dev server preview |
| `/ws/events` | WebSocket | File change events (server → client) |
| `/ws/terminal` | WebSocket | Terminal I/O (one socket per terminal) |
| `/ws/run` | WebSocket | Run output stream |
| `/ws/agent` | WebSocket | AI chat and agent events, approvals |
| `/ws/lsp/:lang` | WebSocket | Language server JSON-RPC |
| `/ws/debug` | WebSocket | Debugger commands and events |

Full message formats are in [06-api-reference.md](06-api-reference.md).

## 2.6 Folder structure

```
myide/
├── README.md
├── docs/                      ← these documents
├── DEVLOG.md                  ← what I did and learned each session
├── workspace/                 ← default folder the IDE edits (your projects go here)
├── plugins/                   ← user plugins (step 15)
│   └── word-count/
│       ├── plugin.json
│       └── index.js
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env                   ← MYIDE_TOKEN, AI_URL, AI_KEY, AI_MODEL (never commit)
│   └── src/
│       ├── index.ts           ← creates the Express app and HTTP server, routes upgrades
│       ├── config.ts          ← ROOT, PORT, env vars
│       ├── lib/
│       │   ├── safePath.ts
│       │   ├── exec.ts        ← execFile promise wrapper
│       │   └── wsHub.ts       ← WebSocket upgrade routing + broadcast helper
│       ├── middleware/auth.ts
│       ├── routes/
│       │   ├── fs.ts
│       │   ├── search.ts
│       │   ├── git.ts
│       │   ├── run.ts
│       │   └── preview.ts
│       ├── services/
│       │   ├── terminal.ts
│       │   ├── watcher.ts
│       │   ├── runManager.ts
│       │   ├── lspBridge.ts
│       │   └── debugger.ts
│       ├── ai/
│       │   ├── client.ts      ← OpenAI-compatible client
│       │   ├── chat.ts
│       │   ├── agent.ts       ← the tool loop
│       │   ├── tools.ts       ← tool definitions + implementations
│       │   └── history.ts     ← snapshots and undo
│       └── test/
│           └── safePath.test.ts
└── client/
    ├── package.json
    ├── vite.config.ts
    ├── index.html
    ├── public/manifest.webmanifest
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── api.ts             ← fetch helpers (adds token)
        ├── ws.ts              ← WebSocket helper
        ├── stores/            ← zustand: files, tabs, layout, run, agent
        ├── components/
        │   ├── Explorer/
        │   ├── Editor/        ← EditorPane, Tabs, languageFor(path)
        │   ├── Terminal/
        │   ├── Preview/       ← WebPreview, MarkdownView, ImageView, CsvView, JsonView
        │   ├── Debug/
        │   ├── Git/
        │   ├── AI/            ← ChatPanel, DiffCard, ApprovalCard
        │   ├── Mobile/        ← BottomNav, KeyRow
        │   └── CommandPalette/
        └── plugins/           ← plugin host + API
```

## 2.7 Design decisions (and why)

| # | Decision | Alternatives considered | Reason |
|---|---|---|---|
| D1 | Server-side execution in WSL | WebContainers, Pyodide | Supports every language and teaches how real remote IDEs work |
| D2 | CodeMirror 6 | Monaco | Much better touch support and smaller. Monaco targets desktop. |
| D3 | Shell out to `git` and `rg` | isomorphic-git, JS search | Real tools are faster, complete and already installed |
| D4 | OpenAI-compatible AI client | Separate SDK per provider | One code path works for Ollama, Gemini, OpenRouter and Groq |
| D5 | AI writes go to *pending* first | Write directly | Safety. I always review AI changes. |
| D6 | Snapshots in `.myide/history` | Rely only on Git | Undo works even in folders without Git and for uncommitted work |
| D7 | Server binds to `127.0.0.1` in development | `0.0.0.0` | Nothing is exposed until auth exists (step 14) |
| D8 | WebSocket per feature path | One multiplexed socket | Simpler to understand and debug while learning |
| D9 | Zustand for state | Redux, Context | Very little boilerplate |
| D10 | Code inside WSL home (`~/myide`) | `/mnt/c/...` | Windows drives in WSL are slow and break file watching |

## 2.8 How this compares to real VS Code

| VS Code concept | MyIDE equivalent |
|---|---|
| Workbench (UI) | React client |
| Remote server / extension host | Node server |
| Integrated terminal (`node-pty` + xterm.js) | **Same libraries** |
| Language features (LSP) | LSP bridge plus the same language servers |
| Debugging (DAP) | CDP directly for Node (simpler). DAP later. |
| Extensions + Marketplace | Plugin folder + `activate(api)` |
| Simple Browser / Live Preview | Preview proxy + iframe |
| Copilot / Claude Code | Agent with tools + diff review |
