const { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, session, shell, utilityProcess } = require("electron");
const { randomBytes } = require("node:crypto");
const { existsSync, mkdirSync, readFileSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { fixtureHome } = require("./fixture-home.cjs");
const { personalHome, personalElectronData } = require("./personal-home.cjs");
const { readFolded, writeFolded } = require("./preferences.cjs");
const { handleAuthOpen } = require("./auth-bridge.cjs");
const personal = app.isPackaged && require("../package.json").roundbookFlavor === "personal";

let helper;
let window;
let chooser;
let chosenSource;
let stopping = false;

function external(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") void shell.openExternal(parsed.href);
  } catch { return; }
}

async function start(home, selection) {
  const credential = randomBytes(32).toString("hex");
  const isolated = session.fromPartition(`roundbook-${randomBytes(16).toString("hex")}`);
  helper = utilityProcess.fork(join(__dirname, "utility.mjs"), [], { serviceName: personal ? "Roundbook server" : "Roundbook fixture server", stdio: "ignore" });
  const ownedHelper = helper;
  ownedHelper.on("message", (message) => {
    void handleAuthOpen(message, (url) => shell.openExternal(url), (result) => { if (helper === ownedHelper) ownedHelper.postMessage(result); });
  });
  let launched = false;
  helper.on("exit", (code) => {
    helper = undefined;
    if (!stopping && launched) {
      dialog.showErrorBox(personal ? "Roundbook server stopped" : "Roundbook fixture server stopped", `The ${personal ? "server" : "fixture server"} stopped unexpectedly (code ${code}).`);
      app.quit();
    }
  });
  const port = await new Promise((resolve, reject) => {
    helper.once("exit", () => reject(new Error(personal ? "The Roundbook server could not start." : "The fixture server could not start.")));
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
  isolated.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, "X-Roundbook-Desktop-Session": credential } });
  });
  window = new BrowserWindow({
    width: 1280, height: 800, show: false,
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, preload: join(__dirname, "preload.cjs"), additionalArguments: personal ? ["--roundbook-personal"] : [] },
  });
  if (personal) {
    const preferences = join(home, "electron-data");
    const onPreference = (event, action, value) => {
      try {
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error("Invalid preference request.");
        if (action === "read") event.returnValue = { value: readFolded(preferences) };
        else if (action === "write" && typeof value === "boolean") { writeFolded(preferences, value); event.returnValue = { value }; }
        else throw new Error("Invalid preference request.");
      } catch (error) { event.returnValue = { error: error.message }; }
    };
    ipcMain.on("personal:preference", onPreference);
    window.once("closed", () => ipcMain.removeListener("personal:preference", onPreference));
  }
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
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), 10000); });
    const save = window.webContents.executeJavaScript("window.__roundbookPrepareToClose ? window.__roundbookPrepareToClose() : false").catch(() => false);
    void Promise.race([save, timeout]).then((saved) => {
      clearTimeout(timer);
      if (window.isDestroyed()) return;
      window.setEnabled(true);
      preparingClose = false;
      if (!saved) {
        const choice = dialog.showMessageBoxSync(window, {
          type: "warning", buttons: ["Stay", "Leave"], defaultId: 0, cancelId: 0,
          message: "Roundbook could not finish saving.", detail: "Stay to retry, or leave and risk losing unsaved work.",
        });
        if (choice !== 1) return;
      }
      readyToClose = true;
      window.close();
    });
  });
  window.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning", buttons: ["Stay", "Leave"], defaultId: 0, cancelId: 0,
      message: "Some work has not been saved.", detail: "Stay to finish saving or save your draft. Leaving may discard unsaved work.",
    });
    if (choice === 1) event.preventDefault();
    else readyToClose = false;
  });
  const onDownload = (event, url) => {
    if (event.sender !== window.webContents || typeof url !== "string") return;
    let target;
    try { target = new URL(url); } catch { return; }
    const allowed = target.pathname === "/api/backup" || /^\/api\/(?:versions\/[^/]+\/pdf|files\/[^/]+)$/.test(target.pathname);
    if (target.origin !== origin || !allowed || target.searchParams.has("view")) return;
    void (async () => {
      try {
        const response = await fetch(url, { headers: { "x-roundbook-desktop-session": credential } });
        if (!response.ok) {
          const body = await response.json();
          throw new Error(typeof body.error === "string" ? body.error : "The file could not be downloaded.");
        }
        await response.body?.cancel();
        if (!window.isDestroyed()) window.webContents.downloadURL(url);
      } catch (error) { dialog.showErrorBox("Roundbook could not download the file", error.message); }
    })();
  };
  ipcMain.on("fixture:download", onDownload);
  window.once("closed", () => ipcMain.removeListener("fixture:download", onDownload));
  window.webContents.on("will-navigate", (event, url) => {
    const target = new URL(url);
    if (target.origin !== origin) { event.preventDefault(); external(url); }
    else if (target.pathname.startsWith("/api/")) event.preventDefault();
  });
  window.once("ready-to-show", () => window.show());
  await window.loadURL(origin);
  chooser?.close();
}

