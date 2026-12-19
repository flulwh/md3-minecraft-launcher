import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  WINDOWS_JAVA_REGISTRY_SUBKEYS,
  buildDeepScanRoots,
  buildStandardJavaLocations,
  buildWindowsJavaRegistryQueries,
  cleanCandidatePath,
  expandWindowsEnv,
  hasIkvmMarker,
  isExcludedJavaCandidatePath,
  lookupEnvCaseInsensitive,
  parseRegistrySzValues,
  realPathKey,
  shouldPruneDeepScanDir,
  walkForJavaExecutables,
} from "../src/core/java/java-discovery.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "java-discovery-"));
  tempDirs.push(dir);
  return dir;
}

function writeJava(root: string, ...segments: string[]): string {
  const binName = process.platform === "win32" ? "java.exe" : "java";
  const binDir = path.join(root, ...segments);
  fs.mkdirSync(binDir, { recursive: true });
  const exe = path.join(binDir, binName);
  fs.writeFileSync(exe, "");
  return exe;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("parseRegistrySzValues", () => {
  it("parses REG_SZ and REG_EXPAND_SZ values, skips (Default) and non-SZ types", () => {
    const stdout = [
      "HKEY_LOCAL_MACHINE\\SOFTWARE\\JavaSoft\\JDK",
      "    (Default)    REG_SZ    (value not set)",
      "    CurrentVersion    REG_SZ    17",
      "    JavaHome    REG_SZ    C:\\Program Files\\Java\\jdk-17",
      "    Path    REG_EXPAND_SZ    %ProgramFiles%\\Java\\jdk-17\\bin",
      "    Empty    REG_SZ",
      "    Dword    REG_DWORD    0x1",
      "    SubKeyName    REG_SZ    JavaHome",
    ].join("\r\n");
    expect(parseRegistrySzValues(stdout)).toEqual([
      ["CurrentVersion", "17"],
      ["JavaHome", "C:\\Program Files\\Java\\jdk-17"],
      ["Path", "%ProgramFiles%\\Java\\jdk-17\\bin"],
      ["Empty", ""],
      ["SubKeyName", "JavaHome"],
    ]);
  });

  it("returns an empty list for empty or malformed output", () => {
    expect(parseRegistrySzValues("")).toEqual([]);
    expect(parseRegistrySzValues("garbage line without columns")).toEqual([]);
  });
});

describe("buildWindowsJavaRegistryQueries", () => {
  it("covers HKLM and HKCU, every vendor subkey, and both 64/32-bit views", () => {
    const queries = buildWindowsJavaRegistryQueries();
    expect(queries).toHaveLength(WINDOWS_JAVA_REGISTRY_SUBKEYS.length * 2 * 2);
    const views = new Set(queries.map((q) => q.view));
    expect([...views].sort()).toEqual(["32", "64"]);
    const hives = new Set(queries.map((q) => q.keyPath.split("\\")[0]));
    expect([...hives].sort()).toEqual(["HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE"]);
    for (const subkey of WINDOWS_JAVA_REGISTRY_SUBKEYS) {
      const matches = queries.filter((q) => q.keyPath.endsWith(`\\${subkey}`));
      expect(matches).toHaveLength(4);
    }
    expect(queries.some((q) => q.keyPath.includes("Eclipse Adoptium"))).toBe(true);
    expect(queries.some((q) => q.keyPath.includes("SOFTWARE\\Amazon\\Corretto"))).toBe(true);
  });
});

describe("environment helpers", () => {
  it("looks up env vars case-insensitively", () => {
    const env: Record<string, string | undefined> = { Java_Home: "C:/jdk", PATH: "x" };
    expect(lookupEnvCaseInsensitive(env, "JAVA_HOME")).toBe("C:/jdk");
    expect(lookupEnvCaseInsensitive(env, "path")).toBe("x");
    expect(lookupEnvCaseInsensitive(env, "MISSING")).toBeUndefined();
  });

  it("expands %VAR% references and leaves unknown variables untouched", () => {
    const env: Record<string, string | undefined> = { PF: "C:\\Program Files", EMPTY: "" };
    expect(expandWindowsEnv("%PF%\\Java\\%EMPTY%\\%UNKNOWN_VAR_12345%", env)).toBe(
      "C:\\Program Files\\Java\\%EMPTY%\\%UNKNOWN_VAR_12345%",
    );
  });

  it("cleans quoted candidate paths", () => {
    const quoted = process.platform === "win32" ? "\"%JDK_TEST_ROOT%\\jdk\"" : "\"/opt/jdk\"";
    const env = process.platform === "win32" ? { JDK_TEST_ROOT: "C:\\Java" } : {};
    const cleaned = cleanCandidatePath(quoted, env);
    expect(cleaned).toBe(process.platform === "win32" ? "C:\\Java\\jdk" : "/opt/jdk");
    expect(cleanCandidatePath("   ")).toBeNull();
  });

  it("excludes Oracle's javapath shim", () => {
    expect(isExcludedJavaCandidatePath("C:\\Common Files\\Oracle\\Java\\javapath\\java.exe")).toBe(true);
    expect(isExcludedJavaCandidatePath("C:/Common Files/Oracle/Java/javapath/java.exe")).toBe(true);
    expect(isExcludedJavaCandidatePath("C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe")).toBe(false);
  });
});

describe("hasIkvmMarker", () => {
  it("detects ikvm.properties next to the binary", () => {
    const root = makeTempDir();
    const exe = writeJava(root, "jdk", "bin");
    expect(hasIkvmMarker(exe)).toBe(false);
    fs.writeFileSync(path.join(path.dirname(exe), "ikvm.properties"), "x");
    expect(hasIkvmMarker(exe)).toBe(true);
  });
});

describe("realPathKey", () => {
  it("resolves existing paths and lowercases them on Windows", () => {
    const root = makeTempDir();
    const key = realPathKey(root);
    const resolved = fs.realpathSync(root);
    expect(key).toBe(process.platform === "win32" ? resolved.toLowerCase() : resolved);
  });
});

describe("buildStandardJavaLocations", () => {
  it("includes Windows vendor roots, user toolchains and nested runtime roots", () => {
    const locations = buildStandardJavaLocations(
      "win32",
      { ProgramFiles: "P", "ProgramFiles(x86)": "Q", LOCALAPPDATA: "L", APPDATA: "R", ProgramData: "D" },
      "H",
    );
    const roots = locations.groups.flatMap((g) => g.roots);
    expect(roots).toContain("P\\Java");
    expect(roots).toContain("P\\Eclipse Adoptium");
    expect(roots).toContain(path.join("H", ".jdks"));
    expect(roots).toContain(path.join("H", ".sdkman", "candidates", "java"));
    expect(roots.some((r) => r.includes("Packages\\Microsoft.4297127D64EC6_8wekyb3d8bbwe"))).toBe(true);
    expect(locations.groups.some((g) => g.maxDepth === 4 && g.followSymlinks === true)).toBe(true);
    expect(locations.executables).toEqual([]);
  });

  it("includes macOS JavaVirtualMachines and applet/framework executables", () => {
    const locations = buildStandardJavaLocations("darwin", {}, "/Users/tester");
    const roots = locations.groups.flatMap((g) => g.roots);
    expect(roots).toContain("/Library/Java/JavaVirtualMachines");
    expect(roots).toContain(path.join("/Users/tester", "Library", "Java", "JavaVirtualMachines"));
    expect(roots).toContain(path.join("/Users/tester", "Library", "Application Support", "minecraft", "runtime"));
    expect(locations.executables).toContain(
      "/Library/Internet Plug-Ins/JavaAppletPlugin.plugin/Contents/Home/bin/java",
    );
    expect(locations.executables).toContain(
      "/System/Library/Frameworks/JavaVM.framework/Versions/Current/Commands/java",
    );
  });

  it("includes Linux JVM roots and user toolchains", () => {
    const locations = buildStandardJavaLocations("linux", {}, "/home/tester");
    const roots = locations.groups.flatMap((g) => g.roots);
    expect(roots).toContain("/usr/lib/jvm");
    expect(roots).toContain("/usr/lib64/jvm");
    expect(roots).toContain(path.join("/home/tester", ".sdkman", "candidates", "java"));
    expect(roots).toContain(path.join("/home/tester", ".gradle", "jdks"));
    expect(locations.executables).toEqual([]);
  });
});

describe("buildDeepScanRoots", () => {
  it("returns the filesystem root and home on POSIX", () => {
    expect(buildDeepScanRoots("linux", "/home/x")).toEqual(["/", "/home/x"]);
  });

  it("returns existing drive roots or falls back to home on Windows", () => {
    const roots = buildDeepScanRoots("win32", "C:\\Users\\x");
    expect(roots.length).toBeGreaterThan(0);
    for (const root of roots) {
      expect(root === "C:\\Users\\x" || /^[C-Z]:\\$/.test(root)).toBe(true);
    }
  });
});

describe("shouldPruneDeepScanDir", () => {
  it("prunes generic cache/build directories", () => {
    expect(shouldPruneDeepScanDir("linux", "/home/x/node_modules", "node_modules")).toBe(true);
    expect(shouldPruneDeepScanDir("linux", "/home/x/.git", ".git")).toBe(true);
  });

  it("prunes top-level POSIX system directories only at the root", () => {
    expect(shouldPruneDeepScanDir("linux", "/tmp", "tmp")).toBe(true);
    expect(shouldPruneDeepScanDir("linux", "/home/x/tmp", "tmp")).toBe(false);
  });

  it("prunes Windows system and app-data cache fragments", () => {
    expect(shouldPruneDeepScanDir("win32", "C:\\Windows", "Windows")).toBe(true);
    expect(shouldPruneDeepScanDir("win32", "C:\\Users\\x\\AppData\\Local\\Temp", "Temp")).toBe(true);
    expect(shouldPruneDeepScanDir("win32", "C:\\Program Files\\Java", "Java")).toBe(false);
  });

  it("restricts macOS app bundle traversal to Java-bearing subdirectories", () => {
    expect(shouldPruneDeepScanDir("darwin", "/Applications/Foo.app/Contents/Resources", "Resources")).toBe(true);
    expect(shouldPruneDeepScanDir("darwin", "/Applications/Foo.app/Contents/jbr", "jbr")).toBe(false);
  });
});

describe("walkForJavaExecutables", () => {
  it("finds Java homes, prunes via callback, and stops descending into a Java home", async () => {
    const root = makeTempDir();
    const jdk = writeJava(root, "jdk-21", "bin");
    const nested = writeJava(root, "apps", "studio", "jbr", "bin");
    writeJava(root, "node_modules", "pkg", "bin");
    // A Java home contains a nested directory named bin/java-like; the walker
    // must not descend once it has matched a Java home.
    writeJava(root, "jdk-21", "lib", "nested", "bin");

    const result = await walkForJavaExecutables([root], {
      maxDepth: 6,
      maxDirs: 500,
      timeBudgetMs: 5000,
      prune: (_dir, name) => name === "node_modules",
    });
    expect(result.timedOut).toBe(false);
    expect([...result.executables].sort()).toEqual([jdk, nested].sort());
  });

  it("respects the depth limit", async () => {
    const root = makeTempDir();
    writeJava(root, "a", "b", "c", "bin");
    const deepEnough = await walkForJavaExecutables([root], { maxDepth: 4, maxDirs: 500, timeBudgetMs: 5000 });
    expect(deepEnough.executables).toHaveLength(1);
    const tooShallow = await walkForJavaExecutables([root], { maxDepth: 1, maxDirs: 500, timeBudgetMs: 5000 });
    expect(tooShallow.executables).toEqual([]);
  });

  it("reports timedOut when the directory budget is exhausted", async () => {
    const root = makeTempDir();
    writeJava(root, "jdk", "bin");
    const result = await walkForJavaExecutables([root], { maxDepth: 2, maxDirs: 0, timeBudgetMs: 5000 });
    expect(result.timedOut).toBe(true);
    expect(result.dirsVisited).toBe(0);
  });

  it("returns empty for missing roots without throwing", async () => {
    const result = await walkForJavaExecutables([path.join(os.tmpdir(), "definitely-missing-java-root-xyz")], {
      maxDepth: 2,
      maxDirs: 10,
      timeBudgetMs: 1000,
    });
    expect(result.executables).toEqual([]);
    expect(result.dirsVisited).toBe(0);
    expect(result.timedOut).toBe(false);
  });
});
