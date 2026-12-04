import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// server/.env holds API keys for the AI providers (see .env.example); it's optional
try { process.loadEnvFile(path.join(here, "../.env")); } catch { /* no .env */ }

export const PORT = Number(process.env.PORT ?? 4000);
// localhost by default; anyone else who reaches this server must log in with the access token (auth.js)
// `npm run lan` (or --lan) listens on every network address for the single-port phone mode; other devices log in (auth.js)
export const HOST = process.env.HOST ?? (process.argv.includes("--lan") ? "0.0.0.0" : "127.0.0.1");
// the folder Rift edits; override with WORKSPACE=C:\path\to\project
export const ROOT = path.resolve(process.env.WORKSPACE ?? path.join(here, "../../workspace"));
