import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, win32 } from "node:path";

export type HostPlatform = "linux" | "darwin" | "win32";
export type LocalTransport = "unix" | "pipe";
export function hostPlatform(): HostPlatform {
  const platform = process.platform;
  if (platform !== "linux" && platform !== "darwin" && platform !== "win32") throw new Error("Unsupported host platform");
  return platform;
}
export function localTransport(): LocalTransport { return hostPlatform() === "win32" ? "pipe" : "unix"; }
export function windowsStateRoot(): string {
  const root = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
  if (!win32.isAbsolute(root)) throw new Error("LOCALAPPDATA must be absolute");
  return join(root, "gentle-session-bridge");
}
export function psQuote(value: string): string {
  if (/[\x00-\x1f\x7f]/.test(value)) throw new Error("Invalid PowerShell argument");
  return "'" + value.replace(/'/g, "''") + "'";
}
function powershell(script: string): string {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  return execFileSync(join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
      Buffer.from("$ErrorActionPreference='Stop'; " + script, "utf16le").toString("base64")],
    { encoding: "utf8", windowsHide: true, timeout: 15000, maxBuffer: 65536 }).trim();
}

/** Fail closed if the file or directory can be accessed by an unrelated Windows user. */
export function assertWindowsPrivate(path: string, createDirectory = false): void {
  const script = `
    $p = ${psQuote(path)}
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $allowed = @($sid.Value, 'S-1-5-18', 'S-1-5-32-544')
    if (${createDirectory ? "$true" : "$false"} -and -not [System.IO.Directory]::Exists($p)) {
      $security = New-Object System.Security.AccessControl.DirectorySecurity
      $security.SetOwner($sid)
      $security.SetAccessRuleProtection($true, $false)
      foreach ($id in $allowed) {
        $identity = New-Object System.Security.Principal.SecurityIdentifier($id)
        $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $security.AddAccessRule($rule)
      }
      [void][System.IO.Directory]::CreateDirectory($p, $security)
    }
    $item = Get-Item -LiteralPath $p -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Unsafe reparse point' }
    if (${createDirectory ? "$true" : "$false"} -and -not $item.PSIsContainer) { throw 'Expected a directory' }
    $acl = Get-Acl -LiteralPath $p
    if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'Unexpected owner' }
    if (${createDirectory ? "$true" : "$false"} -and -not $acl.AreAccessRulesProtected) { throw 'Directory ACL must not inherit' }
    foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {
      if ($rule.AccessControlType -eq 'Allow' -and $allowed -notcontains $rule.IdentityReference.Value) { throw 'Unsafe Windows ACL' }
    }
  `;
  powershell(script);
}
export function ensurePrivateDirectory(path: string): void {
  if (process.platform === "win32") { assertWindowsPrivate(path, true); return; }
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) {
    throw new Error("Session registry must be a private directory owned by the current user");
  }
}
export function otherProcessInfo(pid: number): { identity: string; state: "running" | "suspended" } | null {
  if (process.platform === "win32") {
    const result = powershell(`
      try { $p = [System.Diagnostics.Process]::GetProcessById(${pid}) }
      catch [System.ArgumentException] { 'missing'; exit 0 }
      $ticks = $p.StartTime.ToUniversalTime().Ticks
      $threads = @($p.Threads)
      $stopped = $threads.Count -gt 0
      foreach ($t in $threads) {
        try {
          if ($t.ThreadState -ne 'Wait' -or $t.WaitReason -ne 'Suspended') { $stopped = $false; break }
        } catch { $stopped = $false; break }
      }
      if ($stopped) { "win32:$ticks suspended" } else { "win32:$ticks running" }
    `);
    if (result === "missing") return null;
    const match = /^(win32:\d+) (running|suspended)$/.exec(result);
    if (!match) throw new Error("Invalid Windows process identity");
    return { identity: match[1]!, state: match[2] as "running" | "suspended" };
  }
  if (process.platform !== "darwin") throw new Error("Unsupported process identity platform");
  let row: string;
  try {
    row = execFileSync("/bin/ps", ["-p", String(pid), "-o", "stat=", "-o", "lstart="],
      { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, timeout: 5000 }).trim();
  } catch (error) {
    try { process.kill(pid, 0); }
    catch (probe) { if ((probe as NodeJS.ErrnoException).code === "ESRCH") return null; }
    throw error;
  }
  const match = /^(\S+)\s+(.+)$/.exec(row);
  if (!match) throw new Error("Invalid macOS process status");
  const status = match[1]!;
  if (status.startsWith("Z")) return null;
  const boot = execFileSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", timeout: 5000 }).trim();
  if (!/^[0-9a-f-]{36}$/i.test(boot)) throw new Error("Invalid macOS boot session");
  return { identity: "darwin:" + createHash("sha256").update(boot + ":" + match[2]).digest("hex"), state: status.startsWith("T") ? "suspended" : "running" };
}
