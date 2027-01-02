import { isIP } from "node:net";
import type { Dispatcher } from "undici";
import { loadUndici } from "./undici-lazy.js";
import { ValidationError } from "../../errors/index.js";

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (isIP(host) === 4) return host.startsWith("127.") || host === "0.0.0.0";
  if (isIP(host) === 6) {
    return host === "::1" || host === "::" || /^::ffff:(127\.|7f[0-9a-f]{2}:)/.test(host);
  }
  return false;
}

/** Accepts `host:port` or an http(s) URL; rejects anything undici cannot use. */
export function normalizeProxyUrl(raw: string): string {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    throw new ValidationError("代理地址无效，示例：http://127.0.0.1:7890");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) {
    throw new ValidationError("仅支持 HTTP/HTTPS 代理，示例：http://127.0.0.1:7890");
  }
  return url.toString();
}

function createRoutingDispatcher(uri: string): Dispatcher {
  const { Agent, Dispatcher, ProxyAgent } = loadUndici();

  /** Sends traffic through the proxy except for loopback destinations. */
  class RoutingDispatcher extends Dispatcher {
    private readonly direct = new Agent();
    private readonly proxied: InstanceType<typeof ProxyAgent>;

    constructor(uri: string) {
      super();
      this.proxied = new ProxyAgent({ uri });
    }

    override dispatch(opts: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler): boolean {
      const host = opts.origin ? new URL(opts.origin).hostname : "";
      return (isLoopbackHost(host) ? this.direct : this.proxied).dispatch(opts, handler);
    }

    override close(): Promise<void>;
    override close(callback: () => void): void;
    override close(callback?: () => void): Promise<void> | void {
      const done = Promise.all([this.direct.close(), this.proxied.close()]).then(() => undefined);
      if (callback) { void done.then(callback, callback); return; }
      return done;
    }

    override destroy(): Promise<void>;
    override destroy(err: Error | null): Promise<void>;
    override destroy(callback: () => void): void;
    override destroy(err: Error | null, callback: () => void): void;
    override destroy(errOrCb?: Error | null | (() => void), cb?: () => void): Promise<void> | void {
      const callback = typeof errOrCb === "function" ? errOrCb : cb;
      const err = typeof errOrCb === "function" ? null : errOrCb ?? null;
      const done = Promise.all([this.direct.destroy(err), this.proxied.destroy(err)]).then(() => undefined);
      if (callback) { void done.then(callback, callback); return; }
      return done;
    }
  }

  return new RoutingDispatcher(uri);
}

let original: Dispatcher | null = null;
let active: Dispatcher | null = null;
let activeUrl: string | null = null;

export function activeProxy(): string | null {
  return activeUrl;
}

/**
 * Installs (or clears) the process-wide proxy. The global dispatcher serves
 * both undici's `request()` used by HttpClient and Node's global `fetch`.
 */
export function applyProxy(raw: string | null): void {
  const url = raw?.trim() ? normalizeProxyUrl(raw) : null;
  if (url === activeUrl) return;
  const { getGlobalDispatcher, setGlobalDispatcher } = loadUndici();
  const previous = active;
  if (url) {
    const next = createRoutingDispatcher(url);
    original ??= getGlobalDispatcher();
    active = next;
    setGlobalDispatcher(next);
  } else {
    if (original) setGlobalDispatcher(original);
    active = null;
    original = null;
  }
  activeUrl = url;
  // Graceful close lets in-flight downloads finish.
  void previous?.close().catch(() => undefined);
}
