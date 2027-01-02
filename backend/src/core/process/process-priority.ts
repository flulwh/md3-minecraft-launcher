import os from "node:os";

/**
 * Best-effort raise of a process to above-normal priority. Never throws.
 * Set LAUNCHER_PRIORITY=normal to opt out.
 */
export function raiseProcessPriority(pid: number | null | undefined): void {
  try {
    if (process.env.LAUNCHER_PRIORITY?.trim().toLowerCase() === "normal") return;
    // A failed spawn has no pid; pid 0 would target the current process.
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return;
    os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
  } catch {
    // Missing permission or an already exited process is not fatal.
  }
}
