import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBridge } from "../src/index.ts";
import { SessionRegistry } from "../src/registry.ts";
import { IpcClient } from "../src/ipc-client.ts";
import { describeInstallation, readInstallation, writeInstallation } from "../src/installation.ts";

test("publishes lifecycle, model and agent status with Unix transport", { skip: process.platform !== "linux" }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "gsb-extension-"));
  const registry = new SessionRegistry(join(root, "sessions"));
  const notices: string[] = [];
  let sessionId = "first";
  let idle = true;
  let aborted = 0;
  const prompts: string[] = [];
  const ctx = {
    isIdle: () => idle, hasPendingMessages: () => false, abort: () => { aborted++; },
    hasUI: true, cwd: process.cwd(), model: { provider: "provider", id: "model" },
    sessionManager: { getSessionId: () => sessionId, getBranch: () => [] },
    ui: { notify: (message: string) => { notices.push(message); } },
  };
  type Handler = (event: unknown, context: typeof ctx) => void | Promise<void>;
  type Command = (args: string, context: typeof ctx) => Promise<void>;
  const events = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const host = {
    sendUserMessage: (text: string) => { prompts.push(text); },
    on: (name: string, handler: Handler) => events.set(name, handler),
    registerCommand: (name: string, options: { handler: Command }) => commands.set(name, options.handler),
  };
  const locator = join(root, "installation", "installation.json");
  registerBridge(host as unknown as ExtensionAPI, () => registry, (active) => {
    writeInstallation(describeInstallation(active.directory), locator);
  });
  assert.deepEqual([...events.keys()], ["session_start", "session_shutdown", "agent_start", "agent_end", "message_start", "message_update", "message_end", "tool_execution_start", "tool_execution_update", "tool_execution_end", "session_tree", "session_compact", "model_select"]);
  const command = commands.get("gentle-session-bridge");
  assert.ok(command);
  const emit = async (name: string, event: unknown = {}) => { const handler = events.get(name); assert.ok(handler); await handler(event, ctx); };
  t.after(async () => {
    try { await emit("session_shutdown"); }
    finally { rmSync(root, { recursive: true, force: true }); }
  });
  await emit("session_start");
  assert.equal(readInstallation(locator)?.registry, registry.directory);
  const first = registry.list()[0];
  assert.ok(first);
  assert.equal(first.sessionId, "first");
  assert.equal(first.status, "idle");
  assert.equal(first.transport, "unix");
  const client = await IpcClient.connect(first.instanceId);
  t.after(() => client.close());
  assert.ok(await client.ping());
  const initial = await client.history();
  assert.equal(initial.rows.length, 0);
  const received: string[] = [];
  assert.equal((await client.sendPrompt("from cli", "before-enable")).code, "disabled");
  await command("enable", ctx);
  assert.equal((await client.sendPrompt("from cli", "prompt-1")).code, "dispatched");
  assert.deepEqual(prompts, ["from cli"]);
  assert.equal((await client.history()).rows.length, 0);
  assert.ok(await client.subscribe(initial.seq, (event) => received.push(event.kind)));
  idle = false;
  await emit("agent_start");
  assert.equal((await client.abort("abort-1")).code, "abort_requested");
  assert.equal(aborted, 1);
  assert.equal(registry.list()[0]?.status, "working");
  await emit("model_select", { model: { provider: "new", id: "model" } });
  assert.equal(registry.list()[0]?.model, "new/model");
  ctx.model = { provider: "new", id: "model" };
  await emit("message_start", { message: { role: "user", content: "hello", timestamp: 1 } });
  await emit("message_end", { message: { role: "user", content: "hello", timestamp: 1 } });
  idle = true;
  await emit("agent_end");
  await client.ping();
  assert.deepEqual(received, ["agent.start", "message.start", "message.end", "history.reset", "agent.end"]);
  assert.equal(registry.list()[0]?.status, "idle");
  await command("", ctx);
  await emit("session_shutdown");
  assert.deepEqual(registry.list(), []);
  assert.equal(readInstallation(locator)?.registry, registry.directory);
  await assert.rejects(IpcClient.connect(first.instanceId));
  sessionId = "second";
  await emit("session_start");
  assert.equal(registry.list()[0]?.sessionId, "second");
  assert.notEqual(registry.list()[0]?.instanceId, first.instanceId);
  const second = await IpcClient.connect(registry.list()[0]!.instanceId);
  try { assert.equal((await second.sendPrompt("new session", "new")).code, "disabled"); } finally { second.close(); }
  await emit("session_shutdown");
  await command("", ctx);
  await command("", { ...ctx, hasUI: false });
  assert.deepEqual(notices, [
    "Gentle Session Bridge: external control enabled",
    "Gentle Session Bridge: active; discovery enabled; transport unix; protocol v1",
    "Gentle Session Bridge: inactive; discovery unavailable; transport disabled; protocol v1",
  ]);
});
