const fs = require("node:fs");
const path = require("node:path");

/** Keep the launcher backend dependencies inside the installer payload. */
exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "..", "payload", "resources", "backend", "node_modules");
  const to = path.join(context.appOutDir, "resources", "payload", "resources", "backend", "node_modules");
  if (!fs.existsSync(from)) throw new Error(`安装载荷缺少后端依赖：${from}`);
  fs.cpSync(from, to, { recursive: true });
};
