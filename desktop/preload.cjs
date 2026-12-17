const { ipcRenderer } = require("electron");

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
  const url = new URL(anchor.href, location.href);
  const download = url.pathname === "/api/backup" || /^\/api\/(?:versions\/[^/]+\/pdf|files\/[^/]+)$/.test(url.pathname);
  if (url.origin !== location.origin || !download || url.searchParams.has("view")) return;
  event.preventDefault();
  ipcRenderer.send("fixture:download", url.href);
}, true);
