import { afterEach, describe, expect, it, vi } from "vitest";
import {
  highlightsFromBody,
  loadJavaNews,
  resetNewsCache,
  stripHtml,
  toNewsEntry,
} from "../src/core/news/news-service.js";

afterEach(() => {
  resetNewsCache();
  vi.unstubAllGlobals();
});

describe("java news feed", () => {
  it("turns patch-note html into a short excerpt and highlights", () => {
    const body = "<p>Today's forecast.</p><h1>Changes</h1><ul><li>Fixed crashes</li><li>Worlds over 5GB can upload</li></ul>";
    expect(stripHtml(body)).toContain("Fixed crashes");
    expect(highlightsFromBody(body)).toEqual(["Fixed crashes", "Worlds over 5GB can upload"]);
    expect(highlightsFromBody("<ul><li>Fixed crashes<li>Worlds over 5GB can upload</ul>")).toEqual([
      "Fixed crashes",
      "Worlds over 5GB can upload",
    ]);
    const entry = toNewsEntry({
      id: "26-4-1",
      version: "26.4.1",
      type: "release",
      date: "2026-12-17T14:36:40.000Z",
      shortText: "Today's forecast: No more underground rain!",
      image: { url: "/v2/images/26.4.1540x540.jpg" },
    }, body);
    expect(entry).toMatchObject({
      title: "Minecraft Java 版 26.4.1",
      kindLabel: "正式版",
      imageUrl: "https://launchercontent.mojang.com/v2/images/26.4.1540x540.jpg",
    });
    expect(entry?.highlights).toHaveLength(2);
  });

  it("loads the featured note and the following versions", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (String(url).endsWith("javaPatchNotes.json")) {
        return new Response(JSON.stringify({
          entries: [
            { id: "26-4-1", version: "26.4.1", type: "release", date: "2026-12-17T14:36:40.000Z", shortText: "Hotfix", contentPath: "javaPatchNotes/26-4-1.json", image: { url: "/v2/images/a.jpg" } },
            { id: "26-4-1-rc-4", version: "26.4.1-rc-4", type: "snapshot", date: "2026-12-16T13:12:00.000Z", shortText: "Candidate", image: { url: "/v2/images/b.jpg" } },
          ],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ body: "<ul><li>Fixed crashes on certain graphics devices</li></ul>" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const feed = await loadJavaNews(fetcher as unknown as typeof fetch, 1_000);
    expect(feed.source).toBe("mojang");
    expect(feed.featured?.version).toBe("26.4.1");
    expect(feed.featured?.highlights).toEqual(["Fixed crashes on certain graphics devices"]);
    expect(feed.entries[0]?.kindLabel).toBe("预览");
  });

  it("returns an empty feed when the remote source fails", async () => {
    const fetcher = vi.fn(async () => new Response("nope", { status: 503 }));
    const feed = await loadJavaNews(fetcher as unknown as typeof fetch, 2_000);
    expect(feed).toEqual({ source: "unavailable", featured: null, entries: [] });
  });
});
