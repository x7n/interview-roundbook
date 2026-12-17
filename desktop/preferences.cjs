const { randomBytes } = require("node:crypto");
const { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

function readPrivateJson(directory, name, fallback, valid) {
  const path = join(directory, name);
  let info;
  try { info = lstatSync(path); }
  catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) throw new Error("Desktop preferences are not private.");
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (!valid(value)) throw new Error("Desktop preferences are invalid.");
  return value;
}

function writePrivateJson(directory, name, value) {
  const path = join(directory, name);
  const temporary = join(directory, `.preferences-${randomBytes(16).toString("hex")}`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify(value)); }
    finally { closeSync(fd); }
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

function readFolded(directory) {
  return readPrivateJson(directory, "preferences.json", { goalSetupFolded: false }, (value) => value && typeof value.goalSetupFolded === "boolean").goalSetupFolded;
}

function writeFolded(directory, value) {
  if (typeof value !== "boolean") throw new Error("Invalid desktop preference.");
  writePrivateJson(directory, "preferences.json", { goalSetupFolded: value });
}

module.exports = { readFolded, writeFolded, readPrivateJson, writePrivateJson };
