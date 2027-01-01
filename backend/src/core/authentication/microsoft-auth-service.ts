import { AuthError, AuthNetworkError } from "../../errors/index.js";

/** Prism Launcher's public Azure application id. Users can override it in settings. */
export const DEFAULT_MICROSOFT_CLIENT_ID = "c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb";

export interface MicrosoftDeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  message: string;
}

export interface MicrosoftSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  profile: {
    id: string;
    name: string;
    skins: Array<{ url: string; model?: string }>;
    capes: Array<{ url: string }>;
  };
}

interface DeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number;
  interval?: number;
  message?: string;
  error?: string;
  error_description?: string;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

async function postForm(url: string, body: Record<string, string>): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "flu-launcher" },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new AuthNetworkError(err instanceof Error ? err.message : "Microsoft login network error");
  }
  return response.json().catch(() => ({}));
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "flu-launcher", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new AuthNetworkError(err instanceof Error ? err.message : "Microsoft login network error");
  }
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

export class MicrosoftAuthService {
  async startDeviceLogin(clientId: string): Promise<MicrosoftDeviceStart> {
    const json = await postForm("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode", {
      client_id: clientId,
      scope: "XboxLive.signin offline_access",
    }) as DeviceCodeResponse;
    if (!json.device_code || !json.user_code || !json.verification_uri) {
      throw new AuthError(json.error_description || json.error || "无法开始微软登录");
    }
    return {
      deviceCode: json.device_code,
      userCode: json.user_code,
      verificationUri: json.verification_uri,
      expiresIn: json.expires_in ?? 900,
      interval: json.interval ?? 5,
      message: json.message ?? `在浏览器打开 ${json.verification_uri} 并输入代码 ${json.user_code}`,
    };
  }

  /** Returns null while the user has not finished the browser step. */
  async pollDeviceLogin(clientId: string, deviceCode: string): Promise<MicrosoftSession | null> {
    const json = await postForm("https://login.microsoftonline.com/consumers/oauth2/v2.0/token", {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      client_id: clientId,
      device_code: deviceCode,
    }) as TokenResponse;
    if (json.error === "authorization_pending" || json.error === "slow_down") return null;
    if (!json.access_token || !json.refresh_token) {
      throw new AuthError(json.error_description || json.error || "微软登录失败");
    }
    return this.completeXboxLogin(json.access_token, json.refresh_token, json.expires_in ?? 3600);
  }

  async refresh(clientId: string, refreshToken: string): Promise<MicrosoftSession> {
    const json = await postForm("https://login.microsoftonline.com/consumers/oauth2/v2.0/token", {
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: refreshToken,
      scope: "XboxLive.signin offline_access",
    }) as TokenResponse;
    if (!json.access_token) {
      throw new AuthError(json.error_description || "微软登录已过期，请重新登录");
    }
    return this.completeXboxLogin(json.access_token, json.refresh_token || refreshToken, json.expires_in ?? 3600);
  }

  private async completeXboxLogin(msAccessToken: string, refreshToken: string, expiresIn: number): Promise<MicrosoftSession> {
    const xbox = await postJson("https://user.auth.xboxlive.com/user/authenticate", {
      Properties: {
        AuthMethod: "RPS",
        SiteName: "user.auth.xboxlive.com",
        RpsTicket: `d=${msAccessToken}`,
      },
      RelyingParty: "http://auth.xboxlive.com",
      TokenType: "JWT",
    });
    const xboxToken = (xbox.json as { Token?: string }).Token;
    if (xbox.status >= 400 || !xboxToken) throw new AuthError("Xbox Live 认证失败");

    const xsts = await postJson("https://xsts.auth.xboxlive.com/xsts/authorize", {
      Properties: { SandboxId: "RETAIL", UserTokens: [xboxToken] },
      RelyingParty: "rp://api.minecraftservices.com/",
      TokenType: "JWT",
    });
    const xstsBody = xsts.json as { Token?: string; DisplayClaims?: { xui?: Array<{ uhs?: string }> }; XErr?: number };
    const uhs = xstsBody.DisplayClaims?.xui?.[0]?.uhs;
    if (xsts.status >= 400 || !xstsBody.Token || !uhs) {
      throw new AuthError(xstsBody.XErr === 2148916233 ? "此微软账户没有 Xbox 档案" : "Xbox 安全令牌获取失败");
    }

    const mc = await postJson("https://api.minecraftservices.com/authentication/login_with_xbox", {
      identityToken: `XBL3.0 x=${uhs};${xstsBody.Token}`,
    });
    const mcToken = (mc.json as { access_token?: string; expires_in?: number }).access_token;
    if (mc.status >= 400 || !mcToken) throw new AuthError("无法用 Xbox 身份登录 Minecraft");

    let profileResponse: Response;
    try {
      profileResponse = await fetch("https://api.minecraftservices.com/minecraft/profile", {
        headers: { authorization: `Bearer ${mcToken}`, "user-agent": "flu-launcher" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new AuthNetworkError(err instanceof Error ? err.message : "无法读取 Minecraft 档案");
    }
    const profile = await profileResponse.json().catch(() => null) as {
      id?: string;
      name?: string;
      skins?: Array<{ url?: string; variant?: string }>;
      capes?: Array<{ url?: string }>;
      errorMessage?: string;
    } | null;
    if (!profileResponse.ok || !profile?.id || !profile.name) {
      throw new AuthError(profile?.errorMessage || "此微软账户没有 Minecraft Java 档案");
    }

    return {
      accessToken: mcToken,
      refreshToken,
      expiresAt: new Date(Date.now() + ((mc.json as { expires_in?: number }).expires_in ?? expiresIn) * 1000),
      profile: {
        id: profile.id.replace(/-/g, "").toLowerCase(),
        name: profile.name,
        skins: (profile.skins ?? []).flatMap((skin) => skin.url ? [{ url: skin.url, ...(skin.variant === "SLIM" ? { model: "slim" } : { model: "default" }) }] : []),
        capes: (profile.capes ?? []).flatMap((cape) => cape.url ? [{ url: cape.url }] : []),
      },
    };
  }
}
