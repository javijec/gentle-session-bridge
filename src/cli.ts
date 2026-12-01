import { createInterface } from "node:readline";
import { SessionRegistry } from "./registry.ts";
import { IpcClient } from "./ipc-client.ts";

async function main(): Promise<void> {
  const [command, instanceId, ...extra] = process.argv.slice(2);
  if (command === "list" && !instanceId && extra.length === 0) {
    process.stdout.write(JSON.stringify(new SessionRegistry().list(), null, 2) + "\n");
    return;
  }
  const resume = command === "watch" && extra.length === 2 && extra[0] === "--after" && /^\d+$/.test(extra[1] ?? "") ? Number(extra[1]) : undefined;
  if (!command || !["ping", "connect", "history", "watch"].includes(command) || !instanceId || (extra.length && (resume === undefined || !Number.isSafeInteger(resume)))) {
    console.error("Usage: node --experimental-strip-types src/cli.ts list | ping <instance-id> | connect <instance-id> | history <instance-id> | watch <instance-id> [--after SEQ]");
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
    if (command === "history") {
      console.log(JSON.stringify(await client.history(), null, 2));
      return;
    }
    if (command === "watch") {
      let cursor = resume;
      if (cursor === undefined) {
        const snapshot = await client.history();
        console.log(JSON.stringify({ type: "snapshot", instanceId, ...snapshot }));
        cursor = snapshot.seq;
      }
      let reset = false;
      const closed = new Promise<void>((resolve) => client.onClose(resolve));
      const handler = (event: import("./transcript.ts").BridgeEvent): void => {
        if (!process.stdout.write(JSON.stringify(event) + "\n")) {
          // Never build an unbounded queue if the reader is slow; resume from the last consumed sequence.
          client.close();
          return;
        }
        if (event.kind === "history.reset") { reset = true; client.close(); }
      };
      let subscribed = await client.subscribe(cursor, handler);
      if (!subscribed) {
        const snapshot = await client.history();
        console.log(JSON.stringify({ type: "snapshot", instanceId, ...snapshot }));
        subscribed = await client.subscribe(snapshot.seq, handler);
      }
      if (!subscribed) throw new Error("Events changed too quickly; retry watch to obtain a fresh snapshot");
      await closed;
      if (reset) console.error("History changed; run watch again to load the authoritative branch");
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
