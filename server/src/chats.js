// Chat history for the Agent panel: one JSON file per chat in server/.data/chats (not in Git).
// Rift keeps its own copy, because Claude Code's transcript format is internal and changes between versions.
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.data/chats");
const file = (id) => {
  if (!/^[\w-]{1,64}$/.test(id)) throw Object.assign(new Error("Bad chat id"), { status: 400 });
  return path.join(DIR, `${id}.json`);
};

export const chatsRouter = express.Router();

chatsRouter.get("/", async (_req, res) => {
  const names = await fs.readdir(DIR).catch(() => []);
  const chats = await Promise.all(names.filter((n) => n.endsWith(".json")).map(async (n) => {
    try {
      const c = JSON.parse(await fs.readFile(path.join(DIR, n), "utf8"));
      return { id: c.id, title: c.title, model: c.model, updated: c.updated };
    } catch { return null; }
  }));
  res.json(chats.filter(Boolean).sort((a, b) => b.updated - a.updated).slice(0, 100));
});

chatsRouter.get("/:id", async (req, res) => res.json(JSON.parse(await fs.readFile(file(req.params.id), "utf8"))));

chatsRouter.put("/:id", async (req, res) => {
  const { title, model, mode, session, messages } = req.body ?? {};
  if (!Array.isArray(messages)) throw Object.assign(new Error("messages must be a list"), { status: 400 });
  await fs.mkdir(DIR, { recursive: true });
  const chat = { id: req.params.id, title: String(title ?? "Chat").slice(0, 120), model, mode, session: session ?? null, messages, updated: Date.now() };
  await fs.writeFile(file(req.params.id), JSON.stringify(chat));
  res.json({ ok: true });
});

chatsRouter.delete("/:id", async (req, res) => {
  await fs.rm(file(req.params.id), { force: true });
  res.json({ ok: true });
});
