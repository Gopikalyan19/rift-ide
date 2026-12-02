// Rift Live Server: a tiny web server that runs inside the browser.
// Every request under /live/ is answered with a file from the open Rift workspace,
// asked for from the Rift tab, so unsaved edits show too. HTML pages get a small script that
// reloads them whenever you edit (BroadcastChannel "rift-live").

const TYPES = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", cjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", xml: "application/xml",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
  mp3: "audio/mpeg", wav: "audio/wav", mp4: "video/mp4", webm: "video/webm",
  wasm: "application/wasm", pdf: "application/pdf",
};

const RELOAD = `<script>/* Rift Live Server: live reload */(()=>{try{const c=new BroadcastChannel("rift-live");c.onmessage=e=>{if(e.data==="reload")location.reload()}}catch{}})();</script>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const base = () => new URL(self.registration.scope).pathname; // "/live/"

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(base())) return;
  if (event.request.method !== "GET" && event.request.method !== "HEAD") return;
  event.respondWith(serve(decodeURIComponent(url.pathname.slice(base().length))));
});

/** Every open window that isn't itself a /live/ page. One of them is the Rift editor. */
async function candidateWindows() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.filter((c) => !new URL(c.url).pathname.startsWith(base()));
}

/** Ask all candidate windows at once; only Rift answers. First answer wins. */
function ask(windows, path) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, status: 504 }), 8000);
    for (const client of windows) {
      const channel = new MessageChannel();
      channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
      client.postMessage({ type: "rift-live-read", path }, [channel.port2]);
    }
  });
}

async function serve(path) {
  if (path === "" || path.endsWith("/")) path += "index.html";
  const windows = await candidateWindows();
  if (!windows.length) return page(503, "Rift is closed", "Open Rift in another tab. The live server serves files from it.");

  let res = await ask(windows, path);
  if (res.status === 504) return page(504, "Rift didn't answer", "Keep the Rift tab open. The live server serves files from it.");
  // /about → about.html or about/index.html, like most static servers
  if (!res.ok && res.status === 404 && !/\.[a-z0-9]+$/i.test(path)) {
    res = await ask(windows, `${path}.html`);
    if (!res.ok) res = await ask(windows, `${path}/index.html`);
  }
  if (!res.ok) {
    if (res.status === 403) return page(403, "Live Server is turned off", "Turn it on again from Rift: Extensions → Live Server, or “Go Live” in the status bar.");
    return page(res.status || 404, "Not found", `There's no file called “${path}” in the workspace.`);
  }

  const ext = (path.split(".").pop() || "").toLowerCase();
  const type = TYPES[ext] || "application/octet-stream";
  let body = res.body;
  if (type.startsWith("text/html")) {
    const text = typeof body === "string" ? body : await body.text();
    body = /<\/body>/i.test(text) ? text.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${RELOAD}</body>`) : text + RELOAD;
  }
  return new Response(body, { status: 200, headers: { "content-type": type, "cache-control": "no-store" } });
}

function page(status, title, message) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d12;color:#c8c8d4;font:15px/1.6 system-ui,sans-serif}
main{max-width:440px;padding:32px}code{font:12px ui-monospace,monospace;color:#5c5c70}h1{margin:8px 0;font-size:22px;color:#f0f0f6;letter-spacing:-.02em}p{margin:0;color:#8a8a9e}</style></head>
<body><main><code>// rift live server · ${status}</code><h1>${title}</h1><p>${message}</p></main>${RELOAD}</body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
