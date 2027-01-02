const INSTANCE_FLAG = "--instance=";
/** Instance ids are cuids; the strict charset keeps them safe in argv and in script. */
const INSTANCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_SYSTEM_LINKS = new Set(["ms-settings:network-proxy"]);

export function isInstanceId(value: unknown): value is string {
  return typeof value === "string" && INSTANCE_ID.test(value);
}

export function instanceArg(id: string): string {
  if (!isInstanceId(id)) throw new Error("实例编号无效");
  return `${INSTANCE_FLAG}${id}`;
}

/** Finds the instance requested on the command line; Chromium may reorder switches. */
export function instanceFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv) {
    if (!arg.startsWith(INSTANCE_FLAG)) continue;
    const id = arg.slice(INSTANCE_FLAG.length);
    return isInstanceId(id) ? id : null;
  }
  return null;
}

export function instanceHash(id: string): string {
  if (!isInstanceId(id)) throw new Error("实例编号无效");
  return `#/instances/${id}`;
}

export function shortcutFileName(name: unknown): string {
  const cleaned = (typeof name === "string" ? name : "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .slice(0, 120)
    .replace(/[. ]+$/, "")
    .trim();
  if (!cleaned) return "flu 实例.lnk";
  return `${/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned}.lnk`;
}

export function isAllowedExternalUrl(url: unknown): url is string {
  return typeof url === "string" && (/^https?:\/\//.test(url) || ALLOWED_SYSTEM_LINKS.has(url));
}
