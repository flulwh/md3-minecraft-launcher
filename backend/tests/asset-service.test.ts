import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetService, type AssetIndexContent } from "../src/core/assets/asset-service.js";
import type { HttpClient } from "../src/infrastructure/http/http-client.js";
import type { DownloadManager } from "../src/core/download/download-manager.js";
import { makeConfig, makeLogger } from "./helpers.js";

const tmpRoots: string[] = [];

function sha1(body: string): string {
  return createHash("sha1").update(body).digest("hex");
}

function newHarness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "asset-test-"));
  tmpRoots.push(root);
  const config = makeConfig({
    assetsDir: root,
    assetObjectsDir: path.join(root, "objects"),
    assetIndexesDir: path.join(root, "indexes"),
  });
  // materializeVirtual / deepVerifyAndPrune never touch http or downloads.
  const service = new AssetService(
    config,
    {} as unknown as HttpClient,
    {} as unknown as DownloadManager,
    makeLogger(),
  );
  const putObject = (body: string): { hash: string; size: number } => {
    const hash = sha1(body);
    const file = service.objectPath(hash);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    return { hash, size: Buffer.byteLength(body) };
  };
  return { service, root, putObject };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const r of tmpRoots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

describe("AssetService virtual layout", () => {
  it("hard-links objects into the legacy layout instead of copying", async () => {
    const h = newHarness();
    const obj = h.putObject("hello-asset");
    const index: AssetIndexContent = { objects: { "sounds/a.ogg": obj }, virtual: true };

    await h.service.materializeVirtual(index, "legacy");

    const target = path.join(h.service.virtualDirFor("legacy"), "sounds/a.ogg");
    const src = fs.statSync(h.service.objectPath(obj.hash));
    const dst = fs.statSync(target);
    expect(dst.ino).toBe(src.ino);
    expect(dst.dev).toBe(src.dev);
    expect(src.nlink).toBeGreaterThanOrEqual(2);
    expect(fs.readFileSync(target, "utf8")).toBe("hello-asset");
  });

  it("re-materializing keeps existing links and replaces stale copies", async () => {
    const h = newHarness();
    const obj = h.putObject("hello-asset");
    const index: AssetIndexContent = { objects: { "a.ogg": obj }, virtual: true };
    await h.service.materializeVirtual(index, "legacy");
    const target = path.join(h.service.virtualDirFor("legacy"), "a.ogg");

    // Same size but different bytes: a stale copy must be replaced by a link.
    fs.rmSync(target);
    fs.writeFileSync(target, "HELLO-ASSET");
    await h.service.materializeVirtual(index, "legacy");
    expect(fs.statSync(target).ino).toBe(fs.statSync(h.service.objectPath(obj.hash)).ino);
    expect(fs.readFileSync(target, "utf8")).toBe("hello-asset");

    // Wrong size: also replaced.
    fs.rmSync(target);
    fs.writeFileSync(target, "short");
    await h.service.materializeVirtual(index, "legacy");
    expect(fs.readFileSync(target, "utf8")).toBe("hello-asset");

    // Already a valid link: untouched (same inode, still correct).
    const ino = fs.statSync(target).ino;
    await h.service.materializeVirtual(index, "legacy");
    expect(fs.statSync(target).ino).toBe(ino);
  });

  it("falls back to copying when hard links are unavailable", async () => {
    const h = newHarness();
    const obj = h.putObject("copy-me");
    const index: AssetIndexContent = { objects: { "b.ogg": obj }, virtual: true };
    vi.spyOn(fs, "linkSync").mockImplementation(() => {
      throw Object.assign(new Error("EXDEV: cross-device link not permitted"), { code: "EXDEV" });
    });

    await h.service.materializeVirtual(index, "legacy");

    const target = path.join(h.service.virtualDirFor("legacy"), "b.ogg");
    expect(fs.readFileSync(target, "utf8")).toBe("copy-me");
    expect(fs.statSync(target).ino).not.toBe(fs.statSync(h.service.objectPath(obj.hash)).ino);
  });
});

describe("AssetService deep verify", () => {
  it("prunes corrupt objects, keeps valid ones, and deduplicates shared hashes", async () => {
    const h = newHarness();
    const good = h.putObject("good-object");
    const bad = h.putObject("bad-object!");
    // Corrupt the second object in place (same size, wrong bytes).
    fs.writeFileSync(h.service.objectPath(bad.hash), "BAD-OBJECT!");
    const index: AssetIndexContent = {
      objects: {
        "one.ogg": good,
        "two.ogg": good, // shared hash: must only be verified/pruned once
        "three.ogg": bad,
        "missing.ogg": { hash: sha1("not-downloaded"), size: 14 },
      },
    };

    const removed = await h.service.deepVerifyAndPrune(index);

    expect(removed).toBe(1);
    expect(fs.existsSync(h.service.objectPath(good.hash))).toBe(true);
    expect(fs.existsSync(h.service.objectPath(bad.hash))).toBe(false);
  });

  it("prunes objects whose size does not match the index", async () => {
    const h = newHarness();
    const obj = h.putObject("size-check");
    fs.writeFileSync(h.service.objectPath(obj.hash), "size-check-LONGER");
    const removed = await h.service.deepVerifyAndPrune({ objects: { "x.ogg": obj } });
    expect(removed).toBe(1);
    expect(fs.existsSync(h.service.objectPath(obj.hash))).toBe(false);
  });
});
