const { randomBytes } = require("node:crypto");
const { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

function readFolded(directory) {
  const path = join(directory, "preferences.json");
  if (!existsSync(path)) return false;
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) throw new Error("Desktop preferences are not private.");
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (typeof value.goalSetupFolded !== "boolean") throw new Error("Desktop preferences are invalid.");
  return value.goalSetupFolded;
}

function writeFolded(directory, value) {
  if (typeof value !== "boolean") throw new Error("Invalid desktop preference.");
  const path = join(directory, "preferences.json");
  const temporary = join(directory, `.preferences-${randomBytes(16).toString("hex")}`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify({ goalSetupFolded: value })); }
    finally { closeSync(fd); }
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

module.exports = { readFolded, writeFolded };
