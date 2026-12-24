import { describe, expect, it } from "vitest";
import { launchSecrets, redactLaunchArgs, redactProcessLine } from "../src/core/process/log-redaction.js";
import { buildLaunchProfile } from "../src/core/launch/launch-profile.js";

describe("process log redaction", () => {
  it("masks launch tokens and common credential fields without hiding offline zeroes", () => {
    const secrets = launchSecrets(["--accessToken", "private-token-123", "--authSession=token:private-token-123:uuid", "--other", "0"]);
    const input = 'Error private-token-123 accessToken=other-secret password="hello" code 0';
    const output = redactProcessLine(input, secrets);
    expect(output).not.toContain("private-token-123");
    expect(output).not.toContain("other-secret");
    expect(output).not.toContain("hello");
    expect(output).toContain("code 0");
  });
  it("masks common JSON credential fields", () => {
    const output = redactProcessLine('Error {"accessToken":"secret-value","password":"hidden"}', []);
    expect(output).not.toContain("secret-value");
    expect(output).not.toContain("hidden");
  });
  it("handles split and inline credential arguments", () => {
    expect(redactProcessLine('bad --clientToken abcdef --accessToken=123456', [])).toBe('bad --clientToken [REDACTED] --accessToken=[REDACTED]');
  });

  it("redacts split argv tokens without shifting argument positions", () => {
    const args = [
      "--username", "player",
      "--accessToken", "secret-access-token",
      "--clientToken=secret-client-token",
      "--authSession", "token:session-token:uuid",
      "--version", "1.20.1",
    ];
    const redacted = redactLaunchArgs(args);
    expect(redacted).toEqual([
      "--username", "player",
      "--accessToken", "[REDACTED]",
      "--clientToken=[REDACTED]",
      "--authSession", "[REDACTED]",
      "--version", "1.20.1",
    ]);
    expect(redacted.join(" ")).not.toMatch(/secret-access-token|secret-client-token|session-token/);
  });

  it("redacts launch profile args and environment values", () => {
    const profile = buildLaunchProfile({
      javaPath: "C:/java/bin/java.exe",
      cwd: "C:/game",
      env: { ACCESS_TOKEN: "secret-access-token", GAME_DIR: "C:/game" },
      args: [],
      mainClass: "net.minecraft.Main",
      jvmArgs: ["-Xmx1G"],
      gameArgs: [
        "--accessToken", "secret-access-token",
        "--authSession=token:session-secret:uuid",
      ],
      minecraftVersion: "1.20.1",
      loaderType: "vanilla",
      javaMajor: 21,
      classpathEntryCount: 1,
    });
    expect(profile.gameArgs).toEqual(["--accessToken", "[REDACTED]", "--authSession=[REDACTED]"]);
    expect(profile.environment).toEqual({ ACCESS_TOKEN: "[REDACTED]", GAME_DIR: "C:/game" });
    expect(profile.fullCommand.join(" ")).not.toMatch(/secret-access-token|session-secret/);
  });
});
