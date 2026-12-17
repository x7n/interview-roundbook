import { cpSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const EXCALIDRAW_FONTS = fileURLToPath(new URL("./node_modules/@excalidraw/excalidraw/dist/prod/fonts", import.meta.url));
const FONT_HOST = "`https://esm.sh/${";

/** The drawing editor names a public font host as its second choice. Its fonts ship with the app, and that address is replaced by the app's own. */
function localExcalidrawFonts(): Plugin {
  let replaced = false;
  return {
    name: "local-excalidraw-fonts",
    transform(code, id) {
      if (!id.includes("@excalidraw/excalidraw") || !code.includes(FONT_HOST)) return;
      replaced = true;
      return { code: code.replaceAll(FONT_HOST, "`${location.origin}/${"), map: null };
    },
    buildEnd(error) {
      if (!error && !replaced) this.error("Excalidraw no longer names its font host where this build expects it. Find the new place before shipping.");
    },
    writeBundle: ({ dir }) => cpSync(EXCALIDRAW_FONTS, `${dir}/fonts`, { recursive: true }),
  };
}

function employerNames(): Plugin {
  const virtualId = "\0virtual:employer-names";
  return {
    name: "employer-name-projection",
    resolveId: (id) => id === "virtual:employer-names" ? virtualId : undefined,
    load(id) {
      if (id !== virtualId) return;
      const path = fileURLToPath(new URL("./server/discovery/employers.json", import.meta.url));
      this.addWatchFile(path);
      const employers = JSON.parse(readFileSync(path, "utf8")) as { name: string }[];
      return `export default ${JSON.stringify(employers.map((employer) => employer.name))};`;
    },
  };
}

export default defineConfig({
  root: "ui",
  build: { outDir: "../dist/ui", emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  plugins: [react(), employerNames(), localExcalidrawFonts()],
});
