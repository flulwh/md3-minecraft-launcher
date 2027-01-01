const fs = require("node:fs");
const path = require("node:path");

/** electron-builder drops node_modules from extraResources; copy the staged backend runtime back in. */
exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "..", "pack", "backend", "node_modules");
  const to = path.join(context.appOutDir, "resources", "backend", "node_modules");
  if (!fs.existsSync(from)) throw new Error(`缺少后端依赖：${from}`);
  fs.cpSync(from, to, { recursive: true });
};
