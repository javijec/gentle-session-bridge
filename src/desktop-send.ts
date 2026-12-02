/** One-shot prompt delivery. No prompt is carried in argv, env or SSH shell text. */
import { IpcClient } from "./ipc-client.ts";
import { SessionRegistry } from "./registry.ts";
import { isObject, isRequestId } from "./protocol.ts";
import { validPrompt } from "./control.ts";

// JSON escaping may expand a 16 KiB prompt up to sixfold.
const MAX_INPUT = 128 * 1024;

export async function readDesktopPrompt(input: AsyncIterable<Uint8Array>): Promise<{ id: string; text: string }> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of input) {
    bytes += chunk.byteLength;
    if (bytes > MAX_INPUT) throw new Error("Desktop prompt request exceeds limit");
    chunks.push(Buffer.from(chunk));
  }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new Error("Invalid desktop prompt request"); }
  if (!isObject(value) || value.version !== 1 || !isRequestId(value.id) ||
      typeof value.text !== "string" || !validPrompt(value.text)) {
    throw new Error("Invalid desktop prompt request");
  }
  return { id: value.id, text: value.text };
}

export async function desktopSend(instanceId: string): Promise<void> {
  // Consume exactly one request, terminated by stdin EOF, before any dispatch.
  const request = await readDesktopPrompt(process.stdin);
  const registry = new SessionRegistry(process.env.GENTLE_BRIDGE_DESKTOP_REGISTRY);
  const record = registry.list().find(row => row.instanceId === instanceId && row.transport);
  if (!record || record.processState !== "running") throw new Error("No running external session");
  const client = await IpcClient.connect(instanceId);
  try {
    const receipt = await client.sendPrompt(request.text, request.id);
    // A rejection is a valid receipt, not a transport error. Never print prompt text.
    console.log(JSON.stringify({ ...receipt, version: 1, instanceId }));
  } finally { client.close(); }
}
