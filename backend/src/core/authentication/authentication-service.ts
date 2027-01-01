import { Account } from "@prisma/client";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { Database } from "../../infrastructure/database/database.js";
import { AuthError, AuthNetworkError, AccountNotFoundError } from "../../errors/index.js";
import { TokenCipher } from "./token-cipher.js";
import { YggdrasilAuthService, YggdrasilProfile } from "./yggdrasil-auth-service.js";
import { MinecraftProfileInfo, offlineUuidFor, normalizeUuid, type ProfileTexture } from "./auth-types.js";
import { MicrosoftAuthService, type MicrosoftSession } from "./microsoft-auth-service.js";
import type { SettingsService } from "../../services/settings-service.js";
import { DEFAULT_MICROSOFT_CLIENT_ID } from "./microsoft-auth-service.js";

type ProfileRow = {
  id: string;
  name: string;
  isActive?: boolean | null;
  skins?: string | null;
  capes?: string | null;
};
type AccountWithProfiles = Account & { profiles: ProfileRow[] };

interface ProfileTextures {
  skins: ProfileTexture[];
  capes: ProfileTexture[];
}

function parseStoredTextures(value: string | null | undefined): ProfileTexture[] | undefined {
  if (value == null) return undefined;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    const textures: ProfileTexture[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as { url?: unknown; model?: unknown };
      if (typeof raw.url !== "string") continue;
      try {
        const url = new URL(raw.url);
        if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      } catch {
        continue;
      }
      textures.push({
        url: raw.url,
        ...(raw.model === "slim" || raw.model === "default" ? { model: raw.model } : {}),
      });
    }
    return textures;
  } catch {
    return undefined;
  }
}

export interface PublicAccount {
  id: string;
  type: string;
  username: string;
  profiles: MinecraftProfileInfo[];
  hasStoredCredentials: boolean;
  readonly authServer: string;
}

/**
 * High-level authentication facade:
 *   - LittleSkin / Yggdrasil (authlib-injector) login with encrypted token storage
 *   - explicit offline accounts (clearly typed, never fakes online auth)
 *
 * Access tokens are validated / refreshed against the auth server on launch;
 * stored credentials (accessToken + clientToken) are AES-256-GCM sealed.
 */
export class AuthenticationService {
  /** Coalesce concurrent validation/refresh, but never cache tokens across launches. */
  private readonly pendingTokens = new Map<string, Promise<{ token: string; name: string; uuid: string }>>();

  constructor(
    private readonly config: AppConfig,
    private readonly db: Database,
    private readonly yggdrasil: YggdrasilAuthService,
    private readonly cipher: TokenCipher,
    private readonly logger: Logger,
    private readonly microsoft?: MicrosoftAuthService,
    private readonly settings?: SettingsService,
  ) {}

  private async microsoftClientId(): Promise<string> {
    const settings = this.settings ? await this.settings.getAll() : {};
    const custom = settings.microsoftClientId?.trim();
    return custom || DEFAULT_MICROSOFT_CLIENT_ID;
  }

  private requireMicrosoft(): MicrosoftAuthService {
    if (!this.microsoft) throw new AuthError("微软登录尚未配置");
    return this.microsoft;
  }

  async startMicrosoftLogin() {
    return this.requireMicrosoft().startDeviceLogin(await this.microsoftClientId());
  }

  async pollMicrosoftLogin(deviceCode: string): Promise<PublicAccount | null> {
    const session = await this.requireMicrosoft().pollDeviceLogin(await this.microsoftClientId(), deviceCode);
    if (!session) return null;
    return this.persistMicrosoft(session);
  }

  private async persistMicrosoft(session: MicrosoftSession): Promise<PublicAccount> {
    const username = `microsoft:${session.profile.name}`;
    const textureData = {
      skins: JSON.stringify(session.profile.skins),
      capes: JSON.stringify(session.profile.capes),
    };
    const existing = await this.db.client.account.findUnique({ where: { username } });
    const row = existing
      ? await this.db.client.account.update({
          where: { id: existing.id },
          data: {
            type: "microsoft",
            accessToken: this.cipher.encrypt(session.accessToken),
            clientToken: this.cipher.encrypt(session.refreshToken),
            accessTokenExpiresAt: session.expiresAt,
            profiles: {
              upsert: {
                where: { accountId_name: { accountId: existing.id, name: session.profile.name } },
                create: { id: session.profile.id, name: session.profile.name, isActive: true, ...textureData },
                update: { id: session.profile.id, isActive: true, ...textureData },
              },
            },
          },
          include: { profiles: true },
        })
      : await this.db.client.account.create({
          data: {
            type: "microsoft",
            username,
            accessToken: this.cipher.encrypt(session.accessToken),
            clientToken: this.cipher.encrypt(session.refreshToken),
            accessTokenExpiresAt: session.expiresAt,
            profiles: {
              create: [{ id: session.profile.id, name: session.profile.name, isActive: true, ...textureData }],
            },
          },
          include: { profiles: true },
        });
    this.logger.info({ account: row.id }, "microsoft account linked");
    return this.toPublic(row);
  }

