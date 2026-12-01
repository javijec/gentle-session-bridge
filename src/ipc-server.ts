import { createServer, type Server, type Socket } from "node:net";
import { lstatSync } from "node:fs";
import { encodeFrame, FrameDecoder, isHello, isObject, isPing, PROTOCOL_VERSION } from "./protocol.ts";
import { secureSocket, socketPath } from "./socket-path.ts";

const MAX_CLIENTS = 32;
const HANDSHAKE_TIMEOUT_MS = 5000;
const MAX_QUEUED_BYTES = 256 * 1024;

export class IpcServer {
  readonly path: string;
  readonly instanceId: string;
  private readonly server: Server;
  private readonly clients = new Set<Socket>();
  private closing: Promise<void> | undefined;

  private constructor(instanceId: string, onError: (error: Error) => void) {
    this.instanceId = instanceId;
    this.path = socketPath(instanceId);
    this.server = createServer((socket) => this.accept(socket));
    this.server.on("error", onError);
  }

  static async start(instanceId: string, onError: (error: Error) => void = () => {}): Promise<IpcServer> {
    const ipc = new IpcServer(instanceId, onError);
    // Never unlink an existing endpoint to take its place.
    try {
      lstatSync(ipc.path);
      throw new Error("Socket path already exists");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await new Promise<void>((resolve, reject) => {
      const onFailure = (error: Error) => reject(error);
      ipc.server.once("error", onFailure);
      ipc.server.listen(ipc.path, () => {
        ipc.server.off("error", onFailure);
        resolve();
      });
    });
    try {
      secureSocket(ipc.path);
    } catch (error) {
      await ipc.close();
      throw error;
    }
    ipc.server.unref();
    return ipc;
  }

  private accept(socket: Socket): void {
    socket.on("error", () => socket.destroy());
    if (this.clients.size >= MAX_CLIENTS) { socket.destroy(); return; }
    this.clients.add(socket);
    socket.unref();
    const decoder = new FrameDecoder();
    let ready = false;
    let ended = false;
    const deadline = setTimeout(() => fail("handshake_timeout"), HANDSHAKE_TIMEOUT_MS);
    deadline.unref();

    const send = (value: unknown): void => {
      const data = encodeFrame(value);
      if (socket.writableLength + data.length > MAX_QUEUED_BYTES) {
        ended = true;
        socket.destroy();
      } else if (!socket.destroyed) {
        socket.write(data);
      }
    };
    function fail(code: string): void {
      if (ended || socket.destroyed) return;
      ended = true;
      clearTimeout(deadline);
      socket.pause();
      socket.end(encodeFrame({ type: "error", code }), () => socket.destroy());
      // A peer refusing to read must not retain this connection.
      const timer = setTimeout(() => socket.destroy(), 1000);
      timer.unref();
      socket.once("close", () => clearTimeout(timer));
    }
    socket.on("close", () => { clearTimeout(deadline); this.clients.delete(socket); });
    socket.on("data", (chunk: Buffer) => {
      if (ended) return;
      try {
        decoder.push(chunk, (value) => {
          if (ended) return;
          if (!ready) {
            if (!isHello(value)) {
              fail(isObject(value) && value.type === "hello" ? "unsupported_version" : "hello_required");
              return;
            }
            ready = true;
            clearTimeout(deadline);
            send({ type: "hello_ok", version: PROTOCOL_VERSION, instanceId: this.instanceId });
            return;
          }
          if (!isPing(value)) { fail("invalid_request"); return; }
          send({ type: "pong", id: value.id });
        });
      } catch {
        fail("invalid_frame");
      }
    });
  }

  close(): Promise<void> {
    if (!this.closing) {
      this.closing = new Promise<void>((resolve, reject) => {
        this.server.close((error) => {
          if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") reject(error);
          else resolve();
        });
        for (const socket of this.clients) socket.destroy();
      });
    }
    return this.closing;
  }
}
