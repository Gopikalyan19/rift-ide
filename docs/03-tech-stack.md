# 3. Tech stack

Everything here is **free and open source**. The only exceptions are the optional free cloud AI tiers,
which are free to use but not open source.

## 3.1 Platform

| Tool | Version | Purpose | Why this one |
|---|---|---|---|
| **Windows 11 + WSL2 (Ubuntu)** | latest | Linux environment on the laptop | `node-pty`, bash, ripgrep and language servers all work natively on Linux |
| **Node.js** | 22 LTS (through `nvm`) | Server runtime and build tools | Same language (TypeScript) on client and server |
| **Git** | latest | Version control, and a feature of the IDE | Standard |
| **build-essential, python3** | — | Compiling `node-pty` | Native module needs a C++ toolchain |
| **ripgrep (`rg`)** | latest | Search across files | The search engine VS Code itself uses |
| **VS Code (desktop) + WSL extension** | latest | Tool for *building* MyIDE | Until MyIDE can build itself |

## 3.2 Server (Node.js)

| Package | Purpose |
|---|---|
| `express` (v5) | HTTP routes. v5 catches errors from `async` handlers automatically. |
| `ws` | WebSocket server |
| `node-pty` | Real pseudo-terminals, so programs like `vim` and `htop` work |
| `chokidar` | Cross-platform file watching |
| `openai` | Client for any OpenAI-compatible API (Ollama, Gemini, OpenRouter, Groq) |
| `chrome-remote-interface` | Talks to Node's `--inspect` debugger (Chrome DevTools Protocol) |
| `dotenv` | Loads `.env` settings |
| `typescript`, `tsx` | TypeScript and a fast dev runner with watch mode |
| `vitest`, `supertest` | Unit and HTTP tests |

Language servers (installed globally in WSL with npm, step 12):

| Package | Languages |
|---|---|
| `typescript-language-server` + `typescript` | JS, TS, JSX, TSX |
| `pyright` | Python |
| `vscode-langservers-extracted` | HTML, CSS, JSON |

## 3.3 Client (browser)

| Package | Purpose |
|---|---|
| `react`, `react-dom`, `typescript` | UI |
| `vite` | Dev server and bundler. Its proxy forwards `/api` and `/ws` to the backend. |
| `zustand` | Global state |
| `@uiw/react-codemirror` | React wrapper for CodeMirror 6 |
| `@codemirror/lang-javascript`, `-html`, `-css`, `-json`, `-markdown`, `-python` | Syntax modes |
| `@codemirror/search` | Find and replace (bundled in basic setup) |
| `@codemirror/merge` | Side-by-side or unified diff view for Git and AI changes |
| `codemirror-languageserver` | Connects CodeMirror to a language server over WebSocket |
| `@xterm/xterm`, `@xterm/addon-fit` | Terminal UI and auto-sizing |
| `react-markdown`, `remark-gfm` | Markdown preview with tables and task lists |
| `pdfjs-dist` | PDF rendering fallback |
| `papaparse` | CSV parsing |
| `vite-plugin-pwa` (optional) | Service worker and manifest for "Add to home screen" |

## 3.4 AI (all free)

| Option | Cost | Speed on my laptop | Quality | Privacy |
|---|---|---|---|---|
| **Ollama + `qwen2.5-coder:7b`** | Free | Slow (CPU only, a few tokens per second) | Good for explaining code and small edits | 100% local |
| **Ollama + `qwen2.5-coder:1.5b`** | Free | Fast | Weak. Use only for quick completions. | 100% local |
| **Google AI Studio (Gemini) free tier** | Free (rate-limited) | Fast | Strong. Best free choice for agent tasks. | Free-tier data may be used to improve Google's products |
| **OpenRouter `:free` models** | Free (rate-limited) | Varies | Varies | Depends on the provider |
| **Groq free tier** | Free (rate-limited) | Very fast | Good open models | Check their terms |

All of these expose an **OpenAI-compatible** endpoint, so MyIDE uses one client and three settings:

```env
# Local
AI_URL=http://localhost:11434/v1
AI_KEY=ollama
AI_MODEL=qwen2.5-coder:7b

# Gemini free tier (create a key at https://aistudio.google.com)
# AI_URL=https://generativelanguage.googleapis.com/v1beta/openai/
# AI_KEY=<your key>
# AI_MODEL=<a current Gemini Flash model name from AI Studio>
```

> **Tool calling:** the agent (step 11) needs a model that supports *tools / function calling*.
> Qwen 2.5 and Gemini models do. If a local model ignores tools or produces broken JSON, use Gemini for agent mode.

## 3.5 Networking

| Tool | Purpose | Cost |
|---|---|---|
| WSL mirrored networking | Lets the phone on the same Wi-Fi reach servers running in WSL | Free |
| **Tailscale** | Private network between my phone and laptop from anywhere, with no open ports | Free personal plan |

## 3.6 Things deliberately *not* used

| Not using | Why |
|---|---|
| Monaco Editor | Poor touch and mobile support |
| WebContainers | Mobile browser limitations, and a commercial licence is needed for some uses. A real server teaches more. |
| isomorphic-git | The real `git` command line is already available on the server |
| Electron | It's a web app, so no desktop wrapper is needed |
| Paid AI APIs | Budget is ₹0 |
