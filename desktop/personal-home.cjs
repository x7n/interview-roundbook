const { execFileSync } = require("node:child_process");
const { lstatSync, mkdirSync, openSync, closeSync, readFileSync, realpathSync, writeFileSync } = require("node:fs");
const { dirname, isAbsolute, join, relative, resolve, sep } = require("node:path");

const PERSONAL_FLAVOR = Object.freeze({
  bundleId: "com.interviewroundbook.personal",
  appName: "Interview Roundbook",
  directory: "Interview Roundbook Personal",
  marker: ".roundbook-personal",
});

function overlaps(a, b) {
  const inside = (child, parent) => {
    const path = relative(parent, child);
    return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
  };
  return inside(a, b) || inside(b, a);
}

function canonical(path) {
  try { return realpathSync(path); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(canonical(parent), relative(parent, path));
  }
}

function rejectAcl(path) {
  if (process.platform !== "darwin") return;
  try { execFileSync(join(__dirname, "acl-check-bin"), [path], { stdio: "pipe" }); }
  catch { throw new Error("The personal workspace must not have an access control list, and its permissions must be verifiable."); }
}

function privateDirectory(path, checkAcl = true) {
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink() || realpathSync(path) !== path || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
    throw new Error("The personal workspace must be an owner-only directory without aliases.");
  }
  if (checkAcl) rejectAcl(path);
}

function personalHome(appData, { bundlePath, env = process.env }) {
  if (!isAbsolute(appData) || !isAbsolute(bundlePath)) throw new Error("Application paths must be absolute.");
  const parent = realpathSync(appData);
  if (parent !== resolve(appData)) throw new Error("The application data directory must not be an alias.");
  const home = join(parent, PERSONAL_FLAVOR.directory);
  const protectedPaths = [bundlePath, join(parent, "Interview Roundbook"), join(parent, "Interview Roundbook Desktop Fixture")];
  if (env.ROUNDBOOK_HOME) protectedPaths.push(resolve(env.ROUNDBOOK_HOME));
  if (env.ROUNDBOOK_DESKTOP_FIXTURE_HOME) protectedPaths.push(resolve(env.ROUNDBOOK_DESKTOP_FIXTURE_HOME));
  for (const path of protectedPaths) {
    if (!isAbsolute(path)) throw new Error("A protected path must be absolute.");
    const actual = canonical(resolve(path));
    if (overlaps(home, actual) || overlaps(home, resolve(path))) throw new Error("The personal workspace overlaps a protected location.");
  }
  let created = false;
  try { mkdirSync(home, { mode: 0o700 }); created = true; }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  const marker = join(home, PERSONAL_FLAVOR.marker);
  if (created) {
    privateDirectory(home, false);
    const fd = openSync(marker, "wx", 0o600);
    try { writeFileSync(fd, "roundbook-personal-v1\n"); } finally { closeSync(fd); }
  }
  privateDirectory(home);
  let markerInfo;
  try { markerInfo = lstatSync(marker); }
  catch (error) {
    if (error.code === "ENOENT") throw new Error("The personal workspace marker is missing. This folder cannot be opened safely.");
    throw error;
  }
  if (!markerInfo.isFile() || markerInfo.isSymbolicLink() || markerInfo.uid !== process.getuid() || (markerInfo.mode & 0o077) !== 0 || readFileSync(marker, "utf8") !== "roundbook-personal-v1\n") {
    throw new Error("The personal workspace marker is invalid.");
  }
  rejectAcl(marker);
  return home;
}

function personalElectronData(home) {
  const data = join(home, "electron-data");
  try { mkdirSync(data, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  privateDirectory(data);
  return data;
}

module.exports = { PERSONAL_FLAVOR, personalHome, personalElectronData };
