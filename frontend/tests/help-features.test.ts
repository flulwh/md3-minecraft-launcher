import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

describe("help coverage for new launcher features", () => {
  const help = readFileSync(resolve(here, "../src/pages/HelpPage.tsx"), "utf8");

  it("documents Java download, Microsoft login, Technic/FTB and LiteLoader", () => {
    expect(help).toContain("Temurin");
    expect(help).toContain("微软正版");
    expect(help).toContain("Technic");
    expect(help).toContain("FTB");
    expect(help).toContain("LiteLoader");
    expect(help).toContain("启动就绪检查");
    expect(help).toContain("设为默认");
    expect(help).toContain("切换版本");
    expect(help).toContain("自动分配");
    expect(help).toContain("可用内存");
  });
});
