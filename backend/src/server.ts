import { loadConfig, ensureDirectories } from "./config/env.js";
import { AppContainer } from "./container.js";
import { loadOrCreateApiToken } from "./services/api-token.js";
import { ensureSchema } from "./infrastructure/database/ensure-schema.js";
import { startIdleMemoryTrim } from "./core/memory/memory-trim.js";
import { raiseProcessPriority } from "./core/process/process-priority.js";

const POLLING_ROUTES = new Set([
  "/api/v1/health",
  "/api/v1/terracotta/status",
  "/api/v1/system/memory",
  "/api/v1/system/memory/trim",
]);

async function connectDatabase(container: AppContainer, rootDir: string): Promise<void> {
  await container.db.connect();
  await ensureSchema(container.db.client, rootDir, container.logger);
}

async function restoreRuntimeState(container: AppContainer): Promise<void> {
  // Repair instance rows stuck in a transient install status by a previous
  // process exit. Install sessions live in memory only, so these rows would
  // otherwise show "安装中" forever despite the files being present.
  try {
    const reconciled = await container.installs.reconcileInterruptedInstalls();
    if (reconciled > 0) container.logger.info({ reconciled }, "repaired interrupted installations");
  } catch (err) {
    container.logger.error({ err }, "failed to reconcile interrupted installations");
  }

  // Restore the proxy and migrate content before downloads resume or requests
  // are served, and start scheduled backups.
  try {
    await container.toolkit.startBackground();
  } catch (err) {
    container.logger.error({ err }, "failed to start background toolkit tasks");
  }

  // Rebuild the download queue from tasks interrupted by a prior shutdown/crash.
  try {
    const resumed = await container.resumeDownloads();
    if (resumed > 0) container.logger.info({ resumed }, "download queue restored");
  } catch (err) {
    container.logger.error({ err }, "failed to resume interrupted downloads");
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  raiseProcessPriority(process.pid);
  ensureDirectories(config);

  const container = new AppContainer(config);
  const databaseReady = connectDatabase(container, config.rootDir);
  // Observed here so an early failure cannot become an unhandled rejection.
  databaseReady.catch(() => undefined);

  // Load the HTTP layer while the database engine starts.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { buildApp } = require("./app.js") as typeof import("./app.js");
  const { stopTerracotta } = require("./api/routes/terracotta.js") as typeof import("./api/routes/terracotta.js");
  /* eslint-enable @typescript-eslint/no-require-imports */
  await databaseReady;

  // Ensure the local API token exists before serving requests. Only the token
  // file location/source is logged — never the token value itself.
  let token: string;
  try {
    const apiToken = loadOrCreateApiToken(config);
    token = apiToken.token;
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

  // Route registration touches no runtime state, so it overlaps recovery.
  // Nothing is served until both have finished.
  let idleTrim: ReturnType<typeof startIdleMemoryTrim> | null = null;
  const appReady = buildApp(container, token).then(async (built) => {
    built.addHook("onRequest", (req, _reply, done) => {
      const queryIndex = req.url.indexOf("?");
      const url = queryIndex >= 0 ? req.url.slice(0, queryIndex) : req.url;
      if (!POLLING_ROUTES.has(url)) idleTrim?.touch();
      done();
    });
    await built.ready();
    return built;
  });
  appReady.catch(() => undefined);
  await restoreRuntimeState(container);
  const app = await appReady;
  const trim = startIdleMemoryTrim(container);
  idleTrim = trim;

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    container.logger.info({ signal }, "shutting down");
    trim.stop();
    container.toolkit.stopBackground();
    try {
      await stopTerracotta(app).catch(() => undefined);
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  // The desktop host closes our stdin to request exit (Windows has no SIGTERM);
  // the pipe also closes if the host dies. app.close() is skipped on purpose:
  // its download hook would cancel queued tasks that should resume next launch.
  if (process.env.LAUNCHER_HOST_STDIN === "1") {
    const hostGone = (): void => {
      if (shuttingDown) return;
      shuttingDown = true;
      container.logger.info("desktop host requested shutdown");
      setTimeout(() => process.exit(0), 4000).unref();
      void stopTerracotta(app).catch(() => undefined).finally(() => process.exit(0));
    };
    process.stdin.once("end", hostGone);
    process.stdin.once("close", hostGone);
    process.stdin.once("error", hostGone);
    process.stdin.resume();
  }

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
