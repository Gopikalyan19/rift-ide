// Extension registry: every built-in extension, its details page content, and whether it's enabled.
// Disabling an extension really turns its feature off (e.g. HTML highlighting, Markdown preview, Live Server).
import { emit } from "./store.js";
import { live, setLive } from "./liveServer.js";

const KEY = "rift.ext.disabled";
const disabled = new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]"));

export function isEnabled(id) {
  if (id === "live-server") return live.enabled;
  return !disabled.has(id);
}

export function setEnabled(id, on) {
  if (id === "live-server") return setLive(on);
  on ? disabled.delete(id) : disabled.add(id);
  localStorage.setItem(KEY, JSON.stringify([...disabled]));
  emit("extensions");
}

/** Which language extension handles a file extension (used by the editor). */
export const languageExtensionFor = (ext) => EXTENSIONS.find((e) => e.languages?.some((l) => l.ext.includes(ext)))?.id;

const today = "2026-12-02";

export const EXTENSIONS = [
  {
    id: "live-server",
    name: "Live Server",
    publisher: "Rift",
    version: "1.0.0",
    icon: "Radio",
    color: "#9a8cff",
    description: "Serve the workspace as a real website with live reload",
    categories: ["Other", "Web"],
    updated: today,
    size: "4 KB",
    readme: `
Launch a local web server for your workspace with **live reload**, the way VS Code's *Live Server* does.
The server runs inside your browser as a service worker, so there's nothing to install.

## Features

- Serves every file in the workspace at \`/live/…\`, so links, images, fonts, \`fetch()\` and JS modules work like on a real site.
- **Live reload as you type.** Every open page reloads when you edit, even before you save.
- Works with the demo workspace, a folder opened from your computer, and the Rift backend.
- The **Preview** panel uses the live server automatically.

## How to use

1. Open an \`.html\` file, or keep an \`index.html\` in the workspace.
2. Click **Live** in the status bar, press \`Alt+L\`, or choose **Run → Live Server: Go Live**.
3. Your site opens in a new browser tab. Edit in Rift and watch it update.

## Requirements

Browsers only allow service workers on **localhost** or **https**.
On \`http://<your-lan-ip>\` (for example on a phone over Wi‑Fi) Rift uses its built-in preview instead.

> Keep the Rift tab open: the live server reads your files from it.
`,
    commands: [
      { title: "Live Server: Go Live (open in browser)", keys: "Alt+L" },
      { title: "Live Server: Open in Browser", keys: "" },
      { title: "Live Server: Stop", keys: "" },
    ],
    settings: [{ key: "liveServer.enabled", desc: "Serve the workspace at /live/ and reload pages on every edit.", value: "true" }],
    changelog: `
## 1.0.0 (${today})
- First release: service-worker web server at \`/live/\`.
- Live reload on every edit through a broadcast channel.
- \`/about\` resolves to \`about.html\` or \`about/index.html\`.
- Friendly 404, 503 and 504 pages.
`,
  },
  {
    id: "lang-js",
    name: "JavaScript & TypeScript",
    publisher: "Rift",
    version: "1.0.0",
    icon: "FileCode",
    color: "#cbcb41",
    description: "Syntax highlighting, bracket matching and folding",
    categories: ["Programming Languages"],
    updated: today,
    size: "180 KB",
    languages: [
      { name: "JavaScript", ext: ["js", "mjs", "cjs"] },
      { name: "JavaScript React", ext: ["jsx"] },
      { name: "TypeScript", ext: ["ts"] },
      { name: "TypeScript React", ext: ["tsx"] },
    ],
    readme: `
Language support for **JavaScript** and **TypeScript**, including JSX and TSX.

## Features

- Syntax highlighting with Rift's theme
- Bracket matching and auto-closing brackets and quotes
- Code folding (hover the line numbers)
- Smart indentation

## Coming later

Autocomplete, hover info and error checking arrive with the language server (build guide, step 12).
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release, powered by CodeMirror's JavaScript mode.\n`,
  },
  {
    id: "lang-html",
    name: "HTML",
    publisher: "Rift",
    version: "1.0.0",
    icon: "Code",
    color: "#e37933",
    description: "Syntax highlighting and live preview",
    categories: ["Programming Languages"],
    updated: today,
    size: "64 KB",
    languages: [{ name: "HTML", ext: ["html", "htm"] }],
    readme: `
Language support for **HTML**, including embedded CSS and JavaScript.

## Features

- Highlighting for tags, attributes and embedded \`<style>\` / \`<script>\`
- Auto-closing tags
- Live preview side by side (\`Ctrl+Shift+V\`), or as a real site with **Live Server**
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release.\n`,
  },
  {
    id: "lang-css",
    name: "CSS",
    publisher: "Rift",
    version: "1.0.0",
    icon: "Palette",
    color: "#519aba",
    description: "Syntax highlighting for stylesheets",
    categories: ["Programming Languages"],
    updated: today,
    size: "38 KB",
    languages: [{ name: "CSS", ext: ["css"] }],
    readme: `
Language support for **CSS**.

## Features

- Highlighting for selectors, properties, values and units
- Bracket matching and folding
- Changes show instantly in the HTML preview and in Live Server pages
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release.\n`,
  },
  {
    id: "lang-json",
    name: "JSON",
    publisher: "Rift",
    version: "1.0.0",
    icon: "Braces",
    color: "#cbcb41",
    description: "Highlighting and syntax error checking",
    categories: ["Programming Languages", "Linters"],
    updated: today,
    size: "22 KB",
    languages: [{ name: "JSON", ext: ["json"] }],
    readme: `
Language support for **JSON**.

## Features

- Syntax highlighting
- **Error checking:** mistakes like a missing comma appear in the **Problems** panel with their line number
- Formatted preview of the data
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release with syntax error reporting.\n`,
  },
  {
    id: "lang-md",
    name: "Markdown",
    publisher: "Rift",
    version: "1.0.0",
    icon: "Info",
    color: "#519aba",
    description: "Highlighting and rendered preview",
    categories: ["Programming Languages", "Formatters"],
    updated: today,
    size: "96 KB",
    languages: [{ name: "Markdown", ext: ["md", "markdown"] }],
    readme: `
Language support for **Markdown**.

## Features

- Highlighting for headings, emphasis, links, lists and code
- **Rendered preview** side by side (\`Ctrl+Shift+V\`), with GitHub-style tables and task lists
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release with GitHub-flavoured preview.\n`,
  },
  {
    id: "lang-py",
    name: "Python",
    publisher: "Rift",
    version: "1.0.0",
    icon: "FileCode",
    color: "#3572a5",
    description: "Syntax highlighting for Python",
    categories: ["Programming Languages"],
    updated: today,
    size: "41 KB",
    languages: [{ name: "Python", ext: ["py"] }],
    readme: `
Language support for **Python**.

## Features

- Syntax highlighting, indentation and folding

## Coming later

Running scripts (backend, step 5), autocomplete with Pyright (step 12) and debugging with debugpy.
`,
    changelog: `\n## 1.0.0 (${today})\n- Initial release.\n`,
  },
];

export const getExtension = (id) => EXTENSIONS.find((e) => e.id === id);
