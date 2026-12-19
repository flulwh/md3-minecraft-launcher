import { describe, expect, it } from "vitest";
import { VersionResolver } from "../src/core/version/version-resolver.js";
import type { VersionMetadataStore } from "../src/core/version/version-metadata-store.js";
import type { VersionJson } from "../src/core/version/types.js";
import { makeLogger } from "./helpers.js";

function resolverFor(profiles: Record<string, VersionJson>): VersionResolver {
  const store = {
    getRaw: async (id: string) => ({ json: profiles[id]!, source: "local" as const }),
  };
  return new VersionResolver(store as unknown as VersionMetadataStore, makeLogger());
}

describe("VersionResolver library inheritance", () => {
  it("replaces a parent library with the child profile's newer Maven version", async () => {
    // Regression: vanilla 1.21.4 declares ASM 9.6 while Fabric loader 0.20.1
    // declares ASM 9.10.1. Keeping both jars on the classpath makes Fabric abort
    // with "duplicate ASM classes found on classpath".
    const resolver = resolverFor({
      "1.21.4": {
        id: "1.21.4",
        mainClass: "net.minecraft.client.main.Main",
        libraries: [
          { name: "org.ow2.asm:asm:9.6" },
          { name: "org.apache.commons:commons-lang3:3.17.0" },
        ],
      },
      "fabric-loader-0.20.1-1.21.4": {
        id: "fabric-loader-0.20.1-1.21.4",
        inheritsFrom: "1.21.4",
        mainClass: "net.fabricmc.loader.impl.launch.knot.KnotClient",
        libraries: [
          { name: "org.ow2.asm:asm:9.10.1" },
          { name: "net.fabricmc:fabric-loader:0.20.1" },
        ],
      },
    });

    const resolved = await resolver.resolve("fabric-loader-0.20.1-1.21.4");
    expect(resolved.libraries.map((lib) => lib.name)).toEqual([
      "org.ow2.asm:asm:9.10.1",
      "org.apache.commons:commons-lang3:3.17.0",
      "net.fabricmc:fabric-loader:0.20.1",
    ]);
  });

  it("keeps different classifiers of the same artifact side by side", async () => {
    const resolver = resolverFor({
      parent: {
        id: "parent",
        mainClass: "Main",
        libraries: [{ name: "com.example:lib:1.0" }],
      },
      child: {
        id: "child",
        inheritsFrom: "parent",
        libraries: [
          { name: "com.example:lib:1.0:natives-windows" },
          { name: "com.example:lib:2.0" },
        ],
      },
    });

    const resolved = await resolver.resolve("child");
    expect(resolved.libraries.map((lib) => lib.name)).toEqual([
      "com.example:lib:2.0",
      "com.example:lib:1.0:natives-windows",
    ]);
  });
});
