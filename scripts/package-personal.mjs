import { api, utils } from "@electron-forge/core";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const directory = process.cwd();
const config = require("../forge.personal.config.cjs");
utils.registerForgeConfigForDirectory(directory, config);
try {
  await api.package({ dir: directory, platform: "darwin", arch: "arm64", interactive: false });
} finally {
  utils.unregisterForgeConfigForDirectory(directory);
}
