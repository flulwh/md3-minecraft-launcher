import { spawn } from "node:child_process";
import os from "node:os";

export interface MachineMemorySnapshot {
  totalMb: number;
  availableMb: number;
  usedMb: number;
  usedPct: number;
}

export interface MachineTrimReport {
  before: MachineMemorySnapshot;
  after: MachineMemorySnapshot;
  examined: number;
  trimmed: number;
  skippedProtected: number;
  skippedDenied: number;
  standbyPurged: boolean;
  standbyNote: string;
}

const PROTECTED_PROCESS_NAMES = new Set([
  "system",
  "idle",
  "registry",
  "memory compression",
  "smss",
  "csrss",
  "wininit",
  "winlogon",
  "services",
  "lsass",
  "fontdrvhost",
  "dwm",
  "audiodg",
  "svchost",
  "explorer",
]);

export function isProtectedProcess(name: string, pid: number): boolean {
  if (pid === 0 || pid === 4) return true;
  const normalized = name.trim().toLowerCase().replace(/\.exe$/i, "");
  return PROTECTED_PROCESS_NAMES.has(normalized);
}

export function readMachineMemory(): MachineMemorySnapshot {
  const totalMb = Math.round(os.totalmem() / 1024 / 1024);
  const availableMb = Math.round(os.freemem() / 1024 / 1024);
  const usedMb = Math.max(0, totalMb - availableMb);
  const usedPct = totalMb > 0 ? Math.round((usedMb / totalMb) * 1000) / 10 : 0;
  return { totalMb, availableMb, usedMb, usedPct };
}

const WINDOWS_TRIM_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FluMachineMemory {
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool CloseHandle(IntPtr handle);
  [DllImport("psapi.dll", SetLastError=true)]
  public static extern bool EmptyWorkingSet(IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool SetProcessWorkingSetSize(IntPtr process, IntPtr min, IntPtr max);
  [DllImport("ntdll.dll")]
  public static extern int NtSetSystemInformation(int infoClass, ref int info, int length);
  [DllImport("advapi32.dll", SetLastError=true)]
  public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError=true)]
  public static extern bool LookupPrivilegeValue(string system, string name, out long luid);
  [DllImport("advapi32.dll", SetLastError=true)]
  public static extern bool AdjustTokenPrivileges(IntPtr token, bool disableAll, ref TokPriv privileges, int length, IntPtr prev, IntPtr ret);
  [StructLayout(LayoutKind.Sequential)]
  public struct TokPriv {
    public int Count;
    public long Luid;
    public int Attr;
  }
}
"@
$protected = @('system','idle','registry','memory compression','smss','csrss','wininit','winlogon','services','lsass','fontdrvhost','dwm','audiodg','svchost','explorer')
$examined = 0
$trimmed = 0
$skippedProtected = 0
$skippedDenied = 0
foreach ($proc in Get-Process) {
  $examined++
  $name = $proc.ProcessName.ToLowerInvariant()
  if ($proc.Id -le 4 -or $protected -contains $name) { $skippedProtected++; continue }
  $handle = [FluMachineMemory]::OpenProcess(0x0100 -bor 0x0400, $false, $proc.Id)
  if ($handle -eq [IntPtr]::Zero) { $skippedDenied++; continue }
  try {
    $ok = [FluMachineMemory]::EmptyWorkingSet($handle)
    [void][FluMachineMemory]::SetProcessWorkingSetSize($handle, [IntPtr]-1, [IntPtr]-1)
    if ($ok) { $trimmed++ } else { $skippedDenied++ }
  } finally {
    [void][FluMachineMemory]::CloseHandle($handle)
  }
}
$standbyPurged = $false
$standbyNote = 'standby list was not purged'
try {
  $token = [IntPtr]::Zero
  if ([FluMachineMemory]::OpenProcessToken([System.Diagnostics.Process]::GetCurrentProcess().Handle, 0x0020 -bor 0x0008, [ref]$token)) {
    $luid = 0L
    if ([FluMachineMemory]::LookupPrivilegeValue($null, 'SeProfileSingleProcessPrivilege', [ref]$luid)) {
      $priv = New-Object FluMachineMemory+TokPriv
      $priv.Count = 1
      $priv.Luid = $luid
      $priv.Attr = 2
      [void][FluMachineMemory]::AdjustTokenPrivileges($token, $false, [ref]$priv, 0, [IntPtr]::Zero, [IntPtr]::Zero)
    }
    [void][FluMachineMemory]::CloseHandle($token)
  }
  $command = 4
  $status = [FluMachineMemory]::NtSetSystemInformation(80, [ref]$command, 4)
  if ($status -eq 0) {
    $standbyPurged = $true
    $standbyNote = 'standby list purged'
  } else {
    $standbyNote = 'standby list needs an elevated profile privilege'
  }
} catch {
  $standbyNote = 'standby list purge was unavailable'
}
@{ examined = $examined; trimmed = $trimmed; skippedProtected = $skippedProtected; skippedDenied = $skippedDenied; standbyPurged = $standbyPurged; standbyNote = $standbyNote } | ConvertTo-Json -Compress
`;

function runWindowsTrim(): Promise<Omit<MachineTrimReport, "before" | "after">> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_TRIM_SCRIPT],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `machine memory trim exited ${code ?? "null"}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim()) as Omit<MachineTrimReport, "before" | "after">;
        resolve(parsed);
      } catch (err) {
        reject(err instanceof Error ? err : new Error("machine memory trim returned invalid output"));
      }
    });
  });
}

/**
 * Releases reclaimable memory on this machine.
 * Critical Windows processes are left alone, and no process is terminated.
 * Working sets are emptied only when the current user can open that process.
 */
export async function trimMachineMemory(): Promise<MachineTrimReport> {
  const before = readMachineMemory();
  if (process.platform !== "win32") {
    return {
      before,
      after: readMachineMemory(),
      examined: 0,
      trimmed: 0,
      skippedProtected: 0,
      skippedDenied: 0,
      standbyPurged: false,
      standbyNote: "machine trim is available on Windows",
    };
  }
  const detail = await runWindowsTrim();
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { before, after: readMachineMemory(), ...detail };
}
