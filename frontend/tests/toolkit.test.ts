import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  analyzeCrashLog,
  buildJvmArgs,
  offlineUuid,
  parseMinecraftColors,
  parseServerAddress,
  recommendMemory,
  redactLog,
  scanModConflicts,
} from "../src/lib/toolkit";

const mod = (fileName: string, enabled = true) => ({ fileName, size: 1024, mtimeMs: 0, enabled });

describe("server address parsing", () => {
  it("defaults to 25565 and flags likely SRV records", () => {
    const parsed = parseServerAddress("play.example.com");
    expect(parsed).toMatchObject({ host: "play.example.com", port: 25565, likelySrv: true, isIp: false });
  });

  it("accepts explicit ports and rejects invalid ones", () => {
    expect(parseServerAddress("mc.example.net:25566")).toMatchObject({ host: "mc.example.net", port: 25566 });
    expect(parseServerAddress("mc.example.net:99999")).toEqual({ error: "端口应为 1–65535" });
  });

  it("handles bracketed IPv6 and local addresses", () => {
    expect(parseServerAddress("[::1]:25566")).toMatchObject({ host: "::1", port: 25566, isLocal: true, isIp: true });
  });
});

describe("JVM helpers", () => {
  it("builds deduplicated arguments instead of repeating GC flags", () => {
    const args = buildJvmArgs({
      minMb: 1024,
      maxMb: 4096,
      garbageCollector: "g1",
      extraArgs: ["-XX:MaxGCPauseMillis=200", "-XX:MaxGCPauseMillis=200"],
    });
    expect(args).toEqual([
      "-Xms1024M",
      "-Xmx4096M",
      "-XX:+UseG1GC",
      "-XX:+ParallelRefProcEnabled",
      "-XX:MaxGCPauseMillis=200",
    ]);
  });

  it("raises the recommendation with mods and shaders", () => {
    const light = recommendMemory({ minecraftVersion: "1.21.4", modCount: 0, hasShaders: false });
    const heavy = recommendMemory({ minecraftVersion: "1.21.4", modCount: 220, hasShaders: true, heavy: true });
    expect(heavy.maxMb).toBeGreaterThan(light.maxMb);
    expect(heavy.label).toBe("超大型整合包");
  });
});

describe("offline UUID", () => {
  it("matches Java's nameUUIDFromBytes algorithm", () => {
    const bytes = createHash("md5").update("OfflinePlayer:Steve", "utf8").digest();
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x30;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    const expected = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    expect(offlineUuid("Steve")).toBe(expected);
    expect(offlineUuid(" Steve ")).toBe(expected);
  });
});

describe("diagnostics", () => {
  it("classifies out-of-memory and mixin crashes", () => {
    const findings = analyzeCrashLog("java.lang.OutOfMemoryError: Java heap space\nMixin apply failed: mixin.injection");
    expect(findings.map((finding) => finding.id)).toEqual(expect.arrayContaining(["oom", "mixin"]));
    expect(findings[0]?.severity).toBe("fatal");
  });

  it("returns an informative fallback for unknown logs", () => {
    expect(analyzeCrashLog("nothing useful here")[0]?.id).toBe("unknown");
  });

  it("redacts tokens, emails, UUIDs and IPs", () => {
    const result = redactLog("accessToken=abcdef123456 alice@example.com 550e8400-e29b-41d4-a716-446655440000 192.168.1.20");
    expect(result.text).not.toContain("abcdef123456");
    expect(result.text).not.toContain("alice@example.com");
    expect(result.text).toContain("[uuid]");
    expect(result.text).toContain("[ip]");
  });

  it("parses Minecraft colour and style codes", () => {
    const segments = parseMinecraftColors("&aHello &lBold &rReset");
    expect(segments.map((segment) => segment.text)).toEqual(["Hello ", "Bold ", "Reset"]);
    expect(segments[1]).toMatchObject({ bold: true });
  });
});

describe("mod conflict scanner", () => {
  it("groups duplicate versions and known OptiFine/Iris conflicts", () => {
    const conflicts = scanModConflicts([
      mod("sodium-fabric-0.6.9.jar"),
      mod("sodium-fabric-0.5.8.jar.disabled", false),
      mod("optifine-1.21.4.jar"),
      mod("iris-fabric-1.8.8.jar"),
    ]);
    expect(conflicts.some((conflict) => conflict.kind === "version")).toBe(true);
    expect(conflicts.filter((conflict) => conflict.kind === "known").length).toBeGreaterThan(0);
  });
});
