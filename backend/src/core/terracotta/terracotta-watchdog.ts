import { spawn } from "node:child_process";
import path from "node:path";

/**
 * Terracotta only stops EasyTier from a destructor, which never runs when the
 * Terracotta process is terminated (for example when this backend dies).
 * This detached watcher waits for one owned Terracotta process to exit, then
 * ends only the processes started from that instance's own working directory
 * (`%TEMP%\terracotta\<yyyy-MM-dd-HH-mm-ss>-<pid>\embedded-easytier`).
 */
export const WATCHDOG_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$target = [int]$env:FLU_TC_PID
$name = $env:FLU_TC_NAME
$spawned = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:FLU_TC_STARTED).LocalDateTime
$started = $spawned.AddSeconds(-5)
$proc = Get-Process -Id $target
if ($proc -and $proc.ProcessName -ieq $name -and $proc.StartTime -le $spawned.AddSeconds(30)) {
  try { $null = $proc.Handle } catch { }
  $proc.WaitForExit()
}
$root = Join-Path ([IO.Path]::GetTempPath()) 'terracotta'
$pattern = '^\d{4}(-\d{2}){5}-' + $target + '$'
$dirs = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match $pattern -and $_.CreationTime -ge $started })
foreach ($dir in $dirs) {
  $prefix = (Join-Path $dir.FullName 'embedded-easytier') + '\'
  Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force
}
`;

export function watchTerracotta(pid: number, executable: string, startedAt: number): void {
  if (process.platform !== "win32") return;
  const system32 = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const powershell = path.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");
  const encoded = Buffer.from(WATCHDOG_SCRIPT, "utf16le").toString("base64");
  // PowerShell exits at once when spawned `detached`. A grandchild launched by
  // `start /b` breaks away from libuv's job object and outlives this backend.
  const watcher = spawn(path.join(system32, "cmd.exe"), ["/d", "/s", "/c", `"start "" /b "${powershell}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}"`], {
    cwd: system32,
    windowsVerbatimArguments: true,
    windowsHide: true,
    stdio: "ignore",
    env: { ...process.env, FLU_TC_PID: String(pid), FLU_TC_NAME: path.basename(executable, path.extname(executable)), FLU_TC_STARTED: String(startedAt) },
  });
  watcher.on("error", () => undefined);
  watcher.unref();
}
