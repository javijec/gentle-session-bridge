import { randomUUID } from "node:crypto";
import { createConnection, type Socket } from "node:net";
import { encodeFrame, FrameDecoder, isObject, PROTOCOL_VERSION } from "./protocol.ts";
import { socketPath, verifySocket } from "./socket-path.ts";

const TIMEOUT_MS = 5000;

export class IpcClient {
  private readonly decoder = new FrameDecoder();
  private pending: { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> } | undefined;
  private closed = false;
  private readonly socket: Socket;

  private constructor(socket: Socket) {
    this.socket = socket;
    socket.on("data", (chunk: Buffer) => {
      try {
        this.decoder.push(chunk, (value) => {
          const pending = this.pending;
          if (!pending) throw new Error("Unexpected response");
          clearTimeout(pending.timer);
          this.pending = undefined;
          if (isObject(value) && value.type === "error") {
            pending.reject(new Error(`Bridge error: ${String(value.code)}`));
            this.close();
          } else pending.resolve(value);
        });
      } catch (error) { this.fail(error instanceof Error ? error : new Error(String(error))); }
    });
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("Bridge connection closed")));
  }

  static async connect(instanceId: string): Promise<IpcClient> {
    const path = socketPath(instanceId);
    verifySocket(path);
    const socket = createConnection(path);
    const client = new IpcClient(socket);
    try {
      // Node queues the first write until the Unix connection is established.
      const hello = await client.exchange({ type: "hello", version: PROTOCOL_VERSION });
      if (!isObject(hello) || hello.type !== "hello_ok" || hello.version !== PROTOCOL_VERSION || hello.instanceId !== instanceId) {
        throw new Error("Unexpected bridge identity or protocol version");
      }
      return client;
    } catch (error) { client.close(); throw error; }
  }

  private fail(error: Error): void {
    this.closed = true;
    const pending = this.pending;
    this.pending = undefined;
    if (pending) { clearTimeout(pending.timer); pending.reject(error); }
    this.socket.destroy();
  }

  private exchange(frame: unknown): Promise<unknown> {
    if (this.closed || this.socket.destroyed) return Promise.reject(new Error("Bridge connection closed"));
    if (this.pending) return Promise.reject(new Error("Another request is pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("Bridge request timed out")), TIMEOUT_MS);
      this.pending = { resolve, reject, timer };
      try { this.socket.write(encodeFrame(frame)); }
      catch (error) { this.fail(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  async ping(): Promise<string> {
    const id = randomUUID();
    const pong = await this.exchange({ type: "ping", id });
    if (!isObject(pong) || pong.type !== "pong" || pong.id !== id) {
      this.close();
      throw new Error("Invalid ping response");
    }
    return id;
  }

  onClose(callback: () => void): void {
    if (this.closed) callback();
    else this.socket.once("close", callback);
  }

  close(): void { this.fail(new Error("Bridge connection closed")); }
}
