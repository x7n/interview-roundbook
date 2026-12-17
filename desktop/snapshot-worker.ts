import { copyReservedSource } from "./snapshot.ts";

try {
  const [source, destination, ownership] = process.argv.slice(2);
  if (!source || !destination) throw new Error("A snapshot source and destination are required.");
  const result = copyReservedSource(source, destination, { appOwned: ownership === "owned" });
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
