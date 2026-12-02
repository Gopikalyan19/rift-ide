import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    host: true, // lets your phone on the same Wi-Fi open the dev server
    proxy: {
      // These forward to the backend once it exists (server step).
      "/api": "http://localhost:4000",
      "/preview": "http://localhost:4000",
      "/ws": { target: "ws://localhost:4000", ws: true },
    },
  },
});
