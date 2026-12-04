<div align="center">

<img src="client/public/favicon.svg" width="72" height="72" alt="Rift logo" />

# Rift

**A browser-based code editor, built from scratch.**
VS Code–style workbench · works on your phone · live server · agent-ready · no subscriptions

</div>

---

Rift is a personal IDE that runs in the browser. It's built to learn how real editors like VS Code,
Cursor and Antigravity work inside, and to code comfortably from a laptop **or** a phone on the same Wi‑Fi.
Everything is free and open source.

> **Status:** the frontend works on its own (demo workspace, real folders on your device, live server).
> The Node backend works too: real files, terminal, Run, Git and AI agents that edit files with approval and undo. Language servers give autocomplete and errors; next is the debugger. See the [roadmap](#roadmap).

## Features

**Workbench**
- VS Code–style layout: menu bar, command center, activity bar, side bar, editor tabs, bottom panel, status bar
- Resizable panels; tablet and small-laptop screens turn the side bars into drawers
- Command palette (`Ctrl+Shift+P`) and quick open (`Ctrl+P`) with fuzzy search
- Zen mode, word wrap toggle, back/forward navigation, breadcrumbs

**Editor**
- CodeMirror 6 with a custom theme, multi-tab editing, per-tab undo history
- Syntax highlighting for HTML, CSS, JavaScript/TypeScript, JSON, Markdown and Python
- Find and replace, go to line, multi-cursor (`Ctrl+D`), auto save
- **Language servers** (with the backend): autocomplete, hover info, red error underlines and **Go to Definition** (F12 / Ctrl+click) for JavaScript/TypeScript (TypeScript 7), Python (Pyright), HTML, CSS and JSON
- Problems panel (every language server's errors and warnings) and an Output log

**Files and workspaces**
- **Demo workspace:** sample files stored in the browser, so you can try Rift with no setup
- **Open Folder:** edit a real folder on your computer in place (desktop Chrome / Edge)
- **Open File, Import, Save As, Download**; recent files and folders on the start page
- Explorer with Open Editors, create / rename / delete, long-press menus on touch screens
- Search across all files

**Preview and Live Server**
- Side-by-side preview for HTML, Markdown, JSON and SVG
- **Live Server extension:** serves the workspace at `/live/…` like a real web server
  (links, images, `fetch()`, JS modules), with **live reload on every keystroke**

**Start page and Agent**
- Start page: ask the agent, recent files and folders, one-click templates (HTML page, landing page, note, script)
- Agent panel in the style of Cursor / Antigravity: chat, `@` file context, Agent / Ask / Plan modes, model picker
  *(UI ready; the model is connected in the backend phase)*

**Mobile**
- Phone layout with a bottom navigation bar, one panel at a time
- An extra key row above the keyboard (`Tab`, brackets, arrows, undo…) while editing
- Works on Android Chrome over your home Wi‑Fi or Tailscale, with a login token for every device but your computer; installable as an app (PWA)

## Getting started

**Requirements:** [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/Gopikalyan19/rift-ide.git
cd rift-ide/client
npm install
npm run dev
```

Vite prints two addresses:

```
➜  Local:   http://localhost:5173/      ← open on this computer
➜  Network: http://192.168.x.x:5173/    ← open on your phone (same Wi‑Fi)
```

**Windows shortcut:** double-click `client/start-dev.cmd`. It starts the frontend and the backend (`server/`, in its own window), installing packages on the first run.

**Backend only:** `cd server && npm install && npm run dev` runs on `http://localhost:4000`. Rift edits real files in the `workspace/` folder (change it with the `WORKSPACE` environment variable); the status bar shows **Server** when it is connected. `npm test` runs the server tests.

**Claude Code and Codex:** install the official tools and sign in with your own subscription (`claude auth login`, `codex login`); they then appear first in the Agent panel's model picker and work in your workspace, like the VS Code extensions. Ask and Plan are read-only; Agent edits files. Claude Code asks before every edit (shown as a diff) and command, with Allow / Deny in the panel; Claude Code is found automatically if the VS Code extension is installed. Chats are saved in `server/.data/chats` and reopen from the History button, continuing the same Claude Code / Codex session. Before every agent turn Rift takes a checkpoint (a hidden git repo in `server/.data/checkpoints`, separate from your project's own Git); afterwards the answer lists the files that changed, each opens as a diff, and **Undo** / **Redo** put the files back. **Auto** mode lets the agent edit and run commands without asking (every turn is still checkpointed), **Always allow** on an approval card stops the questions for that tool in the chat, and **Auto-commit** (in the mode menu) commits just the files the agent changed after each answer.

**Antigravity (Gemini):** install the Antigravity IDE and sign in with your Google account; Rift finds its `agy` program and lists **Antigravity** under Agents (the ✦ button beside the Claude one opens it). It works like Claude Code: approvals with diffs for every edit and command, checkpoints and Undo, Auto and Plan modes.

**AI models:** copy `server/.env.example` to `server/.env` and add a key: Claude (`ANTHROPIC_API_KEY`), OpenAI / Codex (`OPENAI_API_KEY`), or a free one (Gemini, Groq, OpenRouter). Or install [Ollama](https://ollama.com) and run `ollama pull qwen2.5-coder:7b`. Restart the server and pick the model in the Agent panel. These models get Rift's own tools: they list, read and search your files in every mode, and in **Agent** mode edit, create and delete files, each change shown as a diff for Allow / Deny (Auto mode skips the questions). Every turn is checkpointed, so **Undo** works like it does for Claude Code. Models that can't call tools (some small Ollama models) fall back to plain chat.

**Production build:** `npm run build` (output in `client/dist`), then `npm run preview` to try it.

### Use Rift on your phone

This computer never needs a login. **Every other device must log in once** with an access token, which the server
creates on first start (it's in `server/.data/access-token`; set `RIFT_TOKEN` in `server/.env` to choose your own).
A logged-in phone gets everything: files, terminal, Run, the agents and autocomplete.

1. Start Rift as usual (`client/start-dev.cmd`).
2. On the computer, click the **person icon** at the bottom of the activity bar → **Connect Your Phone…**
3. Scan the QR code with the phone's camera. It opens Rift and logs the phone in for 30 days.
   (Or open the address shown and type the token.)

**From anywhere (mobile data):** install [Tailscale](https://tailscale.com/download) on the computer and the phone,
signed in to the same account. "Connect Your Phone" then also offers the Tailscale address. Nothing is opened to the internet.

**HTTPS (optional, for clipboard and the Live Server on the phone):** run `tailscale serve --bg 5173` on the computer
and open the `https://<computer>.<tailnet>.ts.net` address it prints. Log in with the token as above.

**One address instead of the dev server:** `cd client && npm run build`, then `cd server && npm run lan`, and open
`http://<computer-ip>:4000` on the phone.

**Install as an app:** in Chrome on the phone, open the menu → **Add to Home screen** (or **Install app**).
Rift then opens full-screen, without the browser bar.

**On the phone keyboard:** a key row appears above it, with code symbols in the editor, and Esc, Tab, Ctrl (tap,
then a letter), ^C and the arrows in the terminal.

Anyone with the token can use Rift as you. Only share it with your own devices. Use **Log Out of This Device** in the
command palette to sign a device out.

### Host it on a server (free, always on)

To use Rift without keeping your computer on, run it on a free Oracle Cloud server with HTTPS:
`docker compose up -d --build` after a short setup. The step-by-step guide is in
[deploy/README-oracle.md](deploy/README-oracle.md). **No credit card?** Use Render's free plan instead: [deploy/README-render.md](deploy/README-render.md)
(it sleeps when idle and wipes its disk, so your project lives on GitHub). The server also serves the frontend, so no separate frontend host is needed.

### Good to know

| Feature | Works in |
|---|---|
| Editor, preview, demo workspace, import / download | Any modern browser, including phones |
| **Open Folder** / **Open File** with saving back to disk | Desktop Chrome and Edge (File System Access API). Other browsers copy files into the browser workspace instead. |
| **Live Server** | `localhost` or `https` only (a browser rule for service workers). Over `http://<lan-ip>` on a phone, the built-in preview is used. |

## Keyboard shortcuts

| Action | Shortcut | | Action | Shortcut |
|---|---|---|---|---|
| Command palette | `Ctrl+Shift+P` / `Ctrl+K` | | Toggle side bar | `Ctrl+B` |
| Go to file | `Ctrl+P` | | Toggle panel | `Ctrl+J` |
| Open file / folder | `Ctrl+O` / `Ctrl+Alt+O` | | Toggle preview | `Ctrl+Shift+V` |
| New file | `Alt+N` | | Toggle agent | `Ctrl+Shift+A` |
| Save / Save as / Save all | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+Alt+S` | | Search in files | `Ctrl+Shift+F` |
| Close editor | `Alt+W` | | Live Server | `Alt+L` |
| Go to line | `Ctrl+G` | | Word wrap | `Alt+Z` |
| Back / forward | `Alt+←` / `Alt+→` | | Zen mode | `Ctrl+Alt+Z` |

## Tech stack

| Layer | Choice |
|---|---|
| Build tool | [Vite](https://vite.dev) |
| UI | Plain HTML + JavaScript modules, [Tailwind CSS v4](https://tailwindcss.com) for the base reset |
| Editor | [CodeMirror 6](https://codemirror.net) |
| Terminal | [xterm.js](https://xtermjs.org) (connects to the backend) |
| Markdown | [marked](https://marked.js.org) + [DOMPurify](https://github.com/cure53/DOMPurify) |
| Icons | [Lucide](https://lucide.dev) |
| Fonts | [Sora](https://fonts.google.com/specimen/Sora) (UI) and [Martian Mono](https://fonts.google.com/specimen/Martian+Mono) (code), bundled for offline use |
| Live Server | A service worker ([`client/public/sw.js`](client/public/sw.js)) |

## Project structure

```
.
├── client/                  # the Rift web app
│   ├── index.html           # workbench layout
│   ├── public/
│   │   ├── favicon.svg      # Rift logo
│   │   └── sw.js            # Live Server (service worker)
│   ├── src/
│   │   ├── main.js          # startup + all commands and shortcuts
│   │   ├── store.js         # app state + event bus
│   │   ├── api.js           # one file API for demo / local folder / backend
│   │   ├── demoFs.js        # browser-storage workspace
│   │   ├── localFs.js       # real folders (File System Access API)
│   │   ├── workspace.js     # open file/folder, import, save as, download
│   │   ├── liveServer.js    # Live Server extension
│   │   ├── layout.js        # panels, drawers, resizing, phone layout
│   │   ├── commands.js      # command registry + keyboard shortcuts
│   │   ├── menubar.js       # File / Edit / View … menus
│   │   ├── palette.js       # command palette + quick open
│   │   ├── editorTheme.js   # editor colours
│   │   ├── brand.js         # name, logo, tagline
│   │   ├── style.css        # design tokens + all styles
│   │   └── panels/          # explorer, editor, tabs, preview, terminal,
│   │                        # search, output, agent, start page, views
│   └── start-dev.cmd        # Windows: double-click to run
└── docs/                    # planning docs and the step-by-step build guide
```

## Roadmap

| | Milestone | What it adds |
|---|---|---|
| ✅ | Frontend workbench | Editor, explorer, tabs, preview, search, palette, menus, mobile layout |
| ✅ | Real files | Open Folder / File, import, save as, recent folders |
| ✅ | Live Server | Real web server for the workspace with live reload |
| ✅ | Backend: file API | Node + Express server for real files in `workspace/` (build guide steps 1–2) |
| ✅ | Terminal | Real shell (PowerShell / bash) in the Panel via node-pty; this computer only until login (step 4) |
| ✅ | Run and watch | Run/Stop with app preview, file viewers (images, PDF, media, CSV), auto-refresh on disk changes (steps 5–7) |
| ✅ | Git | Changes, diffs, stage, commit, branches, recent commits; push/pull in the terminal (step 9) |
| ✅ | AI agent | Claude Code and Codex agents (your subscriptions), streaming chat with Claude, OpenAI, Gemini, Groq, OpenRouter or Ollama (step 10), and file edits with diff review and undo for every model (step 11) |
| 🟡 | Language servers and debugger | ✅ Autocomplete, hover, errors and go to definition for JS/TS, Python, HTML, CSS, JSON (step 12) · ⬜ breakpoints (step 13) |
| 🟡 | Phone access and plugins | ✅ Login token for other devices, Connect Your Phone (QR), Tailscale / HTTPS, single-port mode, PWA, terminal key row (step 14) · ⬜ plugin system (step 15) |

## Documentation

The [`docs/`](docs) folder has the full plan and a step-by-step build guide. It was written while the project
was still called *MyIDE*, so you'll see that name in it.

| Document | |
|---|---|
| [Vision and scope](docs/01-vision-and-scope.md) | Goals, features, constraints |
| [Architecture](docs/02-architecture.md) | How the client and backend fit together |
| [Tech stack](docs/03-tech-stack.md) | Tools and why they were chosen |
| [Environment setup](docs/04-environment-setup.md) | WSL, Node, Ollama, phone access |
| [Build guide](docs/05-build-guide.md) | Steps 0–15 with code |
| [API reference](docs/06-api-reference.md) | Backend endpoints and WebSocket messages |
| [Security](docs/07-security.md) | Keeping a server that runs commands safe |
| [Development process](docs/08-development-process.md) | Workflow, milestones, testing |
| [Troubleshooting](docs/09-troubleshooting-and-glossary.md) | Common errors, glossary |

A PDF version of the docs is also included: [`MyIDE-Documentation.pdf`](MyIDE-Documentation.pdf). 
