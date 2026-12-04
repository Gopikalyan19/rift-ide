import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

const backend = `localhost:${process.env.RIFT_SERVER_PORT ?? 4000}`; // the Rift server (server/), PORT there

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    host: true, // lets your phone on the same Wi-Fi open the dev server
    allowedHosts: [".ts.net"], // Tailscale's HTTPS names (tailscale serve); IP addresses are always allowed
    proxy: {
      // These forward to the backend once it exists (server step).
      "/api": { target: `http://${backend}`, xfwd: true }, // Run is local-only too
      "/preview": `http://${backend}`,
      "/ws": { target: `ws://${backend}`, ws: true, xfwd: true }, // xfwd: backend sees the real device (terminal is local-only),
    },
  },
});
