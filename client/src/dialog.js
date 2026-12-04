// Promise-based dialogs that replace the browser's prompt() and confirm().
import { esc } from "./ui.js";

const root = () => document.getElementById("overlay-root");

export function openDialog(html, setup) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    overlay.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
    const prevFocus = document.activeElement;
    const close = (value) => {
      overlay.remove();
      prevFocus?.focus?.();
      resolve(value);
    };
    overlay.addEventListener("pointerdown", (e) => e.target === overlay && close(null));
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(null);
      }
    });
    root().appendChild(overlay);
    setup(overlay.querySelector(".dialog"), close);
  });
}

/**
 * Ask for a text value. `validate(value)` may return an error message.
 * selectStem: select the file name without its extension (like VS Code rename).
 */
export function ask({ title, message = "", value = "", placeholder = "", confirmText = "OK", selectStem = false, validate }) {
  return openDialog(
    `<h3>${esc(title)}</h3>
     ${message ? `<p>${esc(message)}</p>` : ""}
     <label class="field"><input autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" value="${esc(value)}"></label>
     <div class="error-text"></div>
     <div class="dialog-actions">
       <button class="btn" data-act="cancel">Cancel</button>
       <button class="btn primary" data-act="ok">${esc(confirmText)}</button>
     </div>`,
    (dlg, close) => {
      const input = dlg.querySelector("input");
      const err = dlg.querySelector(".error-text");
      const submit = () => {
        const v = input.value.trim();
        const problem = !v ? "Please enter a name." : validate?.(v);
        if (problem) {
          err.textContent = problem;
          return input.focus();
        }
        close(v);
      };
      input.addEventListener("input", () => (err.textContent = ""));
      input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), submit()));
      dlg.querySelector('[data-act="ok"]').addEventListener("click", submit);
      dlg.querySelector('[data-act="cancel"]').addEventListener("click", () => close(null));
      input.focus();
      const dot = value.lastIndexOf(".");
      if (selectStem && dot > 0) input.setSelectionRange(0, dot);
      else input.select();
    }
  );
}

/**
 * Ask the user to pick one of several buttons. Resolves with the button id, or null if dismissed.
 * buttons: [{ id, label, variant?: "primary" | "danger" }]
 */
export function choose({ title, message = "", buttons }) {
  return openDialog(
    `<h3>${esc(title)}</h3>
     ${message ? `<p>${esc(message)}</p>` : ""}
     <div class="dialog-actions">
       ${buttons.map((b) => `<button class="btn ${b.variant ?? ""}" data-id="${esc(b.id)}">${esc(b.label)}</button>`).join("")}
     </div>`,
    (dlg, close) => {
      dlg.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => close(b.dataset.id)));
      (dlg.querySelector(".btn.primary, .btn.danger") ?? dlg.querySelector(".btn")).focus();
    }
  );
}

export async function confirmDanger(title, message, confirmText = "Delete") {
  return (await choose({ title, message, buttons: [{ id: "cancel", label: "Cancel" }, { id: "ok", label: confirmText, variant: "danger" }] })) === "ok";
}
