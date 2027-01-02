import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import type AdmZip from "adm-zip";
import { AppError } from "../../errors/index.js";
import { activeProxy } from "../../infrastructure/http/proxy.js";
import { assertInside } from "../../utils/paths.js";
import { mavenArtifactPath, parseMavenName } from "../libraries/maven.js";
import { raiseProcessPriority } from "../process/process-priority.js";

interface Processor {
  jar?: string;
  classpath?: string[];
  args?: string[];
  sides?: string[];
  outputs?: Record<string, string>;
}

interface InstallProfile {
  processors?: Processor[];
  data?: Record<string, { client?: string }>;
  libraries?: Array<{ name?: string; downloads?: { artifact?: { url?: string } } }>;
  install?: { path?: string; filePath?: string };
}

export interface ProcessorContext {
  installerJar: string;
  profile: unknown;
  librariesDir: string;
  workDir: string;
  minecraftVersion: string;
  ensureClientJar: () => Promise<string>;
  /** Fetches Mojang's client mappings through the launcher's downloader. */
  downloadClientMappings?: (dest: string) => Promise<boolean>;
  pickJava: () => Promise<string>;
  download: (url: string, dest: string) => Promise<void>;
  defaultMaven: string;
  timeoutMs: number;
}

function libraryPath(librariesDir: string, coord: string): string {
  const parsed = parseMavenName(coord);
  if (!parsed) throw new AppError("LOADER_INSTALL_FAILED", `Invalid maven coordinate '${coord}'`);
  const file = path.join(librariesDir, mavenArtifactPath(parsed));
  assertInside(librariesDir, file);
  return file;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const openZip = (file: string): AdmZip => new (require("adm-zip") as typeof AdmZip)(file);

function writeEntry(zip: AdmZip, entry: string, dest: string): boolean {
  const found = zip.getEntry(entry.replace(/^\/+/, ""));
  if (!found || found.isDirectory) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, found.getData());
  return true;
}

/** Resolves `[maven:coord]`, `'literal'` and `{KEY}` placeholders in processor args. */
export function resolveProcessorArg(arg: string, vars: Record<string, string>, librariesDir: string): string {
  if (arg.startsWith("[") && arg.endsWith("]")) return libraryPath(librariesDir, arg.slice(1, -1));
  if (arg.length >= 2 && arg.startsWith("'") && arg.endsWith("'")) return arg.slice(1, -1);
  return arg.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, key: string) => vars[key] ?? whole);
}

function mainClassOf(jar: string): string {
  const manifest = openZip(jar).readAsText("META-INF/MANIFEST.MF").replace(/\r?\n /g, "");
  const match = /^Main-Class:\s*(.+)$/m.exec(manifest);
  if (!match?.[1]) throw new AppError("LOADER_INSTALL_FAILED", `Processor ${path.basename(jar)} has no Main-Class`);
  return match[1].trim();
}

function sha1Of(file: string): string | null {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

/** Output of a DOWNLOAD_MOJMAPS task that stores the mappings unmodified. */
export function plainMappingsOutput(args: string[]): string | null {
  const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  if (value("--task") !== "DOWNLOAD_MOJMAPS") return null;
  const known = ["--task", "--version", "--side", "--output"];
  if (args.some((a) => a.startsWith("--") && !known.includes(a))) return null;
  return value("--output") ?? null;
}

/** Forwards the launcher's HTTP proxy to installer JVMs. */
export function javaProxyArgs(proxy: string | null): string[] {
  if (!proxy) return [];
  try {
    const url = new URL(proxy);
    if (url.protocol !== "http:" && url.protocol !== "https:") return [];
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    return [`-Dhttp.proxyHost=${host}`, `-Dhttp.proxyPort=${port}`, `-Dhttps.proxyHost=${host}`, `-Dhttps.proxyPort=${port}`];
  } catch {
    return [];
  }
}

/** Picks the informative lines out of a Java tool's output. */
export function summarizeJavaFailure(output: string): string {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("at ") && !/^\.\.\. \d+ more$/.test(l));
  const errors = lines.filter((l) => /exception|error|fail|caused by|missing/i.test(l));
  return (errors.length > 0 ? errors.slice(-4) : lines.slice(-3)).join(" | ").slice(0, 800);
}

function runJava(java: string, tool: string, args: string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(java, args, { timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve();
      const detail = summarizeJavaFailure(`${stdout}\n${stderr}`) || (err.killed ? "timed out" : `exit code ${err.code}`);
      reject(new AppError("LOADER_INSTALL_FAILED", `Loader processor ${tool} failed: ${detail}`));
    });
    raiseProcessPriority(child?.pid);
  });
}

