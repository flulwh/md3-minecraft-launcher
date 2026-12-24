import { HttpClient, HttpResult } from "../../infrastructure/http/http-client.js";
import { AuthError, AuthNetworkError } from "../../errors/index.js";
import { Logger } from "../../config/logger.js";
import { normalizeUuid, type ProfileTexture } from "./auth-types.js";

/** A character/profile belonging to a Yggdrasil account. */
export interface YggdrasilProfile {
  id: string;
  name: string;
  /** texture / uploadable properties kept as raw JSON when present */
  properties?: unknown[];
  skins?: ProfileTexture[];
  capes?: ProfileTexture[];
}

export interface AuthenticateResult {
  accessToken: string;
  clientToken: string;
  profiles: YggdrasilProfile[];
}

export interface RefreshedSession {
  accessToken: string;
  clientToken: string;
  profileId: string;
}

const ENDPOINTS = {
  authenticate: "/authserver/authenticate",
  refresh: "/authserver/refresh",
  validate: "/authserver/validate",
  sessionProfile: "/sessionserver/session/minecraft/profile/",
};

const MAX_PROFILE_RESPONSE_BYTES = 1024 * 1024;

function httpUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function textureFrom(value: unknown): ProfileTexture | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as { url?: unknown; metadata?: { model?: unknown } };
  const url = httpUrl(raw.url);
  if (!url) return undefined;
  const model = raw.metadata?.model;
  return {
    url,
    ...(model === "slim" || model === "default" ? { model } : {}),
  };
}

/**
 * Decode the base64 `textures` property returned by a Yggdrasil session server.
 * The payload is `{ textures: { SKIN: { url, metadata? }, CAPE: { url } } }`.
 * Malformed properties are ignored rather than failing the whole profile.
 */
export function decodeTexturesProperty(properties: unknown[] | undefined): {
  skins: ProfileTexture[];
  capes: ProfileTexture[];
} {
  const skins: ProfileTexture[] = [];
  const capes: ProfileTexture[] = [];
  const seenSkins = new Set<string>();
  const seenCapes = new Set<string>();
  if (!Array.isArray(properties)) return { skins, capes };

  for (const property of properties) {
    if (!property || typeof property !== "object") continue;
    const entry = property as { name?: unknown; value?: unknown };
    if (entry.name !== "textures" || typeof entry.value !== "string") continue;
    try {
      const decoded = JSON.parse(Buffer.from(entry.value, "base64").toString("utf8")) as {
        textures?: { SKIN?: unknown; CAPE?: unknown };
      };
      const textures = decoded?.textures;
      if (!textures || typeof textures !== "object") continue;
      const skin = textureFrom(textures.SKIN);
      if (skin && !seenSkins.has(skin.url)) {
        seenSkins.add(skin.url);
        skins.push(skin);
      }
      const cape = textureFrom(textures.CAPE);
      if (cape && !seenCapes.has(cape.url)) {
        seenCapes.add(cape.url);
        capes.push(cape);
      }
    } catch {
      // Ignore malformed/legacy texture payloads; the profile itself is still usable.
    }
  }
  return { skins, capes };
}

/**
 * Yggdrasil (authlib-injector) authentication service.
 *
 * LittleSkin is the default provider; the base URL is read from configuration.
 * Standard Yggdrasil flow: authenticate with account e-mail + password to obtain
 * an accessToken / clientToken pair, then validate or refresh that pair on later
 * launches. Tokens are stored encrypted by AuthenticationService.
 */
export class YggdrasilAuthService {
  constructor(
    private readonly http: HttpClient,
    private readonly baseUrl: string,
    private readonly logger: Logger,
  ) {}

  /**
   * Authenticate against the auth server with account credentials.
   * Returns the token pair plus the available game characters.
   */
  async authenticate(username: string, password: string): Promise<AuthenticateResult> {
    const res = await this.__post<{
      accessToken?: string;
      clientToken?: string;
      selectedProfile?: YggdrasilProfile;
      availableProfiles?: YggdrasilProfile[];
      error?: string;
      errorMessage?: string;
    }>(ENDPOINTS.authenticate, {
      agent: { name: "Minecraft", version: 1 },
      username,
      password,
      requestUser: true,
    });

    if (res.status === 200 && res.body.accessToken && res.body.clientToken) {
      const profiles = res.body.selectedProfile
        ? [res.body.selectedProfile]
        : (res.body.availableProfiles ?? []);
      return {
        accessToken: res.body.accessToken,
        clientToken: res.body.clientToken,
        profiles,
      };
    }

    this.logger.warn({ status: res.status }, "yggdrasil authenticate failed");
    throw this.__toAuthError(res, "Logging in to the auth server failed");
  }

