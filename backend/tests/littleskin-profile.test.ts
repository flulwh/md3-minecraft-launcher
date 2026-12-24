import { describe, expect, it, vi } from "vitest";
import { AuthenticationService } from "../src/core/authentication/authentication-service.js";
import { decodeTexturesProperty, YggdrasilAuthService } from "../src/core/authentication/yggdrasil-auth-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

function texturesProperty(texture: unknown): string {
  return Buffer.from(JSON.stringify({ textures: texture })).toString("base64");
}

describe("decodeTexturesProperty", () => {
  it("decodes SKIN with model and CAPE urls, deduplicating repeated urls", () => {
    const decoded = decodeTexturesProperty([
      {
        name: "textures",
        value: texturesProperty({
          SKIN: { url: "https://skin.example/a.png", metadata: { model: "slim" } },
          CAPE: { url: "https://skin.example/cape.png" },
        }),
      },
      {
        name: "textures",
        value: texturesProperty({ SKIN: { url: "https://skin.example/a.png", metadata: { model: "slim" } } }),
      },
    ]);
    expect(decoded.skins).toEqual([{ url: "https://skin.example/a.png", model: "slim" }]);
    expect(decoded.capes).toEqual([{ url: "https://skin.example/cape.png" }]);
  });

  it("ignores malformed payloads and non-texture properties", () => {
    const decoded = decodeTexturesProperty([
      { name: "uploadableTxt", value: "[]" },
      { name: "textures", value: "not-base64-json!" },
      { name: "textures", value: Buffer.from(JSON.stringify({ textures: { SKIN: { url: "javascript:alert(1)" } } })).toString("base64") },
      null,
      "junk",
    ]);
    expect(decoded.skins).toEqual([]);
    expect(decoded.capes).toEqual([]);
  });
});

