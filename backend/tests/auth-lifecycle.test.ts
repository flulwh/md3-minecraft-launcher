import { describe, expect, it, vi } from "vitest";
import { AuthenticationService } from "../src/core/authentication/authentication-service.js";
import { YggdrasilAuthService } from "../src/core/authentication/yggdrasil-auth-service.js";
import { AuthNetworkError } from "../src/errors/index.js";
import { makeConfig, makeLogger } from "./helpers.js";

function setup(validate: () => Promise<boolean>, refresh = vi.fn()) {
  const row = { id: "account", type: "yggdrasil", username: "yggdrasil:player", accessToken: "sealed-access", clientToken: "sealed-client", profiles: [{ id: "123456781234123412341234567890ab", name: "player", isActive: true }] };
  const db = { client: { account: { findUnique: vi.fn(async () => row), update: vi.fn(async () => row), delete: vi.fn(async () => row) } } };
  const cipher = { decrypt: (s: string) => s.replace("sealed-", ""), encrypt: (s: string) => `sealed-${s}` };
  const service = new AuthenticationService(makeConfig(), db as never, { validate, refresh } as never, cipher as never, makeLogger());
  return { service, db, refresh };
}

describe("account launch lifecycle", () => {
  it("validates on every sequential launch rather than using an indefinite token cache", async () => {
    const validate = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const refresh = vi.fn(async () => ({ accessToken: "renewed", clientToken: "newclient", profileId: "123456781234123412341234567890ab" }));
    const f = setup(validate, refresh);
    expect((await f.service.getValidMcToken("account")).token).toBe("access");
    expect((await f.service.getValidMcToken("account")).token).toBe("renewed");
    expect(validate).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(f.db.client.account.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accessToken: "sealed-renewed" }) }));
  });
  it("coalesces simultaneous refreshes and releases the in-flight operation", async () => {
    let release!: () => void;
    const validate = vi.fn(() => new Promise<boolean>((resolve) => { release = () => resolve(true); }));
    const f = setup(validate);
    const a = f.service.getValidMcToken("account");
    const b = f.service.getValidMcToken("account");
    await Promise.resolve(); await Promise.resolve();
    expect(validate).toHaveBeenCalledTimes(1);
    release();
    expect(await a).toEqual(await b);
    const c = f.service.getValidMcToken("account");
    await Promise.resolve(); await Promise.resolve();
    expect(validate).toHaveBeenCalledTimes(2);
    release(); await c;
  });
  it("does not refresh credentials on a temporary validation failure", async () => {
    const f = setup(vi.fn().mockRejectedValue(new AuthNetworkError()));
    expect((await f.service.getValidMcToken("account")).token).toBe("access");
    expect(f.refresh).not.toHaveBeenCalled();
    expect(f.db.client.account.update).not.toHaveBeenCalled();
  });
});

describe("Yggdrasil validation status", () => {
  it.each([[200, true], [204, true], [401, false], [403, false]])("treats HTTP %i as %s", async (status, expected) => {
    const http = { postJson: vi.fn(async () => ({ status, body: undefined, headers: {} })) };
    const auth = new YggdrasilAuthService(http as never, "https://auth.example", makeLogger());
    expect(await auth.validate("access", "client")).toBe(expected);
  });
  it.each([429, 500, 502])("does not misclassify HTTP %i as an invalid token", async (status) => {
    const http = { postJson: vi.fn(async () => ({ status, body: undefined, headers: {} })) };
    const auth = new YggdrasilAuthService(http as never, "https://auth.example", makeLogger());
    await expect(auth.validate("access", "client")).rejects.toBeInstanceOf(AuthNetworkError);
  });
});
