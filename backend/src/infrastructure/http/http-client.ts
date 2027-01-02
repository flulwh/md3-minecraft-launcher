import type { Dispatcher, request as undiciRequest } from "undici";
import { lazyRequest as request } from "./undici-lazy.js";
import { Readable } from "node:stream";
import { AppConfig } from "../../config/env.js";

export interface HttpResult<T = unknown> {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: T;
}

const DEFAULT_USER_AGENT = "flu-launcher/1.3.0";
const MAX_REDIRECTS = 5;
const SENSITIVE_REDIRECT_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-api-key",
  "x-auth-token",
  "x-access-token",
]);

function headersForRedirect(
  from: string,
  to: string,
  headers: Record<string, string>,
): Record<string, string> {
  let fromOrigin: string;
  let toOrigin: string;
  try {
    fromOrigin = new URL(from).origin;
    toOrigin = new URL(to).origin;
  } catch {
    return headers;
  }
  if (fromOrigin === toOrigin) return headers;
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_REDIRECT_HEADERS.has(key.toLowerCase())) filtered[key] = value;
  }
  return filtered;
}
/**
 * Hard cap on buffered JSON response bodies. Enforced both with an early
 * content-length check and while streaming the body, so missing/forged
 * content-length or chunked transfer encoding cannot bypass it.
 */
export const MAX_JSON_BYTES = 50 * 1024 * 1024;

type ResponseData = Awaited<ReturnType<typeof undiciRequest>>;

/** Raised when a JSON response body exceeds the byte cap. Deterministic: never retried. */
export class ResponseTooLargeError extends Error {
  constructor(
    readonly url: string,
    readonly limitBytes: number,
    readonly observedBytes: number,
  ) {
    super(`JSON response too large (${observedBytes} bytes, limit ${limitBytes}) for ${url}`);
    this.name = "ResponseTooLargeError";
  }
}

/** Parses a content-length header; returns null when missing or malformed. */
function parseContentLength(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Consumes a response body while enforcing a hard byte cap. Exceeding the cap
 * destroys the body (aborting the underlying request/socket) and throws
 * ResponseTooLargeError without buffering more than the cap in memory.
 */
async function readLimitedBody(
  body: ResponseData["body"],
  url: string,
  maxBytes: number,
): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of body) {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === "string"
          ? Buffer.from(chunk)
          : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      total += buf.length;
      if (total > maxBytes) {
        body.destroy();
        throw new ResponseTooLargeError(url, maxBytes, total);
      }
      chunks.push(buf);
    }
  } catch (err) {
    body.destroy();
    throw err;
  }
  const buffer = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
  // Strip a UTF-8 BOM, matching undici body.json()/body.text() decoding.
  const start =
    buffer.length > 2 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 3 : 0;
  return buffer.toString("utf8", start);
}

export class HttpClient {
  private readonly timeoutMs: number;
  private readonly maxJsonBytes: number;
  private readonly userAgent: string;

  constructor(private readonly config: AppConfig, options?: { maxJsonBytes?: number }) {
    this.timeoutMs = config.env.HTTP_TIMEOUT_MS;
    this.maxJsonBytes = options?.maxJsonBytes ?? MAX_JSON_BYTES;
    this.userAgent = `flu-launcher/${config.env.LAUNCHER_VERSION || DEFAULT_USER_AGENT.split("/")[1]}`;
  }

  /** GET with manual redirect following (undici v7 removed maxRedirections). */
  private async getWithRedirects(
    url: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
    depth = 0,
  ): Promise<ResponseData> {
    const res = await request(url, {
      method: "GET",
      headersTimeout: this.timeoutMs,
      bodyTimeout: this.timeoutMs,
      headers,
      ...(signal !== undefined ? { signal } : {}),
    });
    if (
      depth < MAX_REDIRECTS &&
      res.statusCode >= 301 &&
      res.statusCode <= 308 &&
      typeof res.headers["location"] === "string"
    ) {
      await res.body.dump();
      const next = new URL(res.headers["location"], url).toString();
      return this.getWithRedirects(next, headersForRedirect(url, next, headers), signal, depth + 1);
    }
    return res;
  }

  /**
   * Reads a JSON/text response body under the byte cap. Rejects early when
   * content-length already exceeds the cap; otherwise streams chunks and aborts
   * the connection as soon as the accumulated size exceeds the cap.
   */
  private async readLimitedText(res: ResponseData, url: string): Promise<string> {
    const contentLength = parseContentLength(res.headers["content-length"]);
    if (contentLength !== null && contentLength > this.maxJsonBytes) {
      res.body.destroy();
      throw new ResponseTooLargeError(url, this.maxJsonBytes, contentLength);
    }
    return readLimitedBody(res.body, url, this.maxJsonBytes);
  }

