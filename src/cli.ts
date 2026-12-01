import { SessionRegistry } from "./registry.ts";

if (process.argv.length !== 3 || process.argv[2] !== "list") {
  console.error("Usage: node --experimental-strip-types src/cli.ts list");
  process.exitCode = 2;
} else {
  try {
    const sessions = new SessionRegistry().list();
    process.stdout.write(JSON.stringify(sessions, null, 2) + "\n");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
