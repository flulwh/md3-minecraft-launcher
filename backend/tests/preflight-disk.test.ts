import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { PreflightChecker } from "../src/core/preflight/preflight-checker.js";
import { makeLogger } from "./helpers.js";

describe("ReportBuilder.diskSpace", () => {
  it("passes when the volume has enough free space", () => {
    const report = new PreflightChecker(makeLogger()).newReport().diskSpace("Disk", os.tmpdir(), 1).finish();
    const check = report.checks.find((c) => c.name === "Disk")!;
    expect(check.ok).toBe(true);
    expect(check.detail ?? "").toMatch(/^free \d+MB$/);
  });

  it("fails when required free space exceeds the available free space", () => {
    const report = new PreflightChecker(makeLogger()).newReport().diskSpace("Disk", os.tmpdir(), Number.MAX_SAFE_INTEGER / 1024 / 1024).finish();
    const check = report.checks.find((c) => c.name === "Disk")!;
    expect(check.ok).toBe(false);
    expect(check.detail ?? "").toMatch(/free \d+MB < required/);
  });

  it("fails with a readable message for a nonexistent path", () => {
    const missing = path.join(os.tmpdir(), "preflight-missing-volume-xyz");
    const report = new PreflightChecker(makeLogger()).newReport().diskSpace("Disk", missing, 1).finish();
    const check = report.checks.find((c) => c.name === "Disk")!;
    expect(check.ok).toBe(false);
    expect(check.detail ?? "").toMatch(/unable to query free space/);
    expect(fs.existsSync(missing)).toBe(false);
  });
});
