// Rift brand: the "Slash" mark.
// Two slanted bars, like a code comment `//`. The space between them is the rift.
// The first bar is solid, the second is lighter, so the mark has depth and a direction (moving forward).
// Every call gets a unique gradient id, so several logos can live on one page.

export const NAME = "Rift";
export const TAGLINE = "Break through.";
export const VERSION = "0.4";

let n = 0;

/** The Slash mark as an inline SVG string. `cls` lets the boot screen animate it. */
export function logo(size = 18, cls = "") {
  const id = `rl${++n}`;
  return `
    <svg class="rift-mark ${cls}" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="${id}" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#8b6dff"/>
          <stop offset="1" stop-color="#2fd3f0"/>
        </linearGradient>
      </defs>
      <path class="slash-a" d="M7.5 26.5 L14.5 5.5" stroke="url(#${id})" stroke-width="5.2" stroke-linecap="round"/>
      <path class="slash-b" d="M17.5 26.5 L24.5 5.5" stroke="url(#${id})" stroke-width="5.2" stroke-linecap="round" opacity=".55"/>
    </svg>`;
}

/** Mark + wordmark. */
export function lockup(size = 18) {
  return `<span class="lockup">${logo(size)}<span class="wordmark">Rift</span></span>`;
}
