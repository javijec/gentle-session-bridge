import assert from "node:assert/strict";
import { test } from "node:test";
import { readDesktopPrompt } from "../src/desktop-send.ts";

async function* input(value: string) {
  yield Buffer.from(value);
}
test("desktop prompt stdin validates version, ID, size and command prefixes", async () => {
  const valid = { version: 1, id: "request-1", text: "hello\n世界" };
  assert.deepEqual(await readDesktopPrompt(input(JSON.stringify(valid))), { id: valid.id, text: valid.text });
  for (const invalid of [
    { ...valid, version: 2 }, { ...valid, id: "bad id" }, { ...valid, text: " " },
    { ...valid, text: "  /command" }, { ...valid, text: "!shell" }, { ...valid, text: "x".repeat(16385) },
    { ...valid, text: "\0" }, { ...valid, text: "x".repeat(131073) },
  ]) {
    await assert.rejects(readDesktopPrompt(input(JSON.stringify(invalid))));
  }
  await assert.rejects(readDesktopPrompt(input("{}{}")));
});
