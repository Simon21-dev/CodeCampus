import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dev server proxies the API and Socket.IO so the browser sees one origin:
// cookies stay first-party and no CORS preflights are needed.
const API = process.env.VITE_API_PROXY ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: API, changeOrigin: true },
      "/socket.io": { target: API, ws: true, changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: { manualChunks: { monaco: ["monaco-editor"], charts: ["recharts"] } },
    },
  },
});
