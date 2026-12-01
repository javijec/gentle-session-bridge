import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, posix } from "node:path";
import { PROTOCOL_VERSION } from "./protocol.ts";
import type { SessionLifecycle } from "./session.ts";
import { removeStaleSocket } from "./socket-path.ts";

const INSTANCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RECORD_BYTES = 64 * 1024;
export type SessionStatus = "idle" | "working";
export interface SessionRecord extends SessionLifecycle {
  schemaVersion: 1;
  protocolVersion: typeof PROTOCOL_VERSION;
  pid: number;
  processIdentity: string;
  sessionId: string;
  cwd: string;
  model: string | null;
  status: SessionStatus;
  updatedAt: string;
  transport?: "unix";
}
export type ProcessState = "running" | "suspended";
export interface DiscoveredSession extends SessionRecord { processState: ProcessState }
export interface ProcessInfo { identity: string; state: ProcessState }
export type SessionMetadata = Pick<SessionRecord, "sessionId" | "cwd" | "model" | "status" | "transport">;

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT" ||
    (error as NodeJS.ErrnoException)?.code === "ESRCH";
}

export function defaultRegistryPath(): string {
  const state = process.env.XDG_STATE_HOME;
  return join(state && isAbsolute(state) ? state : join(homedir(), ".local", "state"), "gentle-session-bridge", "sessions");
}

/** Linux boot ID plus /proc start ticks prevents stale PID reuse. */
export function readProcessInfo(pid: number): ProcessInfo | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("Invalid PID");
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
  // comm may contain spaces and parentheses. Field 3 follows its last ')'.
  const end = stat.lastIndexOf(")");
  const fields = stat.slice(end + 1).trim().split(/\s+/);
  const state = fields[0];
  const start = fields[19]; // field 22
  if (end < 0 || !start || !/^\d+$/.test(start) || !state) throw new Error("Invalid proc stat");
  if (state === "Z" || state === "X" || state === "x") return null;
  const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  if (!INSTANCE.test(boot)) throw new Error("Invalid Linux boot ID");
  return { identity: `${boot}:${start}`, state: state === "T" || state === "t" ? "suspended" : "running" };
}

export function readProcessIdentity(pid: number): string | null {
  return readProcessInfo(pid)?.identity ?? null;
}

function isRecord(value: unknown, instanceId: string): value is SessionRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  const date = (v: unknown): boolean => typeof v === "string" && Number.isFinite(Date.parse(v));
  return r.schemaVersion === 1 && r.protocolVersion === PROTOCOL_VERSION &&
    r.instanceId === instanceId && typeof r.pid === "number" && Number.isSafeInteger(r.pid) && r.pid > 0 &&
    typeof r.processIdentity === "string" && /^[0-9a-f-]{36}:\d+$/i.test(r.processIdentity) &&
    typeof r.sessionId === "string" && r.sessionId.length > 0 &&
    typeof r.cwd === "string" && posix.isAbsolute(r.cwd) &&
    (r.model === null || typeof r.model === "string") &&
    (r.status === "idle" || r.status === "working") && (r.transport === undefined || r.transport === "unix") && date(r.startedAt) && date(r.updatedAt);
}

export function isDiscoveredSession(value: unknown): value is DiscoveredSession {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.instanceId === "string" && INSTANCE.test(record.instanceId) &&
    isRecord(value, record.instanceId) && (record.processState === "running" || record.processState === "suspended");
}

export class SessionRegistry {
  readonly directory: string;
  private readonly uid: number;

  constructor(directory = defaultRegistryPath()) {
    if (process.platform !== "linux" || !process.getuid) throw new Error("Session discovery currently supports Linux only");
    if (!isAbsolute(directory)) throw new Error("Registry directory must be absolute");
    this.directory = directory;
    this.uid = process.getuid();
    this.ensureDirectory();
  }

  private ensureDirectory(): void {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const stat = lstatSync(this.directory);
    if (!stat.isDirectory() || stat.uid !== this.uid || (stat.mode & 0o077) !== 0) {
      throw new Error("Session registry must be a private directory owned by the current user");
    }
  }

  private path(instanceId: string): string {
    if (!INSTANCE.test(instanceId)) throw new Error("Invalid instance ID");
    return join(this.directory, `${instanceId}.json`);
  }

  publish(lifecycle: SessionLifecycle, metadata: SessionMetadata): SessionRecord {
    this.ensureDirectory();
    const processIdentity = readProcessIdentity(process.pid);
    if (!processIdentity) throw new Error("Cannot identify current process");
    const record: SessionRecord = {
      ...metadata, ...lifecycle, schemaVersion: 1, protocolVersion: PROTOCOL_VERSION,
      pid: process.pid, processIdentity, updatedAt: new Date().toISOString(),
    };
    if (!isRecord(record, lifecycle.instanceId)) throw new Error("Invalid session metadata");
    const target = this.path(lifecycle.instanceId);
    const temp = join(this.directory, `.${lifecycle.instanceId}.${randomUUID()}.tmp`);
    const data = JSON.stringify(record) + "\n";
    if (Buffer.byteLength(data) > MAX_RECORD_BYTES) throw new Error("Session metadata too large");
    try {
      writeFileSync(temp, data, { flag: "wx", mode: 0o600 });
      renameSync(temp, target);
    } finally {
      rmSync(temp, { force: true });
    }
    return record;
  }

  remove(instanceId: string): void {
    this.ensureDirectory();
    rmSync(this.path(instanceId), { force: true });
  }

  private read(instanceId: string): SessionRecord | null {
    const path = this.path(instanceId);
    let fd: number | undefined;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.uid !== this.uid || (stat.mode & 0o077) !== 0 || stat.size > MAX_RECORD_BYTES) return null;
      const value: unknown = JSON.parse(readFileSync(fd, "utf8"));
      if (!isRecord(value, instanceId)) return null;
      // Return only known fields, not arbitrary data from disk.
      const { schemaVersion, protocolVersion, instanceId: id, pid, processIdentity, sessionId, cwd, model, status, startedAt, updatedAt, transport } = value;
      return { schemaVersion, protocolVersion, instanceId: id, pid, processIdentity, sessionId, cwd, model, status, startedAt, updatedAt, ...(transport ? { transport } : {}) };
    } catch {
      // Invalid, unreadable or concurrently removed records are not discoverable.
      return null;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  list(): DiscoveredSession[] {
    this.ensureDirectory();
    const active: DiscoveredSession[] = [];
    for (const entry of readdirSync(this.directory, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const id = entry.name.slice(0, -5);
      if (!INSTANCE.test(id)) continue;
      const record = this.read(id);
      if (!record) continue;
      let actual: ProcessInfo | null;
      try { actual = readProcessInfo(record.pid); }
      catch { continue; } // Cannot prove death: do not delete.
      if (!actual || actual.identity !== record.processIdentity) {
        if (record.transport === "unix") {
          try { removeStaleSocket(id); } catch { /* Unsafe or inaccessible endpoint: never unlink it. */ }
        }
        this.remove(id);
        continue;
      }
      // Kernel process state is derived at discovery time, never persisted as agent status.
      active.push({ ...record, processState: actual.state });
    }
    return active.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.instanceId.localeCompare(b.instanceId));
  }
}
