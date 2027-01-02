import { loadConfig, ensureDirectories } from "./config/env.js";
import { AppContainer } from "./container.js";
import { buildApp } from "./app.js";
import { loadOrCreateApiToken } from "./services/api-token.js";
import { ensureSchema } from "./infrastructure/database/ensure-schema.js";
import { startIdleMemoryTrim } from "./core/memory/memory-trim.js";

async function main(): Promise<void> {
  const config = loadConfig();
  ensureDirectories(config);

  const container = new AppContainer(config);
  await container.db.connect();
  await ensureSchema(container.db.client, config.rootDir, container.logger);

  // Ensure the local API token exists before serving requests. Only the token
  // file location/source is logged — never the token value itself.
  try {
    const apiToken = loadOrCreateApiToken(config);
    container.logger.info(
      { source: apiToken.source, file: apiToken.filePath, created: apiToken.created },
      apiToken.source === "env"
        ? "Local API token loaded from LAUNCHER_API_TOKEN environment variable"
        : `Local API token ${apiToken.created ? "generated" : "loaded"} at ${apiToken.filePath}`,
    );
  } catch (err) {
    container.logger.error({ err }, "failed to prepare local API token file");
    process.exit(1);
  }

  // Repair instance rows stuck in a transient install status by a previous
  // process exit. Install sessions live in memory only, so these rows would
  // otherwise show "安装中" forever despite the files being present.
  try {
    const reconciled = await container.installs.reconcileInterruptedInstalls();
    if (reconciled > 0) container.logger.info({ reconciled }, "repaired interrupted installations");
  } catch (err) {
    container.logger.error({ err }, "failed to reconcile interrupted installations");
  }

  // Rebuild the download queue from tasks interrupted by a prior shutdown/crash.
  try {
    const resumed = await container.resumeDownloads();
    if (resumed > 0) container.logger.info({ resumed }, "download queue restored");
  } catch (err) {
    container.logger.error({ err }, "failed to resume interrupted downloads");
  }

  const app = await buildApp(container);
  const idleTrim = startIdleMemoryTrim(container);
  app.addHook("onRequest", async (req) => {
    const url = req.url.split("?")[0] ?? "";
    if (url === "/api/v1/health" || url === "/api/v1/system/memory" || url === "/api/v1/system/memory/trim") return;
    idleTrim.touch();
  });

  const shutdown = async (signal: string): Promise<void> => {
    container.logger.info({ signal }, "shutting down");
    idleTrim.stop();
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({
      port: config.env.PORT,
      host: config.env.HOST,
    });
    container.logger.info(
      { host: config.env.HOST, port: config.env.PORT },
      `Launcher API ready — http://${config.env.HOST}:${config.env.PORT}/api/v1/health`,
    );
  } catch (err) {
    container.logger.error({ err }, "failed to start server");
    process.exit(1);
  }
}

void main();
