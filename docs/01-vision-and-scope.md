# 1. Vision and scope

## 1.1 Vision

> Open my IDE on my Android phone, edit any project file, preview Markdown and websites, run a
> development server, debug errors, commit to Git and ask an AI agent to change several files,
> all from one web app that I built myself and that costs nothing to run.

## 1.2 Why build it instead of using VS Code?

1. **Learning.** I want to understand how an IDE works inside: how a browser runs a terminal, how
   preview works, how autocomplete and debuggers talk to the editor, and how AI agents like Claude Code
   and Codex edit code.
2. **Ownership.** No subscriptions and no dependence on a paid AI plan.
3. **Mobile.** VS Code's web version isn't designed for touch screens. I'll design for the phone first.

## 1.3 Goals

| ID | Goal |
|---|---|
| G1 | Edit any text file in a workspace folder with syntax highlighting and tabs |
| G2 | Run real shell commands (npm, node, python, git) from the browser |
| G3 | Preview websites live and render common document types |
| G4 | Debug Node.js programs with breakpoints and variable inspection |
| G5 | Use Git (status, diff, commit, branch, log) without the terminal |
| G6 | Chat with an AI and let an AI agent change several files safely (review and undo) |
| G7 | Be comfortable to use on a 6-inch Android phone |
| G8 | Support simple plugins that add commands and panels |
| G9 | Use only free and open-source software and free AI tiers |

## 1.4 Non-goals (things I'm deliberately *not* building)

| Non-goal | Why |
|---|---|
| Pixel-perfect VS Code clone | Copying the UI teaches less than designing my own |
| Running real VS Code extensions from the Marketplace | Needs the full VS Code extension host, and Marketplace terms forbid it |
| Multi-user or public hosting | Security and cost problems. This is for me only. |
| Running code inside the browser (WebContainers) | Using a real server teaches more and supports every language |
| iOS-specific work | Android Chrome is the target. iOS Safari may mostly work anyway. |

## 1.5 Feature list

Priority: **P0** = needed for v1.0, **P1** = important, **P2** = nice to have.

### File management
| Feature | Priority | Build step |
|---|---|---|
| File tree (folders expand and collapse) | P0 | 2–3 |
| Open file in a tab, multiple tabs, dirty marker | P0 | 3 |
| Create, rename and delete files and folders | P0 | 2–3 |
| Tree auto-refreshes when files change on disk | P0 | 7 |
| Search across files | P0 | 8 |
| Upload and download files | P2 | later |

### Editor
| Feature | Priority | Build step |
|---|---|---|
| Syntax highlighting for HTML, CSS, JS, TS, JSON, MD, Python | P0 | 3 |
| Save (Ctrl+S and a button) | P0 | 3 |
| Find and replace in a file | P0 | 8 |
| Autocomplete, hover and error underlines (language servers) | P1 | 12 |
| Format document (Prettier) | P2 | later |

### Preview
| Feature | Priority | Build step |
|---|---|---|
| Live website preview in an iframe | P0 | 5 |
| Markdown preview | P0 | 6 |
| Image, SVG, JSON, CSV viewers | P1 | 6 |
| PDF viewer | P2 | 6 |

### Run and debug
| Feature | Priority | Build step |
|---|---|---|
| Integrated terminal (bash) | P0 | 4 |
| Run and Stop a configured command, with an output panel | P0 | 5 |
| Node.js debugger: breakpoints, step, variables | P1 | 13 |
| Python debugger (debugpy + DAP) | P2 | later |

### Git
| Feature | Priority | Build step |
|---|---|---|
| Changed files list and diff view | P0 | 9 |
| Stage and commit | P0 | 9 |
| Branches (list, switch, create) and log | P1 | 9 |
| Push and pull | P2 | 9 / terminal |

### AI
| Feature | Priority | Build step |
|---|---|---|
| Chat panel with streaming replies | P0 | 10 |
| "Include current file" context | P0 | 10 |
| Agent mode: read, search, edit and run tools | P0 | 11 |
| Diff review (accept or reject per file) | P0 | 11 |
| Undo accepted AI changes | P0 | 11 |
| Command approval before the agent runs shell commands | P0 | 11 |
| Switch between local (Ollama) and free cloud models | P1 | 10 |

### Mobile and platform
| Feature | Priority | Build step |
|---|---|---|
| Responsive single-panel layout and bottom nav | P0 | 14 |
| Extra key row (Tab, Esc, brackets, arrows, Ctrl) | P0 | 14 |
| Access from the phone over Wi-Fi or Tailscale | P0 | 14 |
| Login token | P0 | 14 |
| Installable PWA | P1 | 14 |
| Command palette | P1 | 15 |
| Plugin system | P1 | 15 |

## 1.6 Constraints

| Constraint | Effect on the design |
|---|---|
| **₹0 budget** | Open-source tools only. AI comes from Ollama or free cloud tiers (rate-limited). |
| **Laptop: i5-12500H, 16 GB RAM, Intel Iris Xe, no dedicated GPU** | Local AI runs on the CPU, so it's slow (a few words per second). Use 7B models or smaller. Give WSL around 10 GB RAM. |
| **Windows 11** | Build inside WSL Ubuntu, because `node-pty` and bash work best there |
| **Laptop must be on** | The phone is only a screen. Nothing works if the laptop sleeps. |
| **Single user** | No accounts or multi-tenancy. One secret token is enough. |

## 1.7 Success criteria for v1.0

From my phone, away from home, using Tailscale, I can:

1. Open a small React or HTML project.
2. Edit two files and save them.
3. Run `npm run dev` and see the site in the preview.
4. Set a breakpoint in a Node script and inspect a variable.
5. Ask the AI agent to "add a footer to every page", review the diffs, accept them, then undo one.
6. Commit the result to Git.

…without touching the laptop.
