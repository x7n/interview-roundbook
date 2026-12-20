import { createHash } from "node:crypto";
import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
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
      const directory = fileURLToPath(new URL("./ui/src/us-tech.json", import.meta.url));
      this.addWatchFile(directory);
      const companies = JSON.parse(readFileSync(directory, "utf8")) as { name: string; aliases: string[] }[];
      return `export default ${JSON.stringify(employers.map((employer) => employer.name))};
        export const ranked = ${JSON.stringify(companies.map(({ name, aliases }) => ({ name, aliases })))};`;
    },
  };
}

function personalRendererInventory(): Plugin {
  const project = fileURLToPath(new URL(".", import.meta.url));
  const normalize = (id: string, asset: boolean) => {
    const path = id.replace(/^\0/, "").split("?")[0]!;
    if (!asset && !isAbsolute(path)) return id;
    const input = relative(project, resolve(project, "ui", path));
    if (input === ".." || input.startsWith("../")) throw new Error(`Renderer input is outside the checkout: ${id}`);
    return input;
  };
  return {
    name: "personal-renderer-inventory",
    writeBundle: {
      order: "post",
      sequential: true,
      handler({ dir }, bundle) {
        if (!dir) throw new Error("Missing renderer output directory");
        const inputs = Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b)).map(([file, output]) => ({
          file,
          sources: [...new Set((output.type === "chunk" ? output.moduleIds : output.originalFileNames)
            .map((id) => normalize(id, output.type === "asset")))].sort(),
        }));
        const files = Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name))).sort()
          .map((file) => [file, createHash("sha256").update(readFileSync(join(dir, file))).digest("hex")]));
        writeFileSync(join(dir, "..", "personal-renderer-inventory.json"), JSON.stringify({ inputs, files }));
      },
    },
  };
}

export default defineConfig({
  root: "ui",
  build: { outDir: "../dist/ui", emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  plugins: [react(), employerNames(), localExcalidrawFonts(),
    ...(process.env.ROUNDBOOK_PERSONAL_BUILD === "1" ? [personalRendererInventory()] : [])],
});