  // ---------------------------------------------------------------- accounts

  async listAccounts(): Promise<PublicAccount[]> {
    const rows = await this.db.client.account.findMany({ include: { profiles: true } });
    await this.enrichMissingTextures(rows);
    return rows.map((row) => this.toPublic(row));
  }

  async getPublicAccount(id: string): Promise<PublicAccount> {
    const row = await this.db.client.account.findUnique({
      where: { id },
      include: { profiles: true },
    });
    if (!row) throw new AccountNotFoundError(id);
    return this.toPublic(row);
  }

  async createOfflineAccount(name: string): Promise<PublicAccount> {
    const sanitized = name.trim();
    if (sanitized.length === 0 || sanitized.length > 16 || !/^[A-Za-z0-9_ ]+$/.test(sanitized)) {
      throw new AuthError("Invalid offline player name");
    }
    const uuid = offlineUuidFor(sanitized);
    const row = await this.db.client.account.upsert({
      where: { username: `offline:${sanitized}` },
      update: {},
      create: {
        type: "offline",
        username: `offline:${sanitized}`,
        profiles: {
          create: [{ id: uuid, name: sanitized }],
        },
      },
      include: { profiles: true },
    });
    this.logger.info({ account: row.id }, "offline account created");
    return this.toPublic(row);
  }

  /**
   * Authenticate with LittleSkin credentials. When the account has multiple game
   * characters and none is requested, an error listing them is thrown.
   */
  async loginYggdrasil(username: string, password: string, profileName?: string): Promise<PublicAccount> {
    const auth = await this.yggdrasil.authenticate(username.trim(), password);

    if (auth.profiles.length === 0) {
      throw new AuthError("此账户名下没有可用的游戏角色，请先在 LittleSkin 创建角色");
    }
    const profile = this.selectProfile(auth.profiles, profileName);
    const textures = await this.fetchProfileTextures(profile.id, 5000);
    const textureData = textures
      ? { skins: JSON.stringify(textures.skins), capes: JSON.stringify(textures.capes) }
      : {};

    const existing = await this.db.client.account.findFirst({
      where: { profiles: { some: { id: normalizeUuid(profile.id) } } },
    });

    const row = existing
      ? await this.db.client.account.update({
          where: { id: existing.id },
          data: {
            type: "yggdrasil",
            accessToken: this.cipher.encrypt(auth.accessToken),
            clientToken: this.cipher.encrypt(auth.clientToken),
            accessTokenExpiresAt: null,
            profiles: {
              updateMany: { where: { accountId: existing.id }, data: { isActive: false } },
              upsert: {
                where: { accountId_name: { accountId: existing.id, name: profile.name } },
                create: { id: normalizeUuid(profile.id), name: profile.name, isActive: true, ...textureData },
                update: { id: normalizeUuid(profile.id), name: profile.name, isActive: true, ...textureData },
              },
            },
          },
          include: { profiles: true },
        })
      : await this.db.client.account.create({
          data: {
            type: "yggdrasil",
            username: `yggdrasil:${profile.name}`,
            accessToken: this.cipher.encrypt(auth.accessToken),
            clientToken: this.cipher.encrypt(auth.clientToken),
            accessTokenExpiresAt: null,
            profiles: {
              create: [{ id: normalizeUuid(profile.id), name: profile.name, isActive: true, ...textureData }],
            },
          },
          include: { profiles: true },
        });

    this.logger.info({ account: row.id }, "Yggdrasil account linked");
    return this.toPublic(row);
  }

  async logout(id: string): Promise<void> {
    const row = await this.db.client.account.findUnique({ where: { id } });
    if (!row) throw new AccountNotFoundError(id);
    await this.db.client.account.delete({ where: { id } });
    this.logger.info({ account: id }, "account logged out");
  }

  /** Refresh cached Yggdrasil skin/cape textures for an existing account. */
  async refreshYggdrasilAccount(id: string): Promise<PublicAccount> {
    const row = await this.db.client.account.findUnique({
      where: { id },
      include: { profiles: true },
    });
    if (!row) throw new AccountNotFoundError(id);
    if (row.type !== "yggdrasil") return this.toPublic(row);
    await Promise.all(
      row.profiles.map(async (profile) => {
        const textures = await this.fetchProfileTextures(profile.id, 6000);
        if (!textures) return;
        const data = { skins: JSON.stringify(textures.skins), capes: JSON.stringify(textures.capes) };
        profile.skins = data.skins;
        profile.capes = data.capes;
        try {
          await this.db.client.minecraftProfile.update({
            where: { accountId_name: { accountId: row.id, name: profile.name } },
            data,
          });
        } catch (err) {
          this.logger.warn({ err, account: row.id }, "failed to persist profile textures");
        }
      }),
    );
    return this.toPublic(row);
  }

