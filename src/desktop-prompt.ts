/** Single-shot prompt submission. Never accepts a prompt in argv or retries it. */
import { IpcClient } from "./ipc-client.ts";
import { SessionRegistry } from "./registry.ts";
import { isObject, isRequestId } from "./protocol.ts";
import { validPrompt, type ControlReceipt } from "./control.ts";

const MAX_INPUT = 128 * 1024;

export function decodePrompt(input: string): { id: string; text: string } {
  if (Buffer.byteLength(input) > MAX_INPUT) throw new Error("Desktop prompt frame too large");
  const request: unknown = JSON.parse(input);
  if (!isObject(request) || request.version !== 1 || request.type !== "send_prompt" ||
      !isRequestId(request.id) || typeof request.text !== "string" || !validPrompt(request.text)) {
    throw new Error("Invalid desktop prompt request");
  }
  return { id: request.id, text: request.text };
}

export async function desktopPrompt(instanceId: string): Promise<void> {
  const record = new SessionRegistry(process.env.GENTLE_BRIDGE_DESKTOP_REGISTRY)
    .list().find(row => row.instanceId === instanceId && row.transport && row.processState === "running");
  if (!record) throw new Error("No running session for prompt");
  const chunks: Buffer[] = [];
  let bytes = 0;
  const timer = setTimeout(() => process.stdin.destroy(new Error("Desktop prompt input timed out")), 15000);
  try {
    for await (const chunk of process.stdin) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > MAX_INPUT) throw new Error("Desktop prompt frame too large");
      chunks.push(buffer);
    }
  } finally { clearTimeout(timer); }
  const { id, text } = decodePrompt(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  const client = await IpcClient.connect(instanceId);
  let receipt: ControlReceipt;
  try {
    // The runtime's existing control policy checks local opt-in, busy state,
    // request deduplication and prompt validity. Never enable it here.
    receipt = await client.sendPrompt(text, id);
  } finally { client.close(); }
  await new Promise<void>((resolve, reject) => {
    process.stdout.write(JSON.stringify({ ...receipt, version: 1, instanceId }) + "\n",
      error => error ? reject(error) : resolve());
  });
}
