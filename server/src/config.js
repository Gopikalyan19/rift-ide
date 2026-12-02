import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// server/.env holds API keys for the AI providers (see .env.example); it's optional
try { process.loadEnvFile(path.join(here, "../.env")); } catch { /* no .env */ }

export const PORT = Number(process.env.PORT ?? 4000);
// localhost only: anyone who reaches this server can edit your files (login token comes in step 14)
export const HOST = process.env.HOST ?? "127.0.0.1";
// the folder Rift edits; override with WORKSPACE=C:\path\to\project
export const ROOT = path.resolve(process.env.WORKSPACE ?? path.join(here, "../../workspace"));
