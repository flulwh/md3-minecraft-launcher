import fs from "node:fs";
import path from "node:path";
import { shortcutFileName } from "./shell-links";

/** Exact bytes written by older builds: no CRLF, no extra keys, a cuid instance id. */
const LEGACY = /^\[InternetShortcut\]\nURL=([A-Za-z]:\\[^\r\n#<>"|?*]*\\([^\\\r\n]+))#\/instances\/(c[a-z0-9]{24})\n$/;
const MAX_BYTES = 2048;

export interface ShortcutWriter {
  write(file: string, instanceId: string): boolean;
  /** Instance id an existing shortcut opens, or null when it is not ours. */
  read(file: string): string | null;
}

export function parseLegacyShortcut(content: string, exeName: string): string | null {
  const match = LEGACY.exec(content);
  if (!match || match[0] !== content) return null;
  return match[2]!.toLowerCase() === exeName.toLowerCase() ? match[3]! : null;
}

function isFile(file: string): boolean {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function exists(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

function convert(dir: string, name: string, id: string, writer: ShortcutWriter): boolean {
  const base = shortcutFileName(name.slice(0, -4)).slice(0, -4);
  for (let n = 1; n <= 20; n++) {
    const target = path.join(dir, n === 1 ? `${base}.lnk` : `${base} (${n}).lnk`);
    if (exists(target)) {
      // Left by an interrupted earlier run; anything else keeps its name.
      if (isFile(target) && writer.read(target) === id) return true;
      continue;
    }
    let ok = false;
    try {
      ok = writer.write(target, id) && isFile(target) && writer.read(target) === id;
    } catch {
      ok = false;
    }
    if (!ok) fs.rmSync(target, { force: true });
    return ok;
  }
  return false;
}

/** Replaces legacy instance `.url` shortcuts in `dir` with `.lnk` ones. Returns the number converted. */
export function migrateLegacyShortcuts(dir: string, exeName: string, writer: ShortcutWriter): number {
  let converted = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".url")) continue;
    const file = path.join(dir, entry.name);
    try {
      if (fs.lstatSync(file).size > MAX_BYTES) continue;
      const id = parseLegacyShortcut(fs.readFileSync(file, "utf8"), exeName);
      if (!id || !convert(dir, entry.name, id, writer)) continue;
      fs.unlinkSync(file);
      converted++;
    } catch {
      // Leave this shortcut for the next start.
    }
  }
  return converted;
}
