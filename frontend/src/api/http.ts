import type { ApiErrorEnvelope } from "./types";

function desktopApiBase(): string | null {
  try {
    const base = typeof window !== "undefined" ? window.launcher?.apiBase?.() : undefined;
    return typeof base === "string" && base.trim().length > 0 ? base.trim() : null;
  } catch {
    return null;
  }
}

export const API_BASE: string =
  desktopApiBase() ??
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (import.meta.env.DEV ? "" : "http://127.0.0.1:8787");

/** Custom header carrying the per-install local API token. */
export const API_TOKEN_HEADER = "x-launcher-token";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Resolves the local API token, if one is available to the renderer.
 *
 * - Packaged/Electron: the preload bridge asks the main process (which reads
 *   `LAUNCHER_API_TOKEN` or `<dataDir>/.api-token`).
 * - Vite dev browser (`-WebOnly` or dev Electron): there is no preload API;
 *   the Vite dev proxy injects the token on the way to the backend, so the
 *   renderer sends nothing.
 *
 * Never throws: a missing token simply lets the request proceed unauthenticated
 * (and fail with 401) instead of breaking offline UI states.
 */
export async function resolveApiToken(): Promise<string | null> {
  const read = async (): Promise<string | null> => {
    const launcher = typeof window !== "undefined" ? window.launcher : undefined;
    if (!launcher?.getApiToken) return null;
    try {
      const token = await launcher.getApiToken();
      return typeof token === "string" && token.trim().length > 0 ? token.trim() : null;
    } catch {
      return null;
    }
  };
  const first = await read();
  if (first) return first;
  // Packaged startup can paint before the backend writes its token file.
  if (!desktopApiBase()) return null;
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const token = await read();
    if (token) return token;
  }
  return null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const first = await send<T>(path, init);
  if (first.kind === "unauthorized") {
    // A rotated token (e.g. the backend regenerated .api-token after restart)
    // is picked up once; Vite dev has no renderer-side token to refresh.
    const refreshed = await send<T>(path, init);
    if (refreshed.kind === "unauthorized") {
      throw new ApiError("UNAUTHORIZED", "Missing or invalid API token", undefined, 401);
    }
    return refreshed.value;
  }
  return first.value;
}

type Attempt<T> = { kind: "ok"; value: T } | { kind: "unauthorized" };

/** Packaged startup can paint before the local API is listening. */
const startupRetryUntil = Date.now() + 12_000;

async function send<T>(path: string, init?: RequestInit): Promise<Attempt<T>> {
  const token = await resolveApiToken();
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      ...init,
      headers: {
        // Only set a JSON content-type for string bodies; FormData/Blob bodies
        // get their multipart boundary set by the browser automatically.
        ...(typeof init?.body === "string" ? { "Content-Type": "application/json" } : {}),
        ...(token !== null ? { [API_TOKEN_HEADER]: token } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    if (desktopApiBase() && Date.now() < startupRetryUntil) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return send<T>(path, init);
    }
    throw new ApiError("NETWORK_ERROR", "无法连接后端服务，请确认后端已启动");
  }

  const body = (await res.json().catch(() => null)) as
    | { success: true; data: T }
    | ApiErrorEnvelope
    | null;

  if (!res.ok || body === null || body.success === false) {
    // Only the token guard answers UNAUTHORIZED. Other 401s (AUTH_FAILED, ...) are
    // real results: retrying would repeat the login and hide the message.
    const code = body !== null && body.success === false ? body.error.code : "UNAUTHORIZED";
    if (res.status === 401 && code === "UNAUTHORIZED") return { kind: "unauthorized" };
    if (body !== null && body.success === false) {
      throw new ApiError(body.error.code, body.error.message, body.error.details, res.status);
    }
    throw new ApiError("REQUEST_ERROR", `请求失败 (${res.status})`, undefined, res.status);
  }
  return { kind: "ok", value: body.data };
}

export const http = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  del: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: "DELETE",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  /** Raw multipart/form-data upload; the browser sets the boundary. */
  upload: <T>(path: string, formBody: FormData): Promise<T> =>
    request<T>(path, { method: "POST", body: formBody }),
  /** Raw text response (e.g. game logs); not the JSON envelope. */
  rawText: async (path: string): Promise<string> => {
    const token = await resolveApiToken();
    const res = await fetch(API_BASE + path, {
      headers: token !== null ? { [API_TOKEN_HEADER]: token } : {},
    });
    if (!res.ok) {
      // Failures still use the JSON envelope even though success is plain text.
      const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
      if (body?.success === false) {
        throw new ApiError(body.error.code, body.error.message, body.error.details, res.status);
      }
      throw new ApiError("REQUEST_ERROR", `请求失败 (${res.status})`, undefined, res.status);
    }
    return res.text();
  },
};
