import { execFile } from "node:child_process";
import { lstat, realpath, readdir, open } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { isObject, isRequestId, MAX_FRAME_BYTES } from "./protocol.ts";

const exec = promisify(execFile);
const MAX_TEXT = 12000;
export const ACTIONS = ["state", "set_model", "set_effort", "files", "read_file", "git_status", "git_log", "git_diff", "rename", "compact", "launch"] as const;
export type Action = typeof ACTIONS[number];
export interface AdvancedRequest { type: "advanced"; id: string; action: Action; value?: string }
export interface AdvancedResult { type: "advanced_result"; id: string; action: Action; ok: boolean; data?: unknown; error?: string }
export function isAdvancedRequest(v: unknown): v is AdvancedRequest {
  return isObject(v) && v.type === "advanced" && isRequestId(v.id) &&
    typeof v.action === "string" && (ACTIONS as readonly string[]).includes(v.action) &&
    (v.value === undefined || (typeof v.value === "string" && Buffer.byteLength(v.value) <= 2048 && !v.value.includes("\0")));
}

export interface ModelChoice { provider: string; id: string; name: string; reasoning: boolean }
export interface AdvancedHost {
  state(): { models: ModelChoice[]; model: string | null; effort: string | null; levels: string[]; commands: string[]; context: { tokens?: number | null; contextWindow?: number; percent?: number | null } | null };
  setModel?(key: string): Promise<boolean>;
  setEffort?(level: string): void;
  rename?(name: string): void;
  compact?(): Promise<void>;
  cwd: string;
  trusted(): boolean;
  launchAvailable(): boolean;
  launch?(id: string): Promise<void>;
}

function bounded(text: string): string {
  const bytes = Buffer.from(text);
  return bytes.length <= MAX_TEXT ? text : bytes.subarray(0, MAX_TEXT).toString("utf8") + "\n[Output truncated]";
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
}

async function projectPath(root: string, path: string): Promise<string> {
  if (isAbsolute(path) || path.split(/[\\/]/).includes("..") || path.includes(":")) throw new Error("Use a relative project path");
  const base = await realpath(root);
  const candidate = resolve(base, path || ".");
  if (!inside(base, candidate)) throw new Error("Outside project");
  // Do not follow symlinks in the requested path, including directories.
  let cursor = base;
  for (const part of relative(base, candidate).split(sep).filter(Boolean)) {
    cursor = resolve(cursor, part);
    if ((await lstat(cursor)).isSymbolicLink()) throw new Error("Symbolic links are not supported");
  }
  const resolved = await realpath(candidate);
  if (!inside(base, resolved)) throw new Error("Outside project");
  return resolved;
}