  async getJson<T>(url: string, opts?: { timeoutMs?: number; retries?: number; headers?: Record<string, string> }): Promise<T> {
    const retries = opts?.retries ?? 2;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      let retryDelayMs: number | null = null;
      try {
        const res = await this.getWithRedirects(url, {
          "user-agent": this.userAgent,
          accept: "application/json",
          ...opts?.headers,
        });

        // 429 rate-limiting: honour Retry-After when present, otherwise back off.
        if (res.statusCode === 429 && attempt < retries) {
          await res.body.dump();
          const retryAfter = res.headers["retry-after"];
          retryDelayMs =
            typeof retryAfter === "string" && /^\d+$/.test(retryAfter)
              ? Number(retryAfter) * 1000
              : 1000;
          throw new Error(`HTTP 429 for ${url}`);
        }
        if (res.statusCode >= 500 && attempt < retries) {
          await res.body.dump();
          retryDelayMs = 300 * 2 ** attempt;
          throw new Error(`HTTP ${res.statusCode}`);
        }
        if (res.statusCode >= 400) {
          await res.body.dump();
          throw new Error(`HTTP ${res.statusCode} for ${url}`);
        }
        const text = await this.readLimitedText(res, url);
        return JSON.parse(text) as T;
      } catch (err) {
        // Oversized bodies are deterministic: retrying only amplifies the
        // download/load, so rethrow instead of entering the backoff loop.
        if (err instanceof ResponseTooLargeError) throw err;
        lastError = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, retryDelayMs ?? 300 * 2 ** attempt));
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /**
   * Opens a streaming GET with redirect following. Returns a Node Readable
   * wrapping the response body. Destroying the stream cancels the request.
   */
  async openStream(
    url: string,
    opts?: { rangeStart?: number; signal?: AbortSignal; headers?: Record<string, string> },
  ): Promise<{ status: number; acceptsRanges: boolean; stream: Readable; contentLength: number | null; contentRange: string | null }> {
    const headers: Record<string, string> = {
      "user-agent": this.userAgent,
      ...opts?.headers,
    };
    if (opts?.rangeStart !== undefined && opts.rangeStart > 0) {
      headers["range"] = `bytes=${opts.rangeStart}-`;
    }
    const res = await this.getWithRedirects(url, headers, opts?.signal);
    const contentLengthHeader = res.headers["content-length"];
    const contentLength =
      typeof contentLengthHeader === "string" ? Number(contentLengthHeader) : null;
    const acceptRanges = res.headers["accept-ranges"];
    const contentRangeHeader = res.headers["content-range"];
    const contentRange = Array.isArray(contentRangeHeader)
      ? (contentRangeHeader[0] ?? null)
      : (contentRangeHeader ?? null);
    return {
      status: res.statusCode,
      acceptsRanges: Array.isArray(acceptRanges)
        ? acceptRanges.includes("bytes")
        : acceptRanges === "bytes",
      // undici's `request()` resolves to a BodyReadable (a Node Readable), so it
      // must NOT be wrapped with Readable.fromWeb() — that expects a web stream.
      stream: res.body as unknown as Readable,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      contentRange,
    };
  }

  async postJson<T>(url: string, body: unknown, headers?: Record<string, string>): Promise<HttpResult<T>> {
    const res = await request(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", ...headers },
      body: JSON.stringify(body),
      headersTimeout: this.timeoutMs,
      bodyTimeout: this.timeoutMs,
    });
    const text = await this.readLimitedText(res, url);
    let parsed: unknown = undefined;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
      parsed = text;
    }
    const flatHeaders: Record<string, string | string[] | undefined> = {};
    for (const [k, v] of Object.entries(res.headers)) flatHeaders[k] = v;
    return { status: res.statusCode, headers: flatHeaders, body: parsed as T };
  }

  async postForm<T>(url: string, form: Record<string, string>): Promise<HttpResult<T>> {
    const encoded = new URLSearchParams(form).toString();
    const res = await request(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: encoded,
      headersTimeout: this.timeoutMs,
      bodyTimeout: this.timeoutMs,
    });
    const text = await this.readLimitedText(res, url);
    let parsed: unknown = undefined;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
      parsed = text;
    }
    const flatHeaders: Record<string, string | string[] | undefined> = {};
    for (const [k, v] of Object.entries(res.headers)) flatHeaders[k] = v;
    return { status: res.statusCode, headers: flatHeaders, body: parsed as T };
  }
}

export type { Dispatcher };
