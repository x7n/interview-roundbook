const { app, BrowserWindow, dialog, ipcMain, session, shell, utilityProcess } = require("electron");
const { randomBytes } = require("node:crypto");
const { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } = require("node:fs");
const { isAbsolute, join } = require("node:path");

let helper;
let window;
let chooser;
let chosenSource;
let stopping = false;

function fixtureHome() {
  const requested = process.env.ROUNDBOOK_DESKTOP_FIXTURE_HOME || join(app.getPath("appData"), "Interview Roundbook Desktop Fixture");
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

function external(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") void shell.openExternal(parsed.href);
  } catch { return; }
}

async function start(home, selection) {
  const credential = randomBytes(32).toString("hex");
  const isolated = session.fromPartition(`roundbook-${randomBytes(16).toString("hex")}`);
  helper = utilityProcess.fork(join(__dirname, "utility.mjs"), [], { serviceName: "Roundbook fixture server", stdio: "ignore" });
  let launched = false;
  helper.on("exit", (code) => {
    helper = undefined;
    if (!stopping && launched) {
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
    helper.postMessage({ type: "start", home, credential, ...selection });
  });
  launched = true;
  const origin = `http://127.0.0.1:${port}`;
  const allowedPermission = (permission, url) => {
    try { return new URL(url).origin === origin && (permission === "clipboard-sanitized-write" || permission === "fileSystem"); }
    catch { return false; }
  };
  isolated.setPermissionCheckHandler((_contents, permission, requestingOrigin) => allowedPermission(permission, requestingOrigin));
  isolated.setPermissionRequestHandler((_contents, permission, callback, details) => callback(allowedPermission(permission, details.requestingUrl)));
  isolated.webRequest.onHeadersReceived({ urls: [`${origin}/api/*`] }, (details, callback) => {
    if (details.resourceType === "mainFrame" && details.statusCode >= 400) {
      dialog.showErrorBox("Roundbook could not open the file", "The requested file could not be opened or exported. Your workspace is unchanged.");
      callback({ cancel: true });
    } else callback({});
  });
  isolated.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, "X-Roundbook-Desktop-Session": credential } });
  });
  window = new BrowserWindow({
    width: 1280, height: 800, show: false,
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    if (target.origin === origin && /^\/api\/files\/[^/]+$/.test(target.pathname) && target.searchParams.has("view")) {
      return { action: "allow", overrideBrowserWindowOptions: { webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true } } };
    }
    if (target.origin !== origin) external(url);
    return { action: "deny" };
  });
  window.webContents.on("did-create-window", (child) => {
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    child.webContents.on("will-navigate", (event, url) => {
      if (new URL(url).origin !== origin) { event.preventDefault(); external(url); }
    });
  });
  let preparingClose = false;
  let readyToClose = false;
  window.on("close", (event) => {
    if (readyToClose) { readyToClose = false; return; }
    event.preventDefault();
    if (preparingClose) return;
    preparingClose = true;
    window.setEnabled(false);
    void window.webContents.executeJavaScript("window.__roundbookPrepareToClose ? window.__roundbookPrepareToClose() : false")
      .then((saved) => {
        window.setEnabled(true);
        preparingClose = false;
        if (!saved) {
          dialog.showErrorBox("Roundbook could not save", "Stay in Roundbook and retry saving your work before closing.");
          return;
        }
        readyToClose = true;
        window.close();
      }).catch(() => {
        if (!window.isDestroyed()) window.setEnabled(true);
        preparingClose = false;
        dialog.showErrorBox("Roundbook could not save", "The window could not finish saving. Your workspace remains open.");
      });
  });
  window.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning", buttons: ["Stay", "Leave"], defaultId: 0, cancelId: 0,
      message: "Some work has not been saved.", detail: "Stay to finish saving or save your draft. Leaving may discard unsaved work.",
    });
    if (choice === 1) event.preventDefault();
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) { event.preventDefault(); external(url); }
  });
  window.once("ready-to-show", () => window.show());
  await window.loadURL(origin);
  chooser?.close();
}

