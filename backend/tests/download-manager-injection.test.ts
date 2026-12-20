import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DownloadManager } from "../src/core/download/download-manager.js";
import { HttpClient } from "../src/infrastructure/http/http-client.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
const managers: DownloadManager[] = [];

afterEach(() => {
  for (const manager of managers.splice(0)) manager.shutdown();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("DownloadManager injected HttpClient", () => {
  it("downloads through the injected client instead of creating its own", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dl-inject-"));
    dirs.push(dir);
    const config = makeConfig({ dataDir: dir, downloadsDir: dir });
    config.env = { ...config.env, DOWNLOAD_CONCURRENCY: 1, HTTP_TIMEOUT_MS: 5000 };

    const payload = Buffer.from(JSON.stringify({ hello: "injected" }));
    const openStream = vi.fn(async (_url: string, _opts?: { rangeStart?: number }) => ({
      status: 200,
      acceptsRanges: true,
      stream: Readable.from(payload),
      contentLength: payload.length,
    }));
    const stubHttp = { openStream } as unknown as HttpClient;
    const realOpenStream = vi.spyOn(HttpClient.prototype, "openStream");

    const manager = new DownloadManager(config, stubHttp, makeLogger());
    managers.push(manager);
    const dest = path.join(dir, "file.bin");
    const result = await manager.enqueue({
      urls: ["http://mirror.test/file.bin"],
      dest,
      kind: "other",
      size: payload.length,
    }).outcome;

    expect(result.status).toBe("completed");
    expect(openStream).toHaveBeenCalledTimes(1);
    expect(openStream.mock.calls[0]?.[0]).toBe("http://mirror.test/file.bin");
    expect(fs.readFileSync(dest)).toEqual(payload);
    // The real client was never asked to open a stream.
    expect(realOpenStream).not.toHaveBeenCalled();
    realOpenStream.mockRestore();
  });

  it("surfaces failures from the injected client as a failed outcome", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dl-inject-fail-"));
    dirs.push(dir);
    const config = makeConfig({ dataDir: dir, downloadsDir: dir });
    config.env = { ...config.env, DOWNLOAD_CONCURRENCY: 1, HTTP_TIMEOUT_MS: 5000 };

    const openStream = vi.fn(async () => {
      throw new Error("injected client failure");
    });
    const stubHttp = { openStream } as unknown as HttpClient;
    const manager = new DownloadManager(config, stubHttp, makeLogger());
    managers.push(manager);
    const dest = path.join(dir, "missing.bin");
    const result = await manager.enqueue({
      urls: ["http://mirror.test/missing.bin"],
      dest,
      kind: "other",
    }).outcome;

    expect(result.status).toBe("failed");
    expect(openStream).toHaveBeenCalled();
    expect(result.snapshot.error).toContain("injected client failure");
  }, 15000);
});
