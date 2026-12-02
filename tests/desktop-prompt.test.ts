import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePrompt } from "../src/desktop-prompt.ts";

test("desktop prompt accepts one plain text request and preserves multiline Unicode", () => {
  const input = { version: 1, type: "send_prompt", id: "request_1", text: "hola\nmundo 🌎" };
  assert.deepEqual(decodePrompt(JSON.stringify(input)), { id: input.id, text: input.text });
  for (const bad of [
    { ...input, version: 2 }, { ...input, type: "abort" }, { ...input, id: "bad id" },
    { ...input, text: "" }, { ...input, text: " /quit" }, { ...input, text: "!ls" },
    { ...input, text: "a\0b" }, { ...input, text: "é".repeat(8193) },
  ]) assert.throws(() => decodePrompt(JSON.stringify(bad)));
  assert.throws(() => decodePrompt(JSON.stringify(input) + JSON.stringify(input)));
});
