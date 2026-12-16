import { createApp, listen } from "../server/app.ts";
import { openProfile, UpdateRequired } from "./profile.ts";
import { recoverProfile } from "./recover.ts";
import { updateProfile } from "./update.ts";
import { createEmptyProfile, importProfile } from "./stage.ts";

let opened;
let server;

process.parentPort.on("message", async ({ data }) => {
  if (data?.type === "start" && !server) {
    try {
      if (data.mode === "new") createEmptyProfile(data.home, data.profile);
      else if (data.mode === "import") importProfile(data.source, data.home, data.profile);
      else if (data.mode === "recover") await recoverProfile(data.home, data.profile, data.snapshot);
      else if (data.mode !== "open") throw new Error("Choose how to open the fixture profile.");
      try {
        opened = openProfile(data.home, data.profile);
      } catch (error) {
        if (!(error instanceof UpdateRequired)) throw error;
        await updateProfile(data.home, data.profile);
        opened = openProfile(data.home, data.profile);
      }
      server = createApp(opened.workspace, undefined, data.credential);
      const port = await listen(server, 0);
      process.parentPort.postMessage({ type: "ready", port });
    } catch (error) {
      opened?.close();
      process.parentPort.postMessage({ type: "error", message: error.message });
      process.exitCode = 1;
    }
  } else if (data?.type === "stop") {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    opened?.close();
    process.exit(0);
  }
});