  // ---------------------------------------------------------------- tokens

  /**
   * Returns the access token for launch, validating when the server is reachable
   * (plus the player name / uuid). For Yggdrasil accounts the stored token is
   * validated against the auth server and refreshed if needed. NEVER fabricates
   * tokens: offline accounts use "0"; on refresh failure the caller receives an
   * AuthError and must re-login.
   */
  async getValidMcToken(accountId: string): Promise<{ token: string; name: string; uuid: string }> {
    const pending = this.pendingTokens.get(accountId);
    if (pending) return pending;
    const operation = this.loadValidMcToken(accountId);
    this.pendingTokens.set(accountId, operation);
    try { return await operation; }
    finally { if (this.pendingTokens.get(accountId) === operation) this.pendingTokens.delete(accountId); }
  }

  private async loadValidMcToken(accountId: string): Promise<{ token: string; name: string; uuid: string }> {
    const row = await this.db.client.account.findUnique({
      where: { id: accountId },
      include: { profiles: true },
    });
    if (!row) throw new AccountNotFoundError(accountId);

    if (row.type === "microsoft") {
      if (!row.accessToken || !row.clientToken) throw new AuthError("此微软账户没有已保存的凭据，请重新登录");
      const profile = this.activeProfileRow(row.profiles);
      if (!profile) throw new AuthError("此账户没有可用的游戏角色");
      const expires = row.accessTokenExpiresAt?.getTime() ?? 0;
      if (expires - Date.now() > 60_000) {
        return { token: this.decryptToken(row.accessToken), name: profile.name, uuid: profile.id };
      }
      const refreshed = await this.requireMicrosoft().refresh(await this.microsoftClientId(), this.decryptToken(row.clientToken));
      await this.db.client.account.update({
        where: { id: row.id },
        data: {
          accessToken: this.cipher.encrypt(refreshed.accessToken),
          clientToken: this.cipher.encrypt(refreshed.refreshToken),
          accessTokenExpiresAt: refreshed.expiresAt,
        },
      });
      return { token: refreshed.accessToken, name: refreshed.profile.name, uuid: refreshed.profile.id };
    }

    if (row.type === "offline") {
      const profile = row.profiles[0];
      if (!profile) throw new AuthError("Offline account has no profile");
      const token = { token: "0", name: profile.name, uuid: profile.id };
      return token;
    }

    if (!row.accessToken || !row.clientToken) {
      throw new AuthError("此账户没有已保存的凭据，请重新登录");
    }
    const profile = this.activeProfileRow(row.profiles);
    if (!profile) throw new AuthError("此账户没有可用的游戏角色");

    const accessToken = this.decryptToken(row.accessToken);
    const clientToken = this.decryptToken(row.clientToken);

    let valid: boolean;
    try {
      valid = await this.yggdrasil.validate(accessToken, clientToken);
    } catch (err) {
      if (err instanceof AuthNetworkError) {
        // Transient network failure, not an invalid credential: keep using the
        // stored token (best effort) instead of forcing a re-login.
        this.logger.warn(
          { account: row.id },
          "token validation skipped (auth server unreachable); using stored token",
        );
        const token = { token: accessToken, name: profile.name, uuid: profile.id };
        return token;
      }
      throw err;
    }

    if (!valid) {
      const refreshed = await this.refreshAndPersist(row, accessToken, clientToken, profile);
      const token = { token: refreshed.token, name: profile.name, uuid: profile.id };
      return token;
    }

    const token = { token: accessToken, name: profile.name, uuid: profile.id };
    return token;
  }

  // ---------------------------------------------------------------- internals

  private async refreshAndPersist(
    row: Account & { profiles: Array<{ id: string; name: string }> },
    accessToken: string,
    clientToken: string,
    profile: { id: string; name: string },
  ): Promise<{ token: string }> {
    let refreshed;
    try {
      refreshed = await this.yggdrasil.refresh(accessToken, clientToken, profile.id);
    } catch (err) {
      this.logger.warn({ account: row.id }, "yggdrasil refresh failed; login required");
      throw new AuthError("登录凭据已失效，请重新登录");
    }

    await this.db.client.account.update({
      where: { id: row.id },
      data: {
        accessToken: this.cipher.encrypt(refreshed.accessToken),
        clientToken: this.cipher.encrypt(refreshed.clientToken),
        accessTokenExpiresAt: null,
      },
    });
    if (refreshed.profileId && row.profiles.length > 1) {
      // Update the *active* profile (not necessarily row.profiles[0]) so a
      // multi-profile account marks the correct character as isActive.
      await this.db.client.account.update({
        where: { id: row.id },
        data: {
          profiles: {
            update: {
              where: { accountId_name: { accountId: row.id, name: profile.name } },
              data: { id: normalizeUuid(refreshed.profileId), isActive: true },
            },
          },
        },
      });
    }
    return { token: refreshed.accessToken };
  }

