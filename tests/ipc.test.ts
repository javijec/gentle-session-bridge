import assert from "node:assert/strict";
import { test } from "node:test";
import { createConnection } from "node:net";
import { existsSync, statSync } from "node:fs";
import { createSessionLifecycle } from "../src/session.ts";
import { IpcServer } from "../src/ipc-server.ts";
import { IpcClient } from "../src/ipc-client.ts";
import { encodeFrame, FrameDecoder, MAX_FRAME_BYTES } from "../src/protocol.ts";
import { socketPath } from "../src/socket-path.ts";

const linux = { skip: process.platform !== "linux", timeout: 10000 };

test("multiple clients share a single listener, disconnect independently and reconnect", linux, async (t) => {
  const id = createSessionLifecycle().instanceId;
  const server = await IpcServer.start(id);
  t.after(() => server.close());
  assert.equal(statSync(server.path).mode & 0o777, 0o600);
  await assert.rejects(IpcServer.start(id), /already exists/);
  const [a, b] = await Promise.all([IpcClient.connect(id), IpcClient.connect(id)]);
  t.after(() => { a.close(); b.close(); });
  const ids = await Promise.all([a.ping(), b.ping()]);
  assert.notEqual(ids[0], ids[1]);
  a.close();
  assert.ok(await b.ping());
  const c = await IpcClient.connect(id);
  t.after(() => c.close());
  assert.ok(await c.ping());
  await server.close();
  assert.equal(existsSync(socketPath(id)), false);
  await assert.rejects(IpcClient.connect(id));
});

test("requires hello, rejects wrong versions, malformed and oversized frames", linux, async (t) => {
  const id = createSessionLifecycle().instanceId;
  const server = await IpcServer.start(id);
  t.after(() => server.close());
  async function raw(data: Buffer): Promise<unknown[]> {
    const socket = createConnection(server.path);
    t.after(() => socket.destroy());
    return new Promise((resolve, reject) => {
      const frames: unknown[] = [];
      const decoder = new FrameDecoder();
      socket.on("error", reject);
      socket.on("data", (chunk: Buffer) => {
        try { decoder.push(chunk, (frame) => frames.push(frame)); } catch (error) { reject(error); }
      });
      socket.on("close", () => resolve(frames));
      socket.on("connect", () => socket.write(data));
    });
  }
  assert.deepEqual(await raw(encodeFrame({ type: "hello", version: 2 })), [{ type: "error", code: "unsupported_version" }]);
  assert.deepEqual(await raw(encodeFrame({ type: "ping", id: "x" })), [{ type: "error", code: "hello_required" }]);
  assert.deepEqual(await raw(Buffer.from("{bad}\n")), [{ type: "error", code: "invalid_frame" }]);
  assert.deepEqual(await raw(Buffer.alloc(MAX_FRAME_BYTES + 1, 97)), [{ type: "error", code: "invalid_frame" }]);
  assert.deepEqual(await raw(Buffer.concat([encodeFrame({ type: "hello", version: 1 }), encodeFrame({ type: "send_prompt", text: "no" })])), [
    { type: "hello_ok", version: 1, instanceId: id }, { type: "error", code: "invalid_request" },
  ]);
});

test("decoder handles fragmentation, multiple frames and invalid UTF-8", () => {
  const bytes = Buffer.concat([encodeFrame({ text: "é😀" }), encodeFrame({ type: "ping", id: "x" })]);
  const decoder = new FrameDecoder();
  const frames: unknown[] = [];
  for (const byte of bytes) decoder.push(Buffer.from([byte]), (value) => frames.push(value));
  assert.deepEqual(frames, [{ text: "é😀" }, { type: "ping", id: "x" }]);
  assert.throws(() => new FrameDecoder().push(Buffer.from([0xff, 10]), () => {}));
  assert.throws(() => new FrameDecoder().push(Buffer.alloc(MAX_FRAME_BYTES + 1), () => {}), /too large/);
});
