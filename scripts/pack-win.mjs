/**
 * Windows desktop pack:
 * 1. build backend + launcher
 * 2. stage a production backend next to the Electron app
 * 3. emit an unpacked launcher
 * 4. emit one NSIS installer exe
 *
 * Output: release/flu-<version>-setup.exe
 * Opening the exe starts installation. No zip step.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const frontend = path.join(root, "frontend");
const backend = path.join(root, "backend");
const installer = path.join(root, "installer");
const release = path.join(root, "release");
const stageBackend = path.join(frontend, "pack", "backend");
const unpacked = path.join(release, "win-unpacked");
const payload = path.join(installer, "payload");
const version = JSON.parse(fs.readFileSync(path.join(frontend, "package.json"), "utf8")).version;

function run(command, args, cwd, env = {}) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? "null"})`);
  }
}

function hasModules(dir) {
  return fs.existsSync(path.join(dir, "node_modules"));
}

function rimraf(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

/** Drop install-time tooling that the packaged API never loads. */
function pruneBackendModules(modulesDir) {
  const drop = [
    ".bin",
    ".cache",
    "prisma",
    "typescript",
    "vite",
    "vitest",
    "esbuild",
    "@esbuild",
    "rollup",
    "@rollup",
    "rolldown",
    "@rolldown",
    "@oxc-project",
    "lightningcss",
    "lightningcss-win32-x64-msvc",
    "@vitest",
    "effect",
    "fast-check",
    "@types",
    "jiti",
    "tsx",
    "chai",
    "pino-pretty",
    "zod/src",
    "pino/test",
    "fastify/test",
  ];
  for (const name of drop) rimraf(path.join(modulesDir, name));
  const prismaScope = path.join(modulesDir, "@prisma");
  if (fs.existsSync(prismaScope)) {
    for (const name of fs.readdirSync(prismaScope)) {
      if (name !== "client") rimraf(path.join(prismaScope, name));
    }
  }
  const runtimeDir = path.join(modulesDir, "@prisma", "client", "runtime");
  if (fs.existsSync(runtimeDir)) {
    for (const name of fs.readdirSync(runtimeDir)) {
      if (/cockroachdb|mysql|postgresql|sqlserver|react-native|edge/i.test(name)) {
        fs.rmSync(path.join(runtimeDir, name), { force: true });
      }
    }
  }
  const generated = path.join(modulesDir, ".prisma", "client");
  if (fs.existsSync(generated)) {
    for (const name of ["query_engine_bg.js", "query_engine_bg.wasm", "wasm.js", "wasm.d.ts", "index-browser.js", "edge.js", "edge.d.ts"]) {
      fs.rmSync(path.join(generated, name), { force: true });
    }
  }
  for (const file of walkFiles(modulesDir)) {
    if (/\.wasm-base64\.(js|mjs)$/i.test(file) || /query_engine_bg|query_compiler_bg/i.test(file)) {
      fs.rmSync(file, { force: true });
    }
  }
  const engines = path.join(modulesDir, "@prisma", "engines");
  if (fs.existsSync(engines)) {
    const cache = path.join(engines, "node_modules");
    if (fs.existsSync(cache)) rimraf(cache);
  }
  for (const file of walkFiles(modulesDir)) {
    if (/\.(map|md|markdown|d\.[cm]?ts)$/i.test(file) || /(?:^|[\\/])(?:README|CHANGELOG|LICENSE)(?:\.|$)/i.test(file)) {
      fs.rmSync(file, { force: true });
    }
  }
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function writeIcon() {
  const iconDir = path.join(installer, "build");
  fs.mkdirSync(iconDir, { recursive: true });
  const png = path.join(iconDir, "icon.png");
  if (fs.existsSync(png)) return png;
  const script = `
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::FromArgb(255, 27, 33, 28))
$brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 215, 240, 184))
$g.FillRectangle($brush, 72, 56, 36, 144)
$g.FillRectangle($brush, 72, 56, 112, 36)
$g.FillRectangle($brush, 72, 112, 84, 32)
$g.FillRectangle($brush, 156, 156, 36, 36)
$bmp.Save(${JSON.stringify(png)}, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
`;
  const drawn = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" });
  if (drawn.status !== 0 || !fs.existsSync(png)) {
    throw new Error(drawn.stderr || "无法生成安装图标");
  }
  fs.copyFileSync(png, path.join(frontend, "build-icon.png"));
  return png;
}

async function main() {
  if (process.platform !== "win32") throw new Error("只支持 Windows 打包");
  writeIcon();

  if (!hasModules(backend)) run("npm", ["install"], backend);
  run("npx", ["prisma", "generate"], backend);
  run("npm", ["run", "build"], backend);

  run("npm", ["install"], frontend);
  run("npm", ["run", "build"], frontend);

  rimraf(stageBackend);
  fs.mkdirSync(stageBackend, { recursive: true });
  copyDir(path.join(backend, "dist"), path.join(stageBackend, "dist"));
  copyDir(path.join(backend, "prisma"), path.join(stageBackend, "prisma"));
  copyDir(path.join(backend, "config"), path.join(stageBackend, "config"));
  fs.copyFileSync(path.join(backend, "package.json"), path.join(stageBackend, "package.json"));
  run("npm", ["install", "--omit=dev"], stageBackend);
  run("npm", ["install", "prisma@6.19.3", "--no-save"], stageBackend);
  run("npx", ["prisma", "generate"], stageBackend);
  pruneBackendModules(path.join(stageBackend, "node_modules"));
  rimraf(path.join(stageBackend, "dist"));
  copyDir(path.join(backend, "dist"), path.join(stageBackend, "dist"));
  // Drop source maps and declaration leftovers from the staged runtime.
  for (const file of fs.readdirSync(path.join(stageBackend, "dist"), { recursive: true })) {
    const full = path.join(stageBackend, "dist", String(file));
    if (full.endsWith(".map")) fs.rmSync(full, { force: true });
  }

  rimraf(unpacked);
  rimraf(path.join(release, `flu-${version}-setup.exe`));
  rimraf(path.join(release, `flu-${version}-setup.exe.blockmap`));
  rimraf(path.join(release, `flu-${version}-setup.zip`));
  run("npx", ["electron-builder", "--win", "nsis", "--x64"], frontend, {
    CSC_IDENTITY_AUTO_DISCOVERY: "false",
  });

  const setup = path.join(release, `flu-${version}-setup.exe`);
  if (!fs.existsSync(setup)) throw new Error(`安装包未生成：${setup}`);
  const size = fs.statSync(setup).size;
  if (size >= 100 * 1024 * 1024) throw new Error(`安装包仍有 ${size} 字节，超过 100MB`);
  console.log(`\nPACK_OK ${setup}`);
  console.log(`PACK_SIZE ${size}`);
}

/** tar zip uses ./ paths and data descriptors, which Windows Explorer shows as an empty archive. */
function zipForWindowsExplorer(sourceDir, zipPath) {
  fs.rmSync(zipPath, { force: true });
  const script = [
    "Add-Type -AssemblyName System.IO.Compression.FileSystem",
    `[System.IO.Compression.ZipFile]::CreateFromDirectory(${JSON.stringify(sourceDir)}, ${JSON.stringify(zipPath)}, [System.IO.Compression.CompressionLevel]::Optimal, $false)`,
  ].join("; ");
  const packed = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { stdio: "inherit" });
  if (packed.status !== 0 || !fs.existsSync(zipPath)) throw new Error(`安装包未生成：${zipPath}`);
}

function assertWindowsExplorerSeesSetup(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("安装包不是有效的 zip");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error("安装包目录损坏");
    const flags = buf.readUInt16LE(off + 8);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    if (name.startsWith("./") || name.startsWith(".\\") || (flags & 0x8) !== 0) {
      throw new Error(`安装包格式不能被资源管理器打开：${name}`);
    }
    names.push(name);
    off += 46 + nameLen + extraLen + commentLen;
  }
  if (!names.includes("flu Setup.exe")) throw new Error("安装包里没有 flu Setup.exe");
  console.log(`zip_entries=${names.length}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
