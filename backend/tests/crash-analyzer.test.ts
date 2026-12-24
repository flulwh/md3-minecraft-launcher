import { describe, expect, it } from "vitest";
import {
  analyzeCrash,
  describeExitCode,
  renderCrashReport,
} from "../src/core/process/crash-analyzer.js";

const base = {
  loader: "forge",
  minecraftVersion: "26.2",
  javaMajor: 17,
};

describe("crash-analyzer", () => {
  it("classifies an OutOfMemoryError as OOM and auto-fixable", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: [
        "[14:00:00] [Client thread/INFO]: Loading",
        "[14:00:01] [Client thread/ERROR]: java.lang.OutOfMemoryError: Java heap space",
      ],
    });
    expect(diag.headline.category).toBe("oom");
    expect(diag.headline.autoFixable).toBe(true);
    expect(diag.headline.suggestedFix).toMatch(/内存/);
  });

  it("classifies an unrecognized VM option as invalid_jvm_argument", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: [
        "Unrecognized VM option 'UseCompactObjectHeaders'",
        "Error: Could not create the Java Virtual Machine.",
      ],
    });
    expect(diag.headline.category).toBe("invalid_jvm_argument");
    expect(diag.headline.autoFixable).toBe(true);
  });

  it("does not infer OOM from exit 137 without supporting evidence", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 137,
      signal: null,
      logTail: ["[14:00:00] [Client thread/INFO]: init"],
    });
    expect(diag.headline.category).toBe("unknown");
    expect(diag.exitCode.described).toMatch(/137/);
  });

  it("falls back to unknown when no pattern matches", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: ["[14:00:00] [Client thread/INFO]: some unrelated line"],
    });
    expect(diag.headline.category).toBe("unknown");
    expect(diag.findings.length).toBeGreaterThan(0);
  });

  it("classifies a shader compile failure as mod_error with a shader-specific fix", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: ["[14:00:02] [Render thread/ERROR]: Invalid shader program: com.mojang.glshader.ShaderCompileException"],
    });
    expect(diag.headline.category).toBe("mod_error");
    expect(diag.headline.summary).toMatch(/着色器/);
    expect(diag.headline.suggestedFix).toMatch(/光影/);
  });

  it("classifies a mod built for another Minecraft version as mod_error", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: ["[14:00:03] [main/ERROR]: Mod file 'somewhere.jar' requires Minecraft 1.19.2 but 1.20.1 is loaded"],
    });
    expect(diag.headline.category).toBe("mod_error");
    expect(diag.headline.summary).toMatch(/版本不匹配/);
  });

  it("classifies TLS handshake failures as network_error", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: ["[14:00:04] [main/ERROR]: javax.net.ssl.SSLHandshakeException: PKIX path building failed"],
    });
    expect(diag.headline.category).toBe("network_error");
  });

  it("classifies corrupted level data as missing_component with a restore hint", () => {
    const diag = analyzeCrash({
      ...base,
      exitCode: 1,
      signal: null,
      logTail: ["[14:00:05] [Server thread/ERROR]: Failed to load level data: IOException while reading level"],
    });
    expect(diag.headline.category).toBe("missing_component");
    expect(diag.headline.suggestedFix).toMatch(/备份|还原/);
  });

  it("renders a markdown crash report that includes the diagnosis and evidence", () => {
    const tail = ["[14:00:00] [Client thread/ERROR]: java.lang.OutOfMemoryError: Java heap space"];
    const diag = analyzeCrash({ ...base, exitCode: 1, signal: null, logTail: tail });
    const md = renderCrashReport({ ...base, exitCode: 1, signal: null, logTail: tail }, diag);
    expect(md).toMatch("# Minecraft 崩溃报告");
    expect(md).toMatch(/内存不足/);
    expect(md).toMatch(/OutOfMemoryError/);
  });

  it("describes exit codes in human terms", () => {
    expect(describeExitCode(0, null).severity).toBe("info");
    expect(describeExitCode(137, null).severity).toBe("fatal");
    expect(describeExitCode(null, "SIGSEGV").described).toMatch(/SIGSEGV/);
  });
  it("does not classify a missing main class as proof of an incompatible Java version", () => {
    const diag = analyzeCrash({ ...base, exitCode: 1, signal: null, logTail: ['Exception in thread "main" java.lang.NoClassDefFoundError: example/Missing'] });
    expect(diag.findings.some((f) => f.category === "java_version")).toBe(false);
  });

});