  private selectProfile(profiles: YggdrasilProfile[], profileName?: string): YggdrasilProfile {
    if (profiles.length === 1) return profiles[0]!;
    if (profileName) {
      const match = profiles.find((p) => p.name === profileName);
      if (match) return match;
      throw new AuthError(
        `未找到角色「${profileName}」。可用角色：${profiles.map((p) => p.name).join("、")}`,
      );
    }
    throw new AuthError(
      `此账户有多个角色，请选择其中一个：${profiles.map((p) => p.name).join("、")}`,
    );
  }

  private activeProfileRow(
    rowProfiles: Array<{ id: string; name: string; isActive?: boolean | null }>,
  ): { id: string; name: string } | null {
    const profile = rowProfiles.find((p) => p.isActive) ?? rowProfiles[0];
    if (!profile) return null;
    return { id: normalizeUuid(profile.id), name: profile.name };
  }

  private decryptToken(encrypted: string): string {
    try {
      return this.cipher.decrypt(encrypted);
    } catch {
      throw new AuthError("保存的凭据无法解密，请重新登录");
    }
  }

  private async fetchProfileTextures(
    profileId: string,
    timeoutMs: number,
  ): Promise<ProfileTextures | null> {
    if (typeof this.yggdrasil.getProfile !== "function") return null;
    try {
      const detailed = await this.yggdrasil.getProfile(profileId, timeoutMs);
      if (!detailed) return null;
      return { skins: detailed.skins ?? [], capes: detailed.capes ?? [] };
    } catch (err) {
      this.logger.warn({ err, profileId }, "failed to fetch yggdrasil profile textures");
      return null;
    }
  }

  /** Best-effort backfill for accounts saved before textures were introduced. */
  private async enrichMissingTextures(rows: AccountWithProfiles[]): Promise<void> {
    const tasks: Array<Promise<void>> = [];
    for (const row of rows) {
      if (row.type !== "yggdrasil") continue;
      for (const profile of row.profiles) {
        if (profile.skins != null && profile.capes != null) continue;
        tasks.push((async () => {
          const textures = await this.fetchProfileTextures(profile.id, 3000);
          if (!textures) return;
          const data = { skins: JSON.stringify(textures.skins), capes: JSON.stringify(textures.capes) };
          profile.skins = data.skins;
          profile.capes = data.capes;
          try {
            await this.db.client.minecraftProfile.update({
              where: { accountId_name: { accountId: row.id, name: profile.name } },
              data,
            });
          } catch (err) {
            this.logger.warn({ err, account: row.id }, "failed to persist profile textures");
          }
        })());
      }
    }
    await Promise.all(tasks);
  }

  private avatarUrl(name: string): string | undefined {
    try {
      const auth = new URL(this.config.env.YGG_BASE_URL);
      if (!auth.pathname.replace(/\/+$/, "").endsWith("/api/yggdrasil")) return undefined;
      return `${auth.origin}/avatar/player/${encodeURIComponent(name)}?png&size=128`;
    } catch {
      return undefined;
    }
  }

  private toPublic(row: AccountWithProfiles): PublicAccount {
    const display = row.username.replace(/^(yggdrasil|offline|microsoft):/, "");
    const yggdrasil = row.type === "yggdrasil";
    const microsoft = row.type === "microsoft";
    return {
      id: row.id,
      type: row.type,
      username: display,
      authServer: microsoft ? "https://login.microsoftonline.com" : this.config.env.YGG_BASE_URL,
      hasStoredCredentials: row.accessToken !== null,
      profiles: row.profiles.map((p) => {
        const avatarUrl = yggdrasil
          ? this.avatarUrl(p.name)
          : microsoft
            ? `https://mc-heads.net/avatar/${encodeURIComponent(p.id)}/64`
            : undefined;
        const skins = p.skins != null ? parseStoredTextures(p.skins) : undefined;
        const capes = p.capes != null ? parseStoredTextures(p.capes) : undefined;
        return {
          id: p.id,
          name: p.name,
          isActive: p.isActive ?? false,
          ...(avatarUrl ? { avatarUrl } : {}),
          ...(skins ? { skins } : {}),
          ...(capes ? { capes } : {}),
        };
      }),
    };
  }
}
