import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBridge } from "../src/index.ts";
import { SessionRegistry } from "../src/registry.ts";

test("publishes lifecycle, model and agent status without transport", { skip: process.platform !== "linux" }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "gsb-extension-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registry = new SessionRegistry(join(root, "sessions"));
  const notices: string[] = [];
  let sessionId = "first";
  const ctx = {
    hasUI: true, cwd: process.cwd(), model: { provider: "provider", id: "model" },
    sessionManager: { getSessionId: () => sessionId },
    ui: { notify: (message: string) => { notices.push(message); } },
  };
  type Handler = (event: unknown, context: typeof ctx) => void;
  type Command = (args: string, context: typeof ctx) => Promise<void>;
  const events = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const host = {
    on: (name: string, handler: Handler) => events.set(name, handler),
    registerCommand: (name: string, options: { handler: Command }) => commands.set(name, options.handler),
  };
  registerBridge(host as unknown as ExtensionAPI, () => registry);
  assert.deepEqual([...events.keys()], ["session_start", "session_shutdown", "agent_start", "agent_end", "model_select"]);
  const command = commands.get("gentle-session-bridge");
  assert.ok(command);
  const emit = (name: string, event: unknown = {}) => { const handler = events.get(name); assert.ok(handler); handler(event, ctx); };
  emit("session_start");
  const first = registry.list()[0];
  assert.ok(first);
  assert.equal(first.sessionId, "first");
  assert.equal(first.status, "idle");
  emit("agent_start");
  assert.equal(registry.list()[0]?.status, "working");
  emit("model_select", { model: { provider: "new", id: "model" } });
  assert.equal(registry.list()[0]?.model, "new/model");
  ctx.model = { provider: "new", id: "model" };
  emit("agent_end");
  assert.equal(registry.list()[0]?.status, "idle");
  await command("", ctx);
  emit("session_shutdown");
  assert.deepEqual(registry.list(), []);
  sessionId = "second";
  emit("session_start");
  assert.equal(registry.list()[0]?.sessionId, "second");
  assert.notEqual(registry.list()[0]?.instanceId, first.instanceId);
  emit("session_shutdown");
  await command("", ctx);
  await command("", { ...ctx, hasUI: false });
  assert.deepEqual(notices, [
    "Gentle Session Bridge: active; discovery enabled; protocol v1; transport disabled",
    "Gentle Session Bridge: inactive; discovery unavailable; protocol v1; transport disabled",
  ]);
});
