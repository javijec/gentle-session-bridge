import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import extension from "../src/index.ts";

test("registers lifecycle hooks and a diagnostic command without starting transport", async () => {
  const events = new Map<string, () => void>();
  const notices: string[] = [];
  type Command = (args: string, ctx: { hasUI: boolean; ui: { notify: (message: string) => void } }) => Promise<void>;
  const commands = new Map<string, Command>();
  const host = {
    on: (name: string, handler: () => void) => events.set(name, handler),
    registerCommand: (name: string, options: { handler: Command }) => commands.set(name, options.handler),
  };
  extension(host as unknown as ExtensionAPI);
  assert.deepEqual([...events.keys()], ["session_start", "session_shutdown"]);
  const command = commands.get("gentle-session-bridge");
  assert.ok(command);
  const ctx = { hasUI: true, ui: { notify: (message: string) => { notices.push(message); } } };
  events.get("session_start")?.();
  await command("", ctx);
  events.get("session_shutdown")?.();
  await command("", ctx);
  await command("", { ...ctx, hasUI: false });
  assert.deepEqual(notices, [
    "Gentle Session Bridge: active; protocol v1; transport disabled",
    "Gentle Session Bridge: inactive; protocol v1; transport disabled",
  ]);
});
