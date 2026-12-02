// In-browser "file system" used when the backend isn't running yet (demo mode).
// Files live in localStorage, so your edits survive a page reload.
// Once the Node server exists, api.js talks to it instead and this file isn't used.

const KEY = "rift.fs.v1";

const SEED = {
  dirs: ["notes"],
  files: {
    "README.md": `# Welcome to Rift

You're in **demo mode**: there's no backend yet, so files are stored in your browser.

## Try this
- Open \`index.html\`, change the heading, and watch the **Preview**
- Edit \`style.css\` or \`app.js\`, since the preview inlines them
- Create, rename and delete files from the Explorer (right-click, or long-press on a phone)
- Press **Ctrl+S** (or the save button) to save

| Panel    | Status |
|----------|--------|
| Explorer | Ready |
| Editor   | Ready |
| Preview  | Ready |
| Terminal | needs the backend |
| AI       | coming in step 10 |
`,
    "index.html": `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Demo page</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <h1>Hello from Rift</h1>
    <p>Edit <code>index.html</code> and this preview updates.</p>
    <button id="btn">Click me</button>
    <p id="out"></p>
    <script src="app.js"></script>
  </body>
</html>
`,
    "style.css": `body {
  font-family: system-ui, sans-serif;
  padding: 2rem;
  background: #f0f9ff;
  color: #0c4a6e;
}

button {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 6px;
  background: #0284c7;
  color: white;
  font-size: 1rem;
}
`,
    "app.js": `let clicks = 0;

document.getElementById("btn").addEventListener("click", () => {
  clicks++;
  document.getElementById("out").textContent = \`Clicked \${clicks} time(s)\`;
});
`,
    "notes/todo.md": `# Rift build checklist

- [x] Frontend shell
- [ ] Backend file API
- [ ] Terminal
- [ ] Git panel
- [ ] AI agent
`,
  },
};

let data = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.files) return saved;
  } catch { /* ignore broken storage */ }
  return structuredClone(SEED);
}

function persist() {
  localStorage.setItem(KEY, JSON.stringify(data));
}

/** Validate and normalise a path: no leading/trailing slashes, no "." or ".." segments. */
function clean(p) {
  const parts = String(p ?? "").split("/").filter(Boolean);
  if (!parts.length || parts.some((s) => s === "." || s === "..")) throw new Error(`Invalid path: ${p}`);
  return parts.join("/");
}

const isDir = (p) => data.dirs.includes(p);
const isFile = (p) => Object.hasOwn(data.files, p);
const under = (p, dir) => p === dir || p.startsWith(dir + "/");

function ensureParents(p) {
  const parts = p.split("/");
  for (let i = 1; i < parts.length; i++) {
    const d = parts.slice(0, i).join("/");
    if (isFile(d)) throw new Error(`${d} is a file`);
    if (!isDir(d)) data.dirs.push(d);
  }
}

export function tree() {
  const root = new Map();
  const add = (p, type) => {
    let level = root;
    const parts = p.split("/");
    parts.forEach((name, i) => {
      const last = i === parts.length - 1;
      if (!level.has(name)) {
        level.set(name, { name, path: parts.slice(0, i + 1).join("/"), type: last ? type : "dir", kids: new Map() });
      }
      level = level.get(name).kids;
    });
  };
  data.dirs.forEach((d) => add(d, "dir"));
  Object.keys(data.files).forEach((f) => add(f, "file"));

  const toArray = (level) =>
    [...level.values()]
      .map((n) => (n.type === "dir" ? { name: n.name, path: n.path, type: "dir", children: toArray(n.kids) } : { name: n.name, path: n.path, type: "file" }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  return toArray(root);
}

export function readFile(p) {
  p = clean(p);
  if (!isFile(p)) throw new Error(`File not found: ${p}`);
  return data.files[p];
}

export function writeFile(p, content) {
  p = clean(p);
  if (isDir(p)) throw new Error(`${p} is a folder`);
  ensureParents(p);
  data.files[p] = content;
  persist();
}

export function create(p, type) {
  p = clean(p);
  if (isFile(p) || isDir(p)) throw new Error(`${p} already exists`);
  ensureParents(p);
  if (type === "dir") data.dirs.push(p);
  else data.files[p] = "";
  persist();
}

export function rename(from, to) {
  from = clean(from);
  to = clean(to);
  if (from === to) return;
  if (isFile(to) || isDir(to)) throw new Error(`${to} already exists`);
  if (isFile(from)) {
    ensureParents(to);
    data.files[to] = data.files[from];
    delete data.files[from];
  } else if (isDir(from)) {
    if (under(to, from)) throw new Error("Can't move a folder inside itself");
    ensureParents(to);
    data.dirs = data.dirs.map((d) => (under(d, from) ? to + d.slice(from.length) : d));
    for (const f of Object.keys(data.files)) {
      if (under(f, from)) {
        data.files[to + f.slice(from.length)] = data.files[f];
        delete data.files[f];
      }
    }
  } else throw new Error(`Not found: ${from}`);
  persist();
}

export function remove(p) {
  p = clean(p);
  if (isFile(p)) delete data.files[p];
  else if (isDir(p)) {
    data.dirs = data.dirs.filter((d) => !under(d, p));
    for (const f of Object.keys(data.files)) if (under(f, p)) delete data.files[f];
  } else throw new Error(`Not found: ${p}`);
  persist();
}

/** Case-insensitive text search across all files. Returns [{ path, line, text }]. */
export function search(query, limit = 300) {
  const q = query.toLowerCase();
  const results = [];
  for (const [path, content] of Object.entries(data.files).sort(([a], [b]) => a.localeCompare(b))) {
    const lines = content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        results.push({ path, line: i + 1, text: lines[i] });
        if (results.length >= limit) return results;
      }
    }
  }
  return results;
}

export function reset() {
  data = structuredClone(SEED);
  persist();
}