describe("YggdrasilAuthService.getProfile", () => {
  function openStreamResult(status: number, body: string) {
    const stream = (async function* () {
      if (body) yield Buffer.from(body, "utf8");
    })();
    return {
      status,
      stream: Object.assign(stream, { destroy: vi.fn() }),
      acceptsRanges: false,
      contentLength: Buffer.byteLength(body),
      contentRange: null,
    };
  }

  it("returns the profile with decoded textures on 200", async () => {
    const http = { openStream: vi.fn(async () => openStreamResult(200, JSON.stringify({
      id: "123456781234123412341234567890ab",
      name: "player",
      properties: [{ name: "textures", value: texturesProperty({ SKIN: { url: "https://s/a.png" } }) }],
    }))) };
    const auth = new YggdrasilAuthService(http as never, "https://littleskin.cn/api/yggdrasil", makeLogger());
    const profile = await auth.getProfile("1234-5678-1234-1234-1234-1234-5678-90ab");
    expect(http.openStream).toHaveBeenCalledWith(
      "https://littleskin.cn/api/yggdrasil/sessionserver/session/minecraft/profile/123456781234123412341234567890ab",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
    expect(profile?.name).toBe("player");
    expect(profile?.skins).toEqual([{ url: "https://s/a.png" }]);
  });

  it("returns null for non-200, oversized, and unparsable responses", async () => {
    const http = { openStream: vi.fn()
      .mockResolvedValueOnce(openStreamResult(404, ""))
      .mockResolvedValueOnce(openStreamResult(200, "x".repeat(1024 * 1024 + 1)))
      .mockResolvedValueOnce(openStreamResult(200, "{broken")) };
    const auth = new YggdrasilAuthService(http as never, "https://auth.example", makeLogger());
    expect(await auth.getProfile("a".repeat(32))).toBeNull();
    expect(await auth.getProfile("a".repeat(32))).toBeNull();
    expect(await auth.getProfile("a".repeat(32))).toBeNull();
  });
});

function accountRow() {
  return {
    id: "account",
    type: "yggdrasil",
    username: "yggdrasil:player",
    accessToken: "sealed-access",
    clientToken: "sealed-client",
    profiles: [{ id: "123456781234123412341234567890ab", name: "player", isActive: true }],
  };
}

function makeService(row: ReturnType<typeof accountRow>, yggdrasil: unknown) {
  const db = {
    client: {
      account: {
        findUnique: vi.fn(async () => row),
        update: vi.fn(async () => row),
        delete: vi.fn(async () => row),
      },
      minecraftProfile: { update: vi.fn(async () => ({})) },
    },
  };
  const cipher = { decrypt: (s: string) => s.replace("sealed-", ""), encrypt: (s: string) => `sealed-${s}` };
  const config = makeConfig();
  (config.env as unknown as Record<string, string>).YGG_BASE_URL = "https://littleskin.cn/api/yggdrasil/";
  const service = new AuthenticationService(config, db as never, yggdrasil as never, cipher as never, makeLogger());
  return { service, db };
}

describe("AuthenticationService LittleSkin profile data", () => {
  it("refreshYggdrasilAccount fetches and persists skins/capes and exposes avatar/skin/cape fields", async () => {
    const row = accountRow();
    const yggdrasil = {
      validate: vi.fn(async () => true),
      refresh: vi.fn(),
      getProfile: vi.fn(async () => ({
        id: row.profiles[0]?.id,
        name: "player",
        skins: [{ url: "https://s/a.png", model: "slim" }],
        capes: [{ url: "https://s/cape.png" }],
      })),
    };
    const f = makeService(row, yggdrasil);
    const account = await f.service.refreshYggdrasilAccount("account");
    expect(f.db.client.minecraftProfile.update).toHaveBeenCalledWith({
      where: { accountId_name: { accountId: "account", name: "player" } },
      data: {
        skins: JSON.stringify([{ url: "https://s/a.png", model: "slim" }]),
        capes: JSON.stringify([{ url: "https://s/cape.png" }]),
      },
    });
    const profile = account.profiles[0]!;
    expect(profile.avatarUrl).toBe("https://littleskin.cn/avatar/player/player?png&size=128");
    expect(profile.skins).toEqual([{ url: "https://s/a.png", model: "slim" }]);
    expect(profile.capes).toEqual([{ url: "https://s/cape.png" }]);
    expect(profile.isActive).toBe(true);
  });

  it("keeps cached data when the profile fetch fails", async () => {
    const row = accountRow();
    const yggdrasil = { validate: vi.fn(async () => true), refresh: vi.fn(), getProfile: vi.fn(async () => null) };
    const f = makeService(row, yggdrasil);
    const account = await f.service.refreshYggdrasilAccount("account");
    expect(f.db.client.minecraftProfile.update).not.toHaveBeenCalled();
    expect(account.profiles[0]?.skins).toBeUndefined();
    expect(account.profiles[0]?.avatarUrl).toBe("https://littleskin.cn/avatar/player/player?png&size=128");
  });

  it("listAccounts backfills missing textures for legacy accounts", async () => {
    const row = { ...accountRow(), profiles: [{ id: "123456781234123412341234567890ab", name: "player", isActive: true, skins: null, capes: null }] };
    const yggdrasil = {
      validate: vi.fn(async () => true),
      refresh: vi.fn(),
      getProfile: vi.fn(async () => ({ id: row.profiles[0]?.id, name: "player", skins: [{ url: "https://s/b.png" }], capes: [] })),
    };
    const f = makeService(row, yggdrasil);
    // listAccounts uses findMany; reuse findUnique-shaped mock by aliasing
    (f.db.client.account as Record<string, unknown>).findMany = vi.fn(async () => [row]);
    const accounts = await f.service.listAccounts();
    expect(yggdrasil.getProfile).toHaveBeenCalledWith("123456781234123412341234567890ab", 3000);
    expect(f.db.client.minecraftProfile.update).toHaveBeenCalled();
    expect(accounts[0]?.profiles[0]?.skins).toEqual([{ url: "https://s/b.png" }]);
  });
});
