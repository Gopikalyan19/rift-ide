// File viewers (build guide step 6): images, PDF, audio and video open in a viewer tab instead of the text editor.
import * as api from "../api.js";
import { icon } from "../icons.js";
import { esc, extname, basename } from "../ui.js";

const TYPES = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  ico: "image/x-icon", bmp: "image/bmp", pdf: "application/pdf",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  // can't be shown, but must not open as text either
  zip: "", gz: "", exe: "", dll: "", woff: "", woff2: "", ttf: "", otf: "", eot: "", class: "", jar: "", psd: "",
};

export const isBinary = (path) => extname(path) in TYPES;

let url = null;
let renderId = 0;

/** Draw the viewer for a binary tab into `el`. */
export async function renderViewer(el, tab) {
  const id = ++renderId;
  const type = TYPES[extname(tab.path)];
  const name = esc(basename(tab.path));
  if (!type) return message(el, "FileText", `${name} is a binary file`, "It can't be shown or edited in Rift.");

  el.innerHTML = `<div class="viewer"><div class="preview-empty">Loading…</div></div>`;
  let blob;
  try {
    blob = new Blob([await api.readBlob(tab.path)], { type }); // set the type: phones won't show a typeless PDF
  } catch (e) {
    return id === renderId && message(el, "CircleX", `Couldn't open ${name}`, e.message);
  }
  if (id !== renderId) return; // another tab was opened meanwhile
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(blob);

  const size = blob.size < 1024 ? `${blob.size} B` : blob.size < 1048576 ? `${(blob.size / 1024).toFixed(1)} KB` : `${(blob.size / 1048576).toFixed(1)} MB`;
  const media = type.startsWith("image/") ? `<img src="${url}" alt="${name}">`
    : type.startsWith("audio/") ? `<audio src="${url}" controls></audio>`
    : type.startsWith("video/") ? `<video src="${url}" controls></video>`
    // shortcut: Android Chrome may download a PDF instead of showing it; pdfjs-dist renders it on a canvas if that matters
    : `<iframe src="${url}" title="${name}"></iframe>`;
  el.innerHTML = `<div class="viewer${type === "application/pdf" ? " pdf" : ""}">${media}<div class="viewer-info">${name} · ${size}</div></div>`;
  const img = el.querySelector("img");
  img?.addEventListener("load", () => (el.querySelector(".viewer-info").textContent += ` · ${img.naturalWidth} × ${img.naturalHeight}`));
}

function message(el, ic, title, text) {
  el.innerHTML = `<div class="preview-empty">${icon(ic, 22)}<div style="color:var(--text-2);font-weight:500">${title}</div><div>${esc(text)}</div></div>`;
}