/**
 * Replays the installer's client-side work: extracts bundled libraries and
 * runs every client processor in order with its declared arguments.
 */
export async function runInstallerProcessors(ctx: ProcessorContext): Promise<void> {
  const profile = (ctx.profile ?? {}) as InstallProfile;
  const zip = openZip(ctx.installerJar);

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory || !entry.entryName.startsWith("maven/")) continue;
    const dest = path.join(ctx.librariesDir, entry.entryName.slice("maven/".length));
    assertInside(ctx.librariesDir, dest);
    if (!fs.existsSync(dest)) writeEntry(zip, entry.entryName, dest);
  }
  if (profile.install?.path && profile.install.filePath) {
    const dest = libraryPath(ctx.librariesDir, profile.install.path);
    if (!fs.existsSync(dest)) writeEntry(zip, profile.install.filePath, dest);
  }

  const processors = (profile.processors ?? []).filter((p) => !p.sides || p.sides.includes("client"));
  if (processors.length === 0) return;

  const java = await ctx.pickJava();
  const urls = new Map<string, string>();
  for (const lib of profile.libraries ?? []) {
    const url = lib.downloads?.artifact?.url;
    if (lib.name && url) urls.set(lib.name, url);
  }
  const ensureLibrary = async (coord: string): Promise<string> => {
    const dest = libraryPath(ctx.librariesDir, coord);
    if (!fs.existsSync(dest)) {
      const rel = mavenArtifactPath(parseMavenName(coord)!);
      await ctx.download(urls.get(coord) ?? `${ctx.defaultMaven}${rel}`, dest);
    }
    return dest;
  };

  // Processors address outputs as {ROOT}/libraries/.
  const root = path.join(ctx.workDir, "root");
  const rootLibraries = path.join(root, "libraries");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(ctx.librariesDir, { recursive: true });
  fs.symlinkSync(path.resolve(ctx.librariesDir), rootLibraries, "junction");

  try {
    const vars: Record<string, string> = {
      SIDE: "client",
      MINECRAFT_JAR: await ctx.ensureClientJar(),
      MINECRAFT_VERSION: ctx.minecraftVersion,
      ROOT: root,
      INSTALLER: ctx.installerJar,
      LIBRARY_DIR: ctx.librariesDir,
    };
    for (const [key, entry] of Object.entries(profile.data ?? {})) {
      const value = entry?.client;
      if (typeof value !== "string") continue;
      if (value.startsWith("/")) {
        const dest = path.join(ctx.workDir, "data", value);
        assertInside(ctx.workDir, dest);
        if (!writeEntry(zip, value, dest)) throw new AppError("LOADER_INSTALL_FAILED", `Installer is missing ${value}`);
        vars[key] = dest;
      } else {
        vars[key] = resolveProcessorArg(value, vars, ctx.librariesDir);
      }
    }

    for (const processor of processors) {
      if (!processor.jar) continue;
      const declared = processor.args ?? [];
      const outputs = Object.entries(processor.outputs ?? {});
      if (outputs.length > 0 && outputs.every(([file, sha]) =>
        sha1Of(resolveProcessorArg(file, vars, ctx.librariesDir)) === resolveProcessorArg(sha, vars, ctx.librariesDir).toLowerCase())) {
        continue;
      }
      const mappingsOut = plainMappingsOutput(declared);
      if (mappingsOut && ctx.downloadClientMappings) {
        const dest = resolveProcessorArg(mappingsOut, vars, ctx.librariesDir);
        assertInside(ctx.librariesDir, dest);
        if (await ctx.downloadClientMappings(dest)) continue;
      }
      const classpath: string[] = [];
      for (const coord of [processor.jar, ...(processor.classpath ?? [])]) classpath.push(await ensureLibrary(coord));
      // Literal coordinates in args are inputs such as mcp_config.
      for (const arg of processor.args ?? []) {
        const literal = /^\[(.+)\]$/.exec(arg)?.[1];
        if (literal && urls.has(literal)) await ensureLibrary(literal);
      }
      const args = (processor.args ?? []).map((arg) => resolveProcessorArg(arg, vars, ctx.librariesDir));
      for (const arg of args) {
        if (arg.startsWith(ctx.librariesDir + path.sep)) fs.mkdirSync(path.dirname(arg), { recursive: true });
      }
      await runJava(java, processor.jar, [...javaProxyArgs(activeProxy()), "-cp", classpath.join(path.delimiter), mainClassOf(classpath[0]!), ...args], ctx.timeoutMs);
    }
  } finally {
    fs.unlinkSync(rootLibraries);
  }
}
