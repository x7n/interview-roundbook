const { DAY, discover, fetchLatest } = require("./release-notices.cjs");
const preferences = require("./release-notice-preferences.cjs");

function installReleaseNotices({ app, Menu, MenuItem, dialog, shell, directory, version }) {
  let running = false;
  let writable = true;
  let state;
  try { state = preferences.read(directory); }
  catch { state = { enabled: false, lastCheck: 0, backoffUntil: 0, later: null }; writable = false; }
  const save = () => { if (writable) preferences.write(directory, state); };

  async function check(manual) {
    const now = Date.now();
    if (running) return;
    if (!manual && (!state.enabled || now < state.lastCheck + DAY)) return;
    if (now < state.backoffUntil) {
      if (manual) await dialog.showMessageBox({ message: "Unable to check for updates", detail: "GitHub asked Roundbook to wait before checking again." });
      return;
    }
    running = true;
    try {
      if (!manual) { state.lastCheck = now; save(); }
      const response = await fetchLatest();
      if (response.status === "limited") { state.backoffUntil = response.until; save(); }
      const result = response.status === "received" ? discover(response.release, version) : response;
      if (result.status === "available") {
        if (!manual && (!state.enabled || state.later === result.version)) return;
        const choice = await dialog.showMessageBox({ type: "info", message: `Roundbook ${result.version} is available`, detail: `Installed version: ${version}. Open the release page to review the download.`, buttons: ["Later", "View release"], defaultId: 0, cancelId: 0 });
        if (choice.response === 1) await shell.openExternal(result.url);
        else { state.later = result.version; save(); }
      } else if (manual) {
        const message = result.status === "none" ? "No public release is available" : result.status === "current" ? "Roundbook is up to date" : result.status === "incompatible" ? "No compatible personal Mac download" : "Unable to check for updates";
        const detail = result.status === "incompatible" ? `Installed version: ${version}. Latest version: ${result.version}.` : `Installed version: ${version}.`;
        await dialog.showMessageBox({ type: "info", message, detail });
      }
    } catch {
      if (manual) await dialog.showMessageBox({ type: "warning", message: "Unable to check for updates", detail: `Installed version: ${version}.` });
    } finally { running = false; }
  }

  const menu = Menu.getApplicationMenu();
  const application = menu.items[0].submenu;
  application.insert(1, new MenuItem({ label: "Check for updates…", click: () => { void check(true); } }));
  application.insert(2, new MenuItem({ label: "Notify me about new versions", type: "checkbox", checked: state.enabled, enabled: writable, click: (item) => {
    state.enabled = item.checked;
    try { save(); } catch { state.enabled = !item.checked; item.checked = state.enabled; dialog.showErrorBox("Unable to save update preferences", "Roundbook could not save this preference."); }
  } }));
  Menu.setApplicationMenu(menu);
  app.on("browser-window-focus", () => { void check(false); });
  void check(false);
}

module.exports = { installReleaseNotices };
