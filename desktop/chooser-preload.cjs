const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("roundbookFixture", {
  personal: process.argv.includes("--roundbook-personal"),
  profiles: () => ipcRenderer.invoke("fixture:profiles"),
  chooseSource: () => ipcRenderer.invoke("fixture:choose-source"),
  snapshots: (profile) => ipcRenderer.invoke("fixture:snapshots", profile),
  generations: (profile) => ipcRenderer.invoke("fixture:generations", profile),
  start: (selection) => ipcRenderer.invoke("fixture:start", selection),
});
