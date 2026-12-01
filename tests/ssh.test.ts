import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SshBridge, sshArgs, shellQuote } from "../src/ssh.ts";
import { SessionRegistry } from "../src/registry.ts";
import { createSessionLifecycle } from "../src/session.ts";
import { IpcServer } from "../src/ipc-server.ts";
import { Transcript, type BridgeEvent } from "../src/transcript.ts";
import { SessionControl } from "../src/control.ts";
import { watchSession } from "../src/watch.ts";

test("SSH arguments enforce verified host keys, no forwarding and safely quote remote paths", () => {
  const args = sshArgs({ host: "user@remote", remoteCli: "/home/user/a b's/cli.ts" }, "list");
  assert.ok(args.includes("StrictHostKeyChecking=yes"));
  assert.ok(args.includes("BatchMode=yes"));
  assert.ok(args.includes("ClearAllForwardings=yes"));
  assert.equal(args.at(-1), "'node' '--experimental-strip-types' '/home/user/a b'\\''s/cli.ts' 'list'");
  assert.equal(shellQuote("a;b"), "'a;b'");
  assert.throws(() => sshArgs({ host: "-oProxyCommand=x", remoteCli: "/cli.ts" }, "list"));
  assert.throws(() => sshArgs({ host: "remote", remoteCli: "relative" }, "list"));
  assert.throws(() => sshArgs({ host: "remote", remoteCli: "/cli.ts" }, "relay", "bad"));
});

test("real stdio relay carries discovery, history, control, events and replay over child streams", { skip: process.platform !== "linux", timeout: 15000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "gsb-ssh-"));
  const registry = new SessionRegistry(join(root, "gentle-session-bridge", "sessions"));
  const life = createSessionLifecycle();
  const transcript = new Transcript(life.instanceId);
  const sent: string[] = [];
  const control = new SessionControl({ isIdle: () => true, hasPendingMessages: () => false,
    sendPrompt: text => { sent.push(text); }, abort: () => {} });
  control.setEnabled(true);
  const server = await IpcServer.start(life.instanceId, undefined, transcript, control);
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  registry.publish(life, { sessionId: "remote-fixture", cwd: process.cwd(), model: null, status: "idle", transport: "unix" });
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  // Replace only the network transport with a local shell. Execute the exact generated command.
  const bridge = new SshBridge({ host: "fixture", remoteCli: cli, remoteNode: process.execPath },
    args => spawn("sh", ["-c", args.at(-1)!], { env: { ...process.env, XDG_STATE_HOME: root }, stdio: ["pipe", "pipe", "pipe"] }));
  assert.equal((await bridge.list())[0]?.instanceId, life.instanceId);
  const a = await bridge.connect(life.instanceId);
  t.after(() => a.close());
  const snapshot = await a.history();
  const events: BridgeEvent[] = [];
  assert.ok(await a.subscribe(snapshot.seq, event => events.push(event)));
  assert.equal((await a.sendPrompt("test", "remote-id")).code, "dispatched");
  transcript.message("end", { role: "user", content: "test", timestamp: 1 });
  await a.ping();
  assert.equal(events[0]?.seq, 1);
  a.close();
  transcript.agent(true);
  const b = await bridge.connect(life.instanceId);
  t.after(() => b.close());
  assert.equal((await b.sendPrompt("test", "remote-id")).code, "dispatched");
  assert.deepEqual(sent, ["test"]);
  const replay: BridgeEvent[] = [];
  assert.ok(await b.subscribe(1, event => replay.push(event)));
  await b.ping();
  assert.equal(replay[0]?.kind, "agent.start");
  assert.equal(replay[0]?.seq, 2);
});

test("watch reconnects with last cursor without replaying already delivered events", { skip: process.platform !== "linux", timeout: 10000 }, async t => {
  const life = createSessionLifecycle();
  const transcript = new Transcript(life.instanceId);
  const server = await IpcServer.start(life.instanceId, undefined, transcript);
  t.after(() => server.close());
  const { IpcClient } = await import("../src/ipc-client.ts");
  const abort = new AbortController();
  let connections = 0;
  let snapshots = 0;
  const received: number[] = [];
  await watchSession(async id => {
    const client = await IpcClient.connect(id);
    connections++;
    if (connections === 1) {
      const subscribe = client.subscribe.bind(client);
      client.subscribe = async (after, handler) => {
        const ok = await subscribe(after, handler);
        if (ok) {
          transcript.agent(true);
          // Ping is a barrier: the first event has been delivered before disconnection.
          await client.ping();
          client.close();
          transcript.agent(false);
        }
        return ok;
      };
    }
    return client;
  }, life.instanceId, undefined, {
    snapshot: async () => { snapshots++; },
    event: event => { received.push(event.seq); if (event.seq === 2) abort.abort(); },
  }, { retries: 3, delayMs: 10, signal: abort.signal });
  assert.equal(connections, 2);
  assert.equal(snapshots, 1);
  assert.deepEqual(received, [1, 2]);
});

test("watch reports initial failure locally and caps consecutive reconnect attempts", async () => {
  let attempts = 0;
  const connect = async () => { attempts++; throw new Error("connection refused"); };
  const sink = { snapshot: async () => {}, event: () => {} };
  await assert.rejects(watchSession(connect, "id", undefined, sink), /connection refused/);
  assert.equal(attempts, 1);
  attempts = 0;
  await assert.rejects(watchSession(connect, "id", undefined, sink, { retries: 2, delayMs: 1 }), /connection refused/);
  assert.equal(attempts, 3);
});
