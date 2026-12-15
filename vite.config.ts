import { cpSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const EXCALIDRAW_FONTS = new URL("./node_modules/@excalidraw/excalidraw/dist/prod/fonts", import.meta.url).pathname;

export default defineConfig({
  root: "ui",
  build: { outDir: "../dist/ui", emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  plugins: [
    react(),
    {
      // Excalidraw falls back to a public font host when its own copies are missing.
      name: "bundle-excalidraw-fonts",
      apply: "build",
      writeBundle: ({ dir }) => cpSync(decodeURIComponent(EXCALIDRAW_FONTS), `${dir}/fonts`, { recursive: true }),
    },
  ],
  server: { proxy: { "/api": { target: "http://127.0.0.1:4317", changeOrigin: true, headers: { origin: "http://127.0.0.1:4317" } } } },
});
