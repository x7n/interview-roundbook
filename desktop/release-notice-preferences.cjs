const { readPrivateJson, writePrivateJson } = require("./preferences.cjs");

const NAME = "release-notices.json";

function read(directory) {
  return readPrivateJson(directory, NAME, { enabled: false, lastCheck: 0, backoffUntil: 0, later: null }, (value) =>
    value && typeof value.enabled === "boolean" && Number.isSafeInteger(value.lastCheck) && value.lastCheck >= 0 &&
    Number.isSafeInteger(value.backoffUntil) && value.backoffUntil >= 0 && (value.later === null || typeof value.later === "string"));
}

function write(directory, value) { writePrivateJson(directory, NAME, value); }

module.exports = { read, write };
