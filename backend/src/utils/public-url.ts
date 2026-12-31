import dns from "node:dns/promises";
import net from "node:net";
import { ValidationError } from "../errors/index.js";

const BLOCKED_HOSTS = new Set(["localhost", "localhost.localdomain"]);

function isPrivateAddress(ip: string): boolean {
  if (net.isIP(ip) === 4) {
    const parts = ip.split(".").map((part) => Number(part));
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIP(ip) === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("fe80")) return true;
    if (normalized.startsWith("::ffff:")) return isPrivateAddress(normalized.slice(7));
    return false;
  }
  return true;
}

/**
 * Accepts only public HTTPS URLs. Used before downloading user-supplied
 * archives or switching to a custom upstream so the launcher cannot be pointed
 * at loopback, link-local, or RFC1918 hosts.
 */
export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ValidationError("地址不是有效的 URL");
  }
  if (url.protocol !== "https:") throw new ValidationError("只接受 HTTPS 地址");
  if (url.username || url.password) throw new ValidationError("地址不能包含用户名或密码");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new ValidationError("不允许访问本机或内网地址");
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new ValidationError("不允许访问本机或内网地址");
    return url;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new ValidationError("无法解析该地址的主机名");
  }
  if (records.length === 0 || records.some((record) => isPrivateAddress(record.address))) {
    throw new ValidationError("不允许访问本机或内网地址");
  }
  return url;
}

/** Normalizes a custom mirror base: HTTPS, public host, no trailing slash. */
export async function normalizePublicHttpsBase(raw: string): Promise<string> {
  const url = await assertPublicHttpsUrl(raw);
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}
