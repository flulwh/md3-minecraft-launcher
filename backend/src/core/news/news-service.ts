const PATCH_INDEX = "https://launchercontent.mojang.com/v2/javaPatchNotes.json";
const CONTENT_BASE = "https://launchercontent.mojang.com/v2/";
const IMAGE_BASE = "https://launchercontent.mojang.com";
const CACHE_MS = 15 * 60_000;
const ENTRY_LIMIT = 8;

export interface NewsEntry {
  id: string;
  version: string;
  title: string;
  kind: "release" | "snapshot";
  kindLabel: string;
  date: string;
  excerpt: string;
  highlights: string[];
  imageUrl: string | null;
  articleUrl: string;
}

export interface NewsFeed {
  source: "mojang" | "unavailable";
  featured: NewsEntry | null;
  entries: NewsEntry[];
}

interface RawPatch {
  id?: unknown;
  version?: unknown;
  title?: unknown;
  type?: unknown;
  date?: unknown;
  shortText?: unknown;
  contentPath?: unknown;
  image?: { url?: unknown };
}

let cache: { at: number; feed: NewsFeed } | null = null;

export function kindLabel(type: string, version: string): string {
  if (type === "release") return "正式版";
  if (version.includes("-rc-")) return "预览";
  return "快照";
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h1|h2|h3|li)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function highlightsFromBody(body: string): string[] {
  const closed = [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((match) => match[1] ?? "");
  // Mojang's patch-note HTML often opens <li> without a closing tag.
  const raw = closed.length > 0 ? closed : body.split(/<li[^>]*>/i).slice(1);
  return raw
    .map((item) => stripHtml((item.split(/<h[1-3][\s>]/i)[0] ?? item)).replace(/\s+/g, " ").trim())
    .filter((item) => item.length > 0)
    .slice(0, 4);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function imageUrl(raw: RawPatch): string | null {
  const url = text(raw.image?.url);
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${IMAGE_BASE}${url.startsWith("/") ? url : `/${url}`}`;
}

function excerptOf(raw: RawPatch, body?: string): string {
  const source = text(raw.shortText) || (body ? stripHtml(body) : "");
  const first = source.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  return first.length > 180 ? `${first.slice(0, 178)}…` : first;
}

export function toNewsEntry(raw: RawPatch, body?: string): NewsEntry | null {
  const version = text(raw.version);
  const id = text(raw.id) || version.replace(/\./g, "-");
  if (!version || !id) return null;
  const type = text(raw.type) === "release" ? "release" : "snapshot";
  return {
    id,
    version,
    title: `Minecraft Java 版 ${version}`,
    kind: type,
    kindLabel: kindLabel(type, version),
    date: text(raw.date),
    excerpt: excerptOf(raw, body),
    highlights: body ? highlightsFromBody(body) : [],
    imageUrl: imageUrl(raw),
    articleUrl: `https://www.minecraft.net/zh-hans/article/minecraft-java-edition-${id}`,
  };
}

async function readJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, {
    headers: { accept: "application/json", "user-agent": "flu-launcher" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function loadJavaNews(fetcher: typeof fetch = fetch, now = Date.now()): Promise<NewsFeed> {
  if (cache && now - cache.at < CACHE_MS) return cache.feed;
  try {
    const payload = await readJson(PATCH_INDEX, fetcher) as { entries?: RawPatch[] };
    const rawEntries = Array.isArray(payload.entries) ? payload.entries.slice(0, ENTRY_LIMIT) : [];
    const featuredRaw = rawEntries[0];
    let body: string | undefined;
    const contentPath = text(featuredRaw?.contentPath);
    if (contentPath && !contentPath.includes("..") && !contentPath.startsWith("/")) {
      try {
        const detail = await readJson(`${CONTENT_BASE}${contentPath}`, fetcher) as { body?: unknown };
        body = text(detail.body) || undefined;
      } catch {
        body = undefined;
      }
    }
    const entries = rawEntries
      .map((raw, index) => toNewsEntry(raw, index === 0 ? body : undefined))
      .filter((entry): entry is NewsEntry => entry !== null);
    const feed: NewsFeed = {
      source: entries.length > 0 ? "mojang" : "unavailable",
      featured: entries[0] ?? null,
      entries: entries.slice(1),
    };
    cache = { at: now, feed };
    return feed;
  } catch {
    const feed: NewsFeed = { source: "unavailable", featured: null, entries: [] };
    cache = { at: now, feed };
    return feed;
  }
}

export function resetNewsCache(): void {
  cache = null;
}
