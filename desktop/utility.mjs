import { createApp, listen } from "../server/app.ts";
import { Workspace } from "../server/workspace.ts";

let workspace;
let server;

process.parentPort.on("message", async ({ data }) => {
  if (data?.type === "start" && !server) {
    try {
      workspace = new Workspace(data.home, "default");
      server = createApp(workspace, undefined, data.credential);
      const port = await listen(server, 0);
      process.parentPort.postMessage({ type: "ready", port });
    } catch (error) {
      workspace?.close();
      process.parentPort.postMessage({ type: "error", message: error.message });
      process.exitCode = 1;
    }
  } else if (data?.type === "stop") {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    workspace?.close();
    process.exit(0);
  }
});
