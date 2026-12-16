const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("roundbookFixture", {
  profiles: () => ipcRenderer.invoke("fixture:profiles"),
  chooseSource: () => ipcRenderer.invoke("fixture:choose-source"),
  snapshots: (profile) => ipcRenderer.invoke("fixture:snapshots", profile),
  start: (selection) => ipcRenderer.invoke("fixture:start", selection),
});