async function projectFiles(root: string, path: string): Promise<unknown> {
  const directory = await projectPath(root, path);
  const entries = await readdir(directory, { withFileTypes: true });
  return { path, entries: entries.filter(e => e.name !== ".git" && !e.isSymbolicLink())
    .sort((a,b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 150).map(e => ({ name: e.name, directory: e.isDirectory() })), truncated: entries.length > 150 };
}
async function projectRead(root: string, path: string): Promise<unknown> {
  if (path.split(/[\\/]/).includes(".git")) throw new Error("Git metadata is not available as a file");
  const file = await projectPath(root, path);
  if (!(await lstat(file)).isFile()) throw new Error("Not a regular file");
  const handle = await open(file, "r");
  try {
    if (!(await handle.stat()).isFile()) throw new Error("Not a regular file");
    const buffer = Buffer.alloc(MAX_TEXT + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (buffer.subarray(0, bytesRead).includes(0)) throw new Error("Binary file");
    return { path, text: bounded(buffer.subarray(0, bytesRead).toString("utf8")), truncated: bytesRead > MAX_TEXT };
  } finally { await handle.close(); }
}
async function git(root: string, action: Action): Promise<unknown> {
  const args = action === "git_status" ? ["status", "--short", "--branch", "--untracked-files=normal"]
    : action === "git_log" ? ["log", "-20", "--oneline", "--no-decorate", "--no-show-signature"]
    : ["diff", "--no-ext-diff", "--no-textconv", "--stat", "--patch", "HEAD", "--"];
  const result = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=", "-c", "color.ui=false", ...args],
    { cwd: root, timeout: 8000, maxBuffer: 256 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat" } });
  return { text: bounded(result.stdout) };
}

/** Deliberate independent TUI launch, only on Unix with tmux and the installed
 * gentle-shell executable on PATH. No caller-provided command or shell text. */
export async function launchAgent(cwd: string, id: string): Promise<void> {
  if (process.platform === "win32") throw new Error("Persistent launcher unavailable on Windows");
  await exec("tmux", ["new-session", "-d", "-s", "gentle-" + id, "-c", cwd, "gentle-shell"], { timeout: 8000, maxBuffer: 8192 });
}

/** Read-only calls and mutations share the existing private runtime endpoint.
 * Mutation requests are serialized with prompt admission by SessionControl. */
export class AdvancedControl {
  private receipts = new Map<string, { fingerprint: string; result: Promise<AdvancedResult> }>();
  private readonly host: AdvancedHost;
  private readonly admit: () => boolean;
  private readonly reserve: () => (() => void) | undefined;
  constructor(host: AdvancedHost, admit: () => boolean, reserve: () => (() => void) | undefined) { this.host = host; this.admit = admit; this.reserve = reserve; }
  handle(req: AdvancedRequest): Promise<AdvancedResult> {
    const fail = (error: string): AdvancedResult => ({ type: "advanced_result", id: req.id, action: req.action, ok: false, error });
    const fingerprint = JSON.stringify([req.action, req.value]);
    const read = ["state", "files", "read_file", "git_status", "git_log", "git_diff"].includes(req.action);
    if (!read) {
      const previous = this.receipts.get(req.id);
      if (previous) return previous.fingerprint === fingerprint ? previous.result : Promise.resolve(fail("Request ID conflict"));
      if (this.receipts.size >= 512) return Promise.resolve(fail("Advanced receipt limit reached"));
    }
    const result = this.perform(req, read).then(data => {
      const response: AdvancedResult = { type: "advanced_result", id: req.id, action: req.action, ok: true, data };
      return Buffer.byteLength(JSON.stringify(response)) <= MAX_FRAME_BYTES ? response : fail("Response too large");
    }).catch(() => fail("Operation refused or failed on the original host"));
    if (!read) this.receipts.set(req.id, { fingerprint, result });
    return result;
  }
  private async perform(req: AdvancedRequest, read: boolean): Promise<unknown> {
    const host = this.host;
    if (req.action === "state") {
      const state = host.state();
      return { ...state, models: state.models.slice(0, 150), commands: state.commands.slice(0, 100),
        enabled: this.admit(), capabilities: { model: !!host.setModel, effort: !!host.setEffort, rename: !!host.rename, compact: !!host.compact,
          files: host.trusted(), git: host.trusted(), launch: host.trusted() && host.launchAvailable() && !!host.launch } };
    }
    if (!this.admit()) throw new Error("External control disabled");
    if (read) {
      if (!host.trusted()) throw new Error("Project is not trusted");
      if (req.action === "files") return projectFiles(host.cwd, req.value ?? "");
      if (req.action === "read_file") return projectRead(host.cwd, req.value ?? "");
      return git(host.cwd, req.action);
    }
    const release = this.reserve();
    if (!release) throw new Error("Agent busy or control disabled");
    try {
      switch (req.action) {
        case "set_model":
          if (!host.setModel || !host.state().models.some(m => m.provider + "/" + m.id === req.value) || !await host.setModel(req.value!)) throw new Error("Model unavailable");
          break;
        case "set_effort":
          if (!host.setEffort || !host.state().levels.includes(req.value ?? "")) throw new Error("Effort unavailable");
          host.setEffort(req.value!); break;
        case "rename":
          if (!host.rename || !req.value?.trim() || req.value.length > 120 || /[\r\n]/.test(req.value)) throw new Error("Invalid name");
          host.rename(req.value.trim()); break;
        case "compact":
          if (!host.compact) throw new Error("Compaction unavailable");
          await host.compact(); break;
        case "launch":
          if (!host.trusted() || !host.launchAvailable() || !host.launch) throw new Error("No persistent launcher");
          await host.launch(req.id); break;
        default: throw new Error("Unsupported action");
      }
      return { accepted: true };
    } finally { release(); }
  }
}