function showChooser(home) {
  chooser = new BrowserWindow({
    width: 740, height: 760,
    webPreferences: { preload: join(__dirname, "chooser-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: personal ? ["--roundbook-personal"] : [] },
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
    const result = await dialog.showOpenDialog(chooser, { title: personal ? "Choose a backup or database" : "Choose a disposable fixture backup or database", properties: ["openFile"] });
    chosenSource = result.canceled ? undefined : result.filePaths[0];
    if (!chosenSource) return null;
    const stat = statSync(chosenSource);
    if (!stat.isFile()) throw new Error(personal ? "Choose a backup or database file." : "Choose a fixture file.");
    return { path: chosenSource, modified: stat.mtime.toISOString(), bytes: stat.size };
  });
  ipcMain.handle("fixture:snapshots", (event, profile) => {
    fromChooser(event);
    if (typeof profile !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Choose a valid profile.");
    const directory = join(home, "profiles", profile, "snapshots");
    if (!existsSync(directory)) return [];
    return readdirSync(directory).filter((name) => name === "original.roundbook-backup" || /^before-(?:update|restore)-[0-9a-f-]{36}\.roundbook-backup$/.test(name))
      .map((name) => ({ name, modified: statSync(join(directory, name)).mtime.toISOString() }))
      .sort((a, b) => b.modified.localeCompare(a.modified));
  });
  ipcMain.handle("fixture:generations", (event, profile) => {
    fromChooser(event);
    if (typeof profile !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Choose a valid profile.");
    const root = join(home, "profiles", profile);
    const directory = join(root, "generations");
    if (!existsSync(directory)) return [];
    let active;
    try { active = JSON.parse(readFileSync(join(root, "active.json"), "utf8")).generation; } catch { active = undefined; }
    return readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory() && /^[0-9a-f-]{36}$/.test(entry.name) && entry.name !== active)
      .map((entry) => ({ id: entry.name, path: join(directory, entry.name, "profiles", profile, "roundbook.db") }))
      .filter((entry) => existsSync(entry.path)).map((entry) => ({ id: entry.id, modified: statSync(entry.path).mtime.toISOString() }));
  });
  ipcMain.handle("fixture:start", async (event, selection) => {
    fromChooser(event);
    if (!selection || !["open", "new", "import", "recover", "generation"].includes(selection.mode) || typeof selection.profile !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(selection.profile)) {
      throw new Error("Choose a valid profile name and action.");
    }
    if (selection.mode === "import" && !chosenSource) throw new Error(personal ? "Choose a backup or database first." : "Choose a fixture backup or database first.");
    if (selection.mode === "recover") {
      if (typeof selection.snapshot !== "string" || (selection.snapshot !== "original.roundbook-backup" && !/^before-(?:update|restore)-[0-9a-f-]{36}\.roundbook-backup$/.test(selection.snapshot))) throw new Error("Choose a retained snapshot.");
      const confirmed = await dialog.showMessageBox(chooser, { type: "warning", buttons: ["Cancel", "Recover a copy"], defaultId: 0, cancelId: 0,
        message: "Open a copy of this older snapshot?", detail: "Newer edits stay in a separate generation and will not appear in the recovered copy." });
      if (confirmed.response !== 1) return;
    }
    if (selection.mode === "generation") {
      if (typeof selection.generation !== "string" || !/^[0-9a-f-]{36}$/.test(selection.generation)) throw new Error("Choose saved work.");
      const confirmed = await dialog.showMessageBox(chooser, { type: "warning", buttons: ["Cancel", "Open saved work"], defaultId: 0, cancelId: 0,
        message: "Open this saved generation?", detail: "Current work stays in a separate generation and will not appear in the selected copy." });
      if (confirmed.response !== 1) return;
    }
    if (helper) throw new Error(personal ? "A profile is already starting." : "A fixture profile is already starting.");
    try {
      await start(home, { mode: selection.mode, profile: selection.profile, ...(selection.mode === "import" ? { source: chosenSource } : {}), ...(selection.mode === "recover" ? { snapshot: selection.snapshot } : {}), ...(selection.mode === "generation" ? { generation: selection.generation } : {}) });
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
  const home = personal ? personalHome(app.getPath("appData"), { bundlePath: resolve(app.getPath("exe"), "../../..") }) : fixtureHome(app.getPath("appData"));
  const userData = personal ? personalElectronData(home) : join(home, "electron-data");
  if (!personal) mkdirSync(userData, { recursive: true, mode: 0o700 });
  app.setPath("userData", userData);
  app.whenReady().then(() => {
    if (personal) require("./release-notice-menu.cjs").installReleaseNotices({ app, Menu, MenuItem, dialog, shell, directory: userData, version: require("../package.json").version });
    showChooser(home);
  }).catch((error) => {
    dialog.showErrorBox(personal ? "Interview Roundbook" : "Roundbook fixture pilot", error.message);
    app.quit();
  });
} catch (error) {
  dialog.showErrorBox(personal ? "Interview Roundbook" : "Roundbook fixture pilot", error.message);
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
