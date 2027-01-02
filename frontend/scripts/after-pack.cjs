const fs = require("node:fs");
const path = require("node:path");

/** electron-builder drops node_modules from extraResources; copy the staged backend runtime back in. */
exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "..", "pack", "backend", "node_modules");
  const to = path.join(context.appOutDir, "resources", "backend", "node_modules");
  if (!fs.existsSync(from)) throw new Error(`缺少后端依赖：${from}`);
  fs.cpSync(from, to, { recursive: true });
  const licenses = path.join(context.appOutDir, "LICENSES.chromium.html");
  if (fs.existsSync(licenses)) fs.rmSync(licenses, { force: true });
  // The launcher UI does not compile shaders. These Chromium helpers are the
  // largest optional binaries left after dependency pruning.
  for (const name of ["dxcompiler.dll", "dxil.dll"]) {
    const file = path.join(context.appOutDir, name);
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
  prunePackedBackend(path.join(context.appOutDir, "resources", "backend", "node_modules"));
};

function prunePackedBackend(modulesDir) {
  if (!fs.existsSync(modulesDir)) return;
  const dropFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else dropFiles.push(full);
    }
  };
  walk(modulesDir);
  for (const file of dropFiles) {
    if (/\.wasm-base64\.(js|mjs)$/i.test(file) || /query_engine_bg|query_compiler_bg/i.test(file)) {
      fs.rmSync(file, { force: true });
    }
  }
  const engines = path.join(modulesDir, "@prisma", "engines");
  if (fs.existsSync(engines)) {
    for (const name of fs.readdirSync(engines)) {
      if (!/windows/i.test(name) && name !== "package.json") {
        fs.rmSync(path.join(engines, name), { recursive: true, force: true });
      }
    }
    const cache = path.join(engines, "node_modules");
    if (fs.existsSync(cache)) fs.rmSync(cache, { recursive: true, force: true });
  }
}
