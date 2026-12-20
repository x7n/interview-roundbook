import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { createApp, listen, stopAgentConnection } from "./app.ts";
import { defaultBrowserOpener } from "./browser-open.ts";
import { defaultHome, Workspace } from "./workspace.ts";

const FIRST_PORT = 4317;

const HELP = `Interview Roundbook

  npm start                          open your workspace in the browser
  npm start -- --profile <name>      keep a separate, isolated workspace
  npm start -- --port <number>       use a fixed port
  npm start -- --no-open             do not open the browser

Private work is kept in ${defaultHome()}
Set ROUNDBOOK_HOME to keep it somewhere else.`;

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "darwin" ? ["open", [url]] as const
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] as const
    : ["xdg-open", [url]] as const;
  // The address is printed as well, so a missing opener is not a failure.
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      profile: { type: "string", default: "default" },
      port: { type: "string" },
      "no-open": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  const workspace = new Workspace(defaultHome(), values.profile);
  const server = createApp(workspace, undefined, undefined, undefined, defaultBrowserOpener());
  let port = values.port === undefined ? FIRST_PORT : Number(values.port);
  for (;;) {
    try {
      port = await listen(server, port);
      break;
    } catch (error) {
      const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
      if (!busy || values.port !== undefined || port >= FIRST_PORT + 20) throw error;
      port += 1;
    }
  }
  const url = `http://127.0.0.1:${port}`;
  console.log(`Roundbook is open at ${url}\nProfile "${workspace.profile}" is kept in ${workspace.dir}\nPress Control-C to stop.`);
  if (!values["no-open"]) openBrowser(url);
  const stop = async () => {
    await stopAgentConnection(server);
    server.closeAllConnections();
    server.close(() => {
      workspace.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", () => { void stop(); });
  process.on("SIGTERM", () => { void stop(); });
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
