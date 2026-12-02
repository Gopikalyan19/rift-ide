// Back / forward through the files you've visited (Alt+← / Alt+→), like VS Code.
import { state, on } from "./store.js";
import { openFile } from "./files.js";

const stack = [];
let index = -1;
let navigating = false;

export function initNav() {
  on("active", () => {
    if (navigating || !state.active || stack[index] === state.active) return;
    stack.splice(index + 1);
    stack.push(state.active);
    if (stack.length > 50) stack.shift();
    index = stack.length - 1;
  });
  on("renamed", ({ from, to }) => stack.forEach((p, i) => p === from && (stack[i] = to)));
}

async function go(step) {
  const target = index + step;
  if (target < 0 || target >= stack.length) return;
  index = target;
  navigating = true;
  try { await openFile(stack[index]); } finally { navigating = false; }
}

export const back = () => go(-1);
export const forward = () => go(1);
export const canBack = () => index > 0;
export const canForward = () => index < stack.length - 1;
