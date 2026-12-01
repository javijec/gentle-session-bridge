import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { chat } from "./chat.ts";
import { isRequestId } from "./protocol.ts";
import { SessionRegistry } from "./registry.ts";
import { IpcClient } from "./ipc-client.ts";

async function watch(instanceId: string, resume: number | undefined): Promise<void> {
  let cursor = resume;
  for (;;) {
    const client = await IpcClient.connect(instanceId);
    let reset = false;
    let slow = false;
    try {
      const closed = new Promise<void>((resolve) => client.onClose(resolve));
      const load = async (): Promise<number> => {
        const snapshot = await client.history();
        const line = JSON.stringify({ type: "snapshot", instanceId, ...snapshot }) + "\n";
        await new Promise<void>((resolve, reject) => {
          process.stdout.write(line, (error) => error ? reject(error) : resolve());
        });
        return snapshot.seq;
      };
      if (cursor === undefined) cursor = await load();
      const handler = (event: import("./transcript.ts").BridgeEvent): void => {
        if (reset || slow) return;
        if (process.stdout.writableLength > 1024 * 1024) {
          slow = true; client.close(); return;
        }
        process.stdout.write(JSON.stringify(event) + "\n");
        if (event.kind === "history.reset") { reset = true; client.close(); }
      };
      let subscribed = await client.subscribe(cursor, handler);
      if (!subscribed) subscribed = await client.subscribe(await load(), handler);
      if (!subscribed) throw new Error("Events changed too quickly; retry watch to obtain a fresh snapshot");
      await closed;
    } finally { client.close(); }
    if (slow) throw new Error("Output reader too slow; resume from the last consumed sequence");
    if (!reset) return;
    // Rebuild the transcript after a host branch change, rather than append to stale history.
    cursor = undefined;
  }
}

async function main(): Promise<void> {
  const [command, instanceId, ...extra] = process.argv.slice(2);
  if (command === "list" && !instanceId && extra.length === 0) {
    process.stdout.write(JSON.stringify(new SessionRegistry().list(), null, 2) + "\n");
    return;
  }
  const resume = command === "watch" && extra.length === 2 && extra[0] === "--after" && /^\d+$/.test(extra[1] ?? "") ? Number(extra[1]) : undefined;
  const requestId = command === "send" && extra.length === 3 && extra[1] === "--id" ? extra[2]
    : command === "abort" && extra.length === 2 && extra[0] === "--id" ? extra[1] : undefined;
  const valid = command === "send" ? (extra.length === 1 || (extra.length === 3 && isRequestId(requestId)))
    : command === "abort" ? (extra.length === 0 || (extra.length === 2 && isRequestId(requestId)))
    : command === "watch" ? (extra.length === 0 || (resume !== undefined && Number.isSafeInteger(resume)))
    : extra.length === 0;
  if (!command || !["ping", "connect", "history", "watch", "send", "abort", "chat"].includes(command) || !instanceId || !valid) {
    console.error("Usage: node --experimental-strip-types src/cli.ts list | ping <instance-id> | connect <instance-id> | history <instance-id> | watch <instance-id> [--after SEQ] | send <instance-id> <text> [--id ID] | abort <instance-id> [--id ID] | chat <instance-id>");
    process.exitCode = 2;
    return;
  }
  const record = new SessionRegistry().list().find((entry) => entry.instanceId === instanceId);
  if (!record || record.transport !== "unix") throw new Error("No active Unix session with that instance ID");
  if (record.processState === "suspended") throw new Error(`Session ${instanceId} is suspended (PID ${record.pid}); resume it before connecting`);
  if (command === "watch") { await watch(instanceId, resume); return; }
  if (command === "chat") { await chat(instanceId); return; }
  const client = await IpcClient.connect(instanceId);
  try {
    if (command === "ping") {
      const id = await client.ping();
      console.log(JSON.stringify({ type: "pong", id, instanceId }));
      return;
    }
    if (command === "send" || command === "abort") {
      const id = requestId ?? randomUUID();
      try {
        const receipt = command === "send" ? await client.sendPrompt(extra[0] ?? "", id) : await client.abort(id);
        console.log(JSON.stringify(receipt));
        if (!receipt.ok) process.exitCode = 1;
      } catch (error) {
        console.error(`Request ${id}: outcome unconfirmed; inspect the transcript before retrying with the same ID.`);
        throw error;
      }
      return;
    }
    if (command === "history") {
      console.log(JSON.stringify(await client.history(), null, 2));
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
