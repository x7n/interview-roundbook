const { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } = require("node:fs");
const { isAbsolute, join } = require("node:path");

function fixtureHome(appData, env = process.env) {
  const requested = env.ROUNDBOOK_DESKTOP_FIXTURE_HOME || join(appData, "Interview Roundbook Desktop Fixture");
  if (!isAbsolute(requested)) throw new Error("The fixture workspace path must be absolute.");
  if (!existsSync(requested)) {
    mkdirSync(requested, { mode: 0o700 });
    writeFileSync(join(requested, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n", { mode: 0o600, flag: "wx" });
  }
  const home = realpathSync(requested);
  if (readFileSync(join(home, ".roundbook-desktop-fixture"), "utf8") !== "roundbook-fixture-only\n") {
    throw new Error("The selected workspace is not marked as a disposable fixture.");
  }
  return home;
}

module.exports = { fixtureHome };
