import { describe, expect, it } from "vitest";
import { MAX_CACHED_PAGES, trimCachedPaths } from "../src/layout/pageCache";

const main = ["/", "/instances", "/marketplace", "/multiplayer", "/studio", "/settings"];

describe("keep-alive page cache", () => {
  it("keeps a newly opened detail page when every cached page is a main page", () => {
    const paths = [...main, "/instances/abc"];
    const kept = trimCachedPaths(paths, paths);
    expect(kept).toHaveLength(MAX_CACHED_PAGES);
    expect(kept).toContain("/instances/abc");
    expect(kept).not.toContain("/");
  });

  it("evicts older detail pages before main pages", () => {
    const paths = [...main.slice(0, 5), "/instances/a", "/instances/b"];
    const kept = trimCachedPaths(paths, paths);
    expect(kept).toContain("/instances/b");
    expect(kept).not.toContain("/instances/a");
  });

  it("evicts the least recently used main page", () => {
    const paths = [...main, "/help"];
    const recency = [...main.slice(1), "/", "/help"];
    const kept = trimCachedPaths(paths, recency);
    expect(kept).toContain("/");
    expect(kept).not.toContain("/instances");
  });
});
