import { createInterface } from "node:readline";
import { SessionRegistry } from "./registry.ts";
import { IpcClient } from "./ipc-client.ts";

async function main(): Promise<void> {
  const [command, instanceId, ...extra] = process.argv.slice(2);
  if (command === "list" && !instanceId && extra.length === 0) {
    process.stdout.write(JSON.stringify(new SessionRegistry().list(), null, 2) + "\n");
    return;
  }
  if ((command !== "ping" && command !== "connect") || !instanceId || extra.length) {
    console.error("Usage: node --experimental-strip-types src/cli.ts list | ping <instance-id> | connect <instance-id>");
    process.exitCode = 2;
    return;
  }
  const record = new SessionRegistry().list().find((entry) => entry.instanceId === instanceId);
  if (!record || record.transport !== "unix") throw new Error("No active Unix session with that instance ID");
  const client = await IpcClient.connect(instanceId);
  try {
    if (command === "ping") {
      const id = await client.ping();
      console.log(JSON.stringify({ type: "pong", id, instanceId }));
      return;
    }
    console.log(`Connected to ${instanceId}; enter ping or quit`);
    const input = createInterface({ input: process.stdin, terminal: false });
    client.onClose(() => input.close());
    try {
      for await (const line of input) {
        const action = line.trim();
        if (action === "quit") break;
        if (action === "ping") console.log(JSON.stringify({ type: "pong", id: await client.ping(), instanceId }));
        else if (action) console.error("Commands: ping, quit");
      }
    } finally { input.close(); }
  } finally { client.close(); }
}

try { await main(); }
catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
