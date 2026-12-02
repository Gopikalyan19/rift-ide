# 9. Troubleshooting, glossary and references

## 9.1 Troubleshooting

| Problem | Likely cause | Fix |
|---|---|---|
| `npm i node-pty` fails with gyp or compiler errors | Missing build tools | `sudo apt install -y build-essential python3`, then use Node 22 LTS and reinstall |
| Terminal connects but shows nothing | WebSocket not proxied | `vite.config.ts` → `"/ws": { target: "ws://localhost:4000", ws: true }` |
| Terminal text wraps strangely | PTY size isn't in sync | Send `resize` on open and on every `ResizeObserver` callback |
| Two terminals open in development | React StrictMode double effect | Normal in development. Make sure the cleanup closes the WebSocket. |
| File tree doesn't update | Code is under `/mnt/c/...` | Move the project to `~/myide`. inotify doesn't work on Windows drives in WSL. |
| `ENOSPC: System limit for number of file watchers reached` | inotify limit | `echo fs.inotify.max_user_watches=524288 \| sudo tee -a /etc/sysctl.conf && sudo sysctl -p` |
| Preview shows "Nothing is running on port" | Dev server not started, or a different port | Press Run and check the port in the output |
| Preview of a Vite app is blank or 404s | Absolute asset URLs under `/preview/5173/` | Run `npx vite --base /preview/5173/`, or open the port directly |
| POST requests inside the preview hang | `express.json()` consumed the body | Mount the preview proxy **before** `express.json()` |
| Stop doesn't kill the dev server | Child processes survive | Spawn with `detached: true` and kill with `process.kill(-pid)` |
| `rg` route returns 500 when nothing matches | rg exits with code 1 for no matches | Treat exit code 1 as "no results" |
| Git commands fail with "dubious ownership" | Repository owned by another user (often `/mnt/c`) | `git config --global --add safe.directory <path>`, or keep repos in `~` |
| Files show every line as changed in Git | CRLF vs LF line endings | `git config --global core.autocrlf input` and keep files in WSL |
| Phone can't reach `http://<ip>:5173` | WSL NAT networking or the firewall | Enable `networkingMode=mirrored`, add firewall rules (§4.7), and run Vite with `--host` |
| Works on Wi-Fi but not on mobile data | Not using Tailscale | Install Tailscale on both devices and use the Tailscale name or IP |
| Ollama is very slow | CPU-only inference | Use `qwen2.5-coder:1.5b` for chat, or Gemini free tier. Close other apps. |
| Ollama "out of memory" | WSL memory limit too low | Raise `memory=` in `.wslconfig`, then `wsl --shutdown` |
| Agent never calls tools, or invents tools | Model too small or not tool-trained | Use a tool-capable model. Switch agent mode to Gemini. |
| `JSON.parse` error on tool arguments | Small model produced invalid JSON | Already caught. The error goes back to the model, which retries. Use a bigger model if it repeats. |
| Gemini returns 429 | Free-tier rate limit | Wait, or switch to Ollama or OpenRouter temporarily |
| LSP gives no completions | Wrong `rootUri` or `documentUri`, or server not installed | Check `/api/info` root, `which typescript-language-server`, and the server's stderr |
| Debugger never pauses | Breakpoint URL mismatch | Use `pathToFileURL(absPath).href`. Lines are 0-based in CDP. |
| `Address already in use :9229` | Old debug process still alive | `pkill -f inspect-brk` |
| Phone keyboard covers the key row | Viewport not tracked | Use the `visualViewport` resize handler (step 14.2) |
| Layout jumps when scrolling on Android | `100vh` includes the browser bar | Use `100dvh` |

## 9.2 Glossary

| Term | Meaning |
|---|---|
| **API** | A defined way for programs to talk to each other. Here, the HTTP routes the client calls. |
| **WebSocket** | A long-lived, two-way connection between browser and server, used for anything live |
| **PTY (pseudo-terminal)** | A fake terminal device that makes programs behave as if a human is typing (colours, Ctrl+C, vim) |
| **xterm.js** | A terminal *emulator* in the browser. It draws text and sends keystrokes but runs nothing itself. |
| **Process group** | A process and its children, which you can signal together (`kill -pid`) |
| **Reverse proxy** | A server that forwards requests to another server (the `/preview` route) |
| **iframe** | A web page embedded inside another page |
| **Path traversal** | An attack using `../` to reach files outside the allowed folder |
| **Command injection** | An attack that sneaks shell commands into input that is concatenated into a command |
| **LSP (Language Server Protocol)** | A standard way for editors to get completions and errors from language-specific servers |
| **JSON-RPC** | A simple request/response message format used by LSP and DAP |
| **CDP (Chrome DevTools Protocol)** | The protocol Chrome DevTools uses to debug JavaScript. Node supports it through `--inspect`. |
| **DAP (Debug Adapter Protocol)** | VS Code's standard debugger protocol, so one UI works with many languages |
| **LLM** | Large language model (Qwen, Gemini, Claude, GPT) |
| **Tool calling** | The model replies with a structured request to run a named function with arguments |
| **Agent loop** | Repeat: model → tool calls → results → model … until it stops calling tools |
| **Context window** | The maximum text a model can consider at once |
| **Prompt injection** | Text in data (files, web pages) that tries to give the AI instructions |
| **Ollama** | A program that runs open LLMs locally and exposes an HTTP API |
| **PWA** | Progressive Web App: a website installable to the home screen |
| **Tailscale** | A free private network (VPN-like) connecting your devices securely |
| **WSL** | Windows Subsystem for Linux: real Linux running inside Windows |
| **HMR** | Hot module replacement: dev servers update the page without a full reload |
| **Monorepo** | One repository containing several related packages (server and client) |

## 9.3 References

### Core libraries
- xterm.js: https://xtermjs.org
- node-pty: https://github.com/microsoft/node-pty
- CodeMirror 6 (docs and examples, including the breakpoint gutter): https://codemirror.net
- @uiw/react-codemirror: https://uiwjs.github.io/react-codemirror/
- chokidar: https://github.com/paulmillr/chokidar
- ripgrep: https://github.com/BurntSushi/ripgrep
- Express 5: https://expressjs.com
- ws: https://github.com/websockets/ws
- Zustand: https://zustand.docs.pmnd.rs
- Vite: https://vite.dev

### Protocols
- Language Server Protocol: https://microsoft.github.io/language-server-protocol/
- Debug Adapter Protocol: https://microsoft.github.io/debug-adapter-protocol/
- Chrome DevTools Protocol: https://chromedevtools.github.io/devtools-protocol/

### AI
- Ollama: https://ollama.com and https://github.com/ollama/ollama (API docs and OpenAI compatibility)
- Google AI Studio (Gemini free key): https://aistudio.google.com
- OpenRouter (free models): https://openrouter.ai
- OpenAI Node SDK (used as a generic client): https://github.com/openai/openai-node

### Real IDEs to study (open source)
- code-server (VS Code in the browser): https://github.com/coder/code-server
- VS Code source: https://github.com/microsoft/vscode (look at `src/vs/workbench/contrib/terminal`)
- Eclipse Theia: https://github.com/eclipse-theia/theia
- Open VSX (open extension registry): https://open-vsx.org
- Cline (open-source AI coding agent): https://github.com/cline/cline
- Aider (open-source AI pair programmer): https://github.com/Aider-AI/aider

### Networking
- WSL networking (mirrored mode): https://learn.microsoft.com/windows/wsl/networking
- Tailscale: https://tailscale.com/kb
