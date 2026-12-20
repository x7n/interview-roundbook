import { spawn } from "node:child_process";
import type { BrowserOpener } from "./agent-connection.ts";

export function browserOpener(command: string, prefix: string[] = []): BrowserOpener {
  return (url, signal) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Browser opening was cancelled.")); return; }
    const child = spawn(command, [...prefix, url], { stdio: "ignore" });
    let finished = false;
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(false); }, 10_000);
    const finish = (success: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (success) resolve(); else reject(new Error("Browser opener failed."));
    };
    const abort = () => { child.kill("SIGKILL"); finish(false); };
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

export function defaultBrowserOpener(): BrowserOpener {
  if (process.platform === "darwin") return browserOpener("open");
  if (process.platform === "win32") return browserOpener("rundll32.exe", ["url.dll,FileProtocolHandler"]);
  return browserOpener("xdg-open");
}
