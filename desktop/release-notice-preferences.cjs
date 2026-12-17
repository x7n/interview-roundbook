const { randomBytes } = require("node:crypto");
const { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

function read(directory) {
  const path = join(directory, "release-notices.json");
  if (!existsSync(path)) return { enabled: false, lastCheck: 0, backoffUntil: 0, later: null };
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) throw new Error("Release notice preferences are not private.");
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (typeof value.enabled !== "boolean" || !Number.isSafeInteger(value.lastCheck) || value.lastCheck < 0 || !Number.isSafeInteger(value.backoffUntil) || value.backoffUntil < 0 || !(value.later === null || typeof value.later === "string")) throw new Error("Release notice preferences are invalid.");
  return value;
}

function write(directory, value) {
  const path = join(directory, "release-notices.json");
  const temporary = join(directory, `.release-notices-${randomBytes(16).toString("hex")}`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify(value)); } finally { closeSync(fd); }
    renameSync(temporary, path);
  } finally { if (existsSync(temporary)) unlinkSync(temporary); }
}

module.exports = { read, write };
