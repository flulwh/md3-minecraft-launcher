import { describe, expect, it } from "vitest";
import { launchSecrets, redactProcessLine } from "../src/core/process/log-redaction.js";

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
});
