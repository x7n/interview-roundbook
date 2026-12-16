const { app, BrowserWindow, dialog, session, shell, utilityProcess } = require("electron");
const { randomBytes } = require("node:crypto");
const { mkdirSync, readFileSync, realpathSync } = require("node:fs");
const { isAbsolute, join } = require("node:path");

let helper;
let window;
let stopping = false;

function fixtureHome() {
  const requested = process.env.ROUNDBOOK_DESKTOP_FIXTURE_HOME;
  if (!requested || !isAbsolute(requested)) throw new Error("This unfinished pilot only opens an explicitly marked fixture workspace.");
  const home = realpathSync(requested);
  if (readFileSync(join(home, ".roundbook-desktop-fixture"), "utf8") !== "roundbook-fixture-only\n") {
    throw new Error("The selected workspace is not marked as a disposable fixture.");
  }
  return home;
}

function external(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") void shell.openExternal(parsed.href);
  } catch { return; }
}

async function start(home) {
  const credential = randomBytes(32).toString("hex");
  const isolated = session.fromPartition(`roundbook-${randomBytes(16).toString("hex")}`);
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  helper = utilityProcess.fork(join(__dirname, "utility.mjs"), [], { serviceName: "Roundbook fixture server", stdio: "ignore" });
  helper.on("exit", (code) => {
    helper = undefined;
    if (!stopping) {
      dialog.showErrorBox("Roundbook fixture server stopped", `The fixture server stopped unexpectedly (code ${code}).`);
      app.quit();
    }
  });
  const port = await new Promise((resolve, reject) => {
    helper.once("exit", () => reject(new Error("The fixture server could not start.")));
    helper.on("message", (message) => {
      if (message?.type === "ready") resolve(message.port);
      if (message?.type === "error") reject(new Error(message.message));
    });
    helper.postMessage({ type: "start", home, credential });
  });
  const origin = `http://127.0.0.1:${port}`;
  isolated.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, "X-Roundbook-Desktop-Session": credential } });
  });
  window = new BrowserWindow({
    width: 1280, height: 800, show: false,
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) { event.preventDefault(); external(url); }
  });
  window.once("ready-to-show", () => window.show());
  await window.loadURL(origin);
}

try {
  const home = fixtureHome();
  const userData = join(home, "electron-data");
  mkdirSync(userData, { recursive: true, mode: 0o700 });
  app.setPath("userData", userData);
  app.whenReady().then(() => start(home)).catch((error) => {
    dialog.showErrorBox("Roundbook fixture pilot", error.message);
    app.quit();
  });
} catch (error) {
  dialog.showErrorBox("Roundbook fixture pilot", error.message);
  app.quit();
}
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
  if (!helper || stopping) return;
  event.preventDefault();
  stopping = true;
  helper.once("exit", () => app.quit());
  helper.postMessage({ type: "stop" });
  setTimeout(() => helper?.kill(), 5000).unref();
});
