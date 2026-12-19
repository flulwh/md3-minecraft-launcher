import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { JavaRuntimeManager } from "../src/core/java/java-runtime-manager.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
function executable(script: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "java-probe-")); dirs.push(dir);
  const file = path.join(dir, "java");
  fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return file;
}
describe.skipIf(process.platform === "win32")("Java probe subprocess behavior", () => {
  it("accepts a successful executable reporting a valid version", async () => {
    const file = executable('echo \'openjdk version "17.0.9"\' >&2; exit 0');
    const manager = new JavaRuntimeManager(makeConfig(), makeLogger());
    await expect(manager.probeExplicitPath(file)).resolves.toMatchObject({ path: file, majorVersion: 17 });
  });
  it("rejects a failing executable even if its output resembles a version", async () => {
    const file = executable('echo \'openjdk version "21.0.1"\' >&2; exit 1');
    const manager = new JavaRuntimeManager(makeConfig(), makeLogger());
    await expect(manager.probeExplicitPath(file)).rejects.toThrow(/not a working Java/);
  });
});
