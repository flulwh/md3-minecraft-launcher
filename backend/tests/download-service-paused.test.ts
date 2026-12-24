import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DownloadPausedError, DownloadService } from "../src/services/download-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function serviceWith(outcomeStatus: "paused" | "completed", extraHttp: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "download-service-paused-"));
  dirs.push(root);
  const enqueue = vi.fn((request: { dest: string }) => ({
    taskId: "task",
    outcome: Promise.resolve({ status: outcomeStatus, snapshot: { dest: request.dest } }),
  }));
  const downloads = { enqueue };
  const assets = { ensureAssets: vi.fn(async () => ({ completed: 0, failed: 0, paused: 0 })) };
  const http = { getJson: vi.fn(async () => ({ download_url: "https://example.test/authlib.jar" })), ...extraHttp };
  const config = makeConfig({
    dataDir: root,
    versionsDir: path.join(root, "versions"),
    librariesDir: path.join(root, "libraries"),
    instancesDir: path.join(root, "instances"),
  });
  const service = new DownloadService(
    config,
    downloads as never,
    assets as never,
    { publish: vi.fn() } as never,
    makeLogger(),
    http as never,
    "auto",
  );
  return { service, enqueue, http, root };
}

describe("DownloadService pause propagation", () => {
  it("returns the paused count from provisioning and stops before later stages", async () => {
    const { service } = serviceWith("paused");
    const root = dirs[dirs.length - 1]!;
    const resolved = {
      id: "1.20.1",
      jarId: "1.20.1",
      downloads: { client: { url: "https://example.test/client.jar", sha1: "a".repeat(40), size: 10 } },
      libraries: [],
      assetIndex: null,
    } as never;
    const result = await service.provision(resolved, {
      nativesDir: path.join(root, "instances", "i", "natives"),
    });
    expect(result.paused).toBe(1);
    expect(result.assetIndex).toBeNull();
  });

  it("throws DownloadPausedError instead of returning an unproduced authlib path", async () => {
    const { service, http } = serviceWith("paused");
    await expect(service.ensureAuthlibInjector()).rejects.toBeInstanceOf(DownloadPausedError);
    expect(http.getJson).toHaveBeenCalledOnce();
  });
});