function showChooser(home) {
  chooser = new BrowserWindow({
    width: 740, height: 760,
    webPreferences: { preload: join(__dirname, "chooser-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  chooser.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  chooser.webContents.on("will-navigate", (event) => event.preventDefault());
  const fromChooser = (event) => {
    if (!chooser || event.sender !== chooser.webContents) throw new Error("This action is only available in the profile chooser.");
  };
  ipcMain.handle("fixture:profiles", (event) => {
    fromChooser(event);
    const root = join(home, "profiles");
    const profiles = existsSync(root) ? readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(entry.name))
      .map((entry) => ({ name: entry.name, active: existsSync(join(root, entry.name, "active.json")) })) : [];
    return { home, profiles };
  });
  ipcMain.handle("fixture:choose-source", async (event) => {
    fromChooser(event);
    const result = await dialog.showOpenDialog(chooser, { title: "Choose a disposable fixture backup or database", properties: ["openFile"] });
    chosenSource = result.canceled ? undefined : result.filePaths[0];
    if (!chosenSource) return null;
    const stat = statSync(chosenSource);
    if (!stat.isFile()) throw new Error("Choose a fixture file.");
    return { path: chosenSource, modified: stat.mtime.toISOString(), bytes: stat.size };
  });
  ipcMain.handle("fixture:snapshots", (event, profile) => {
    fromChooser(event);
    if (typeof profile !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Choose a valid profile.");
    const directory = join(home, "profiles", profile, "snapshots");
    if (!existsSync(directory)) return [];
    return readdirSync(directory).filter((name) => /^before-update-[0-9a-f-]{36}\.roundbook-backup$/.test(name))
      .map((name) => ({ name, modified: statSync(join(directory, name)).mtime.toISOString() }))
      .sort((a, b) => b.modified.localeCompare(a.modified));
  });
  ipcMain.handle("fixture:start", async (event, selection) => {
    fromChooser(event);
    if (!selection || !["open", "new", "import", "recover"].includes(selection.mode) || typeof selection.profile !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(selection.profile)) {
      throw new Error("Choose a valid profile name and action.");
    }
    if (selection.mode === "import" && !chosenSource) throw new Error("Choose a fixture backup or database first.");
    if (selection.mode === "recover") {
      if (typeof selection.snapshot !== "string" || !/^before-update-[0-9a-f-]{36}\.roundbook-backup$/.test(selection.snapshot)) throw new Error("Choose a retained snapshot.");
      const confirmed = await dialog.showMessageBox(chooser, { type: "warning", buttons: ["Cancel", "Recover a copy"], defaultId: 0, cancelId: 0,
        message: "Open a copy of this older snapshot?", detail: "Newer edits stay in a separate generation and will not appear in the recovered copy." });
      if (confirmed.response !== 1) return;
    }
    if (helper) throw new Error("A fixture profile is already starting.");
    try {
      await start(home, { mode: selection.mode, profile: selection.profile, ...(selection.mode === "import" ? { source: chosenSource } : {}), ...(selection.mode === "recover" ? { snapshot: selection.snapshot } : {}) });
    } catch (error) {
      if (helper) {
        const child = helper;
        await new Promise((resolve) => { child.once("exit", resolve); child.kill(); });
      }
      throw error;
    }
  });
  void chooser.loadFile(join(__dirname, "chooser.html"));
}

try {
  const home = fixtureHome();
  const userData = join(home, "electron-data");
  mkdirSync(userData, { recursive: true, mode: 0o700 });
  app.setPath("userData", userData);
  app.whenReady().then(() => showChooser(home)).catch((error) => {
    dialog.showErrorBox("Roundbook fixture pilot", error.message);
    app.quit();
  });
} catch (error) {
  dialog.showErrorBox("Roundbook fixture pilot", error.message);
  app.quit();
}
app.on("window-all-closed", () => app.quit());
app.on("will-quit", (event) => {
  if (!helper || stopping) return;
  event.preventDefault();
  stopping = true;
  helper.once("exit", () => app.quit());
  helper.postMessage({ type: "stop" });
  setTimeout(() => helper?.kill(), 5000).unref();
});