  /**
   * Refresh an existing accessToken/clientToken pair, returning the renewed pair
   * bound to the same profile (falls back to `fallbackProfileId` when the server
   * omits the selectedProfile).
   */
  async refresh(
    accessToken: string,
    clientToken: string,
    fallbackProfileId: string,
  ): Promise<RefreshedSession> {
    const res = await this.__post<{
      accessToken?: string;
      clientToken?: string;
      selectedProfile?: YggdrasilProfile;
      error?: string;
      errorMessage?: string;
    }>(ENDPOINTS.refresh, { accessToken, clientToken, requestUser: true });

    if (res.status === 200 && res.body.accessToken) {
      return {
        accessToken: res.body.accessToken,
        clientToken: res.body.clientToken ?? clientToken,
        profileId: res.body.selectedProfile?.id ?? fallbackProfileId,
      };
    }

    this.logger.warn({ status: res.status }, "yggdrasil refresh failed");
    throw this.__toAuthError(res, "Refreshing the access token failed");
  }

  /** true when the accessToken/clientToken pair is still accepted by the server. */
  async validate(accessToken: string, clientToken: string): Promise<boolean> {
    let res: HttpResult<unknown>;
    try {
      res = await this.http.postJson<unknown>(this.baseUrl + ENDPOINTS.validate, {
        accessToken,
        clientToken,
      });
    } catch (err) {
      // Network-level failure (timeout / DNS / reset): the credential was NOT
      // rejected — rethrow so callers can tell a transient outage apart from an
      // actually-invalid token instead of forcing a spurious re-login.
      throw new AuthNetworkError(err);
    }
    if (res.status === 204 || res.status === 200) return true;
    if (res.status === 401 || res.status === 403) return false;
    // Server errors/rate limits are not evidence that a credential is invalid.
    throw new AuthNetworkError(new Error(`认证服务返回 HTTP ${res.status}`));
  }

  /**
   * Fetch a profile's public session data (name, textures) from the Yggdrasil
   * session server. This endpoint is unauthenticated and uses the standard
   * `/sessionserver/session/minecraft/profile/{uuid}` path. Returns null for
   * missing profiles or transient failures so callers can keep cached data.
   */
  async getProfile(uuid: string, timeoutMs = 5000): Promise<YggdrasilProfile | null> {
    const base = this.baseUrl.replace(/\/+$/, "");
    const url = `${base}${ENDPOINTS.sessionProfile}${encodeURIComponent(normalizeUuid(uuid))}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(100, timeoutMs));
    try {
      const res = await this.http.openStream(url, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (res.status !== 200) {
        res.stream.destroy();
        return null;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of res.stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        total += buffer.length;
        if (total > MAX_PROFILE_RESPONSE_BYTES) {
          res.stream.destroy();
          return null;
        }
        chunks.push(buffer);
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        id?: unknown;
        name?: unknown;
        properties?: unknown;
      };
      if (typeof parsed?.id !== "string" || typeof parsed.name !== "string") return null;
      const properties = Array.isArray(parsed.properties) ? parsed.properties : undefined;
      const textures = decodeTexturesProperty(properties);
      return {
        id: normalizeUuid(parsed.id),
        name: parsed.name,
        ...(properties ? { properties } : {}),
        ...textures,
      };
    } catch (err) {
      this.logger.warn({ err, uuid: normalizeUuid(uuid) }, "yggdrasil session profile fetch failed");
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------------------------------------------------------------- helpers

  private __post<T>(endpoint: string, body: Record<string, unknown>): Promise<HttpResult<T>> {
    return this.http.postJson<T>(this.baseUrl + endpoint, body, {
      accept: "application/json",
    });
  }

  private __toAuthError(
    res: HttpResult<{ error?: string; errorMessage?: string }>,
    fallback: string,
  ): AuthError {
    const detail =
      res.body?.errorMessage ??
      res.body?.error ??
      (res.status === 401 || res.status === 403
        ? "Incorrect username or password"
        : undefined);
    if (detail) return new AuthError(detail);
    return new AuthError(`${fallback} (HTTP ${res.status})`);
  }
}
