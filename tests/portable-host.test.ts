import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SessionRegistry } from "../src/registry.ts";
import { createSessionLifecycle } from "../src/session.ts";
import { localTransport } from "../src/platform.ts";
import { IpcServer } from "../src/ipc-server.ts";
import { IpcClient } from "../src/ipc-client.ts";
import { SessionControl } from "../src/control.ts";
import { Transcript } from "../src/transcript.ts";
import { sshArgs } from "../src/ssh.ts";

test("host publishes and accepts an authenticated local client on the native transport", { timeout: 90000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "gsb-portable-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registry = new SessionRegistry(join(root, "sessions"));
  const life = createSessionLifecycle();
  const transcript = new Transcript(life.instanceId);
  let sent = 0;
  const control = new SessionControl({ isIdle: () => true, hasPendingMessages: () => false,
    sendPrompt: text => { sent++; transcript.message("end", { role: "user", content: text, timestamp: 1 }); }, abort: () => {} });
  control.setEnabled(true);
  const server = await IpcServer.start(life.instanceId, undefined, transcript, control);
  t.after(() => server.close());
  registry.publish(life, { sessionId: "portable-host", cwd: process.cwd(), model: null, status: "idle", transport: localTransport() });
  assert.equal(registry.list()[0]?.transport, localTransport());
  const client = await IpcClient.connect(life.instanceId);
  try {
    await client.ping();
    const receipt = await client.sendPrompt("Prueba ñ 🚀", "portable");
    assert.equal(receipt.code, "dispatched");
    assert.deepEqual(await client.sendPrompt("Prueba ñ 🚀", "portable"), receipt);
    assert.equal(sent, 1);
    assert.equal((await client.history()).rows.length, 1);
  } finally { client.close(); }
  await server.close();
  registry.remove(life.instanceId);
  assert.deepEqual(registry.list(), []);
});

test("Windows SSH command uses encoded PowerShell and native argument paths", () => {
  const args = sshArgs({ host: "win", remoteCli: "C:\\Users\\a b\\src\\cli.ts", remotePlatform: "win32" }, "list");
  const command = args.at(-1)!;
  assert.match(command, /^powershell\.exe .* -EncodedCommand /);
  const decoded = Buffer.from(command.split(" ").at(-1)!, "base64").toString("utf16le");
  assert.ok(decoded.includes('C:\\Users\\a b\\src\\cli.ts'));
  assert.ok(decoded.includes("UseShellExecute=$false"));
});
