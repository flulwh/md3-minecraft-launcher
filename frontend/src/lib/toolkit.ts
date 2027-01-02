import type { ContentEntry, HistorySession, InstanceDto, LiveSession } from "../api/types";
import type { JvmPreset } from "../stores/workspaceStore";

export function downloadText(fileName: string, text: string, mime = "text/plain;charset=utf-8"): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---- server address -------------------------------------------------------

export interface ParsedServer {
  host: string;
  port: number;
  display: string;
  isLocal: boolean;
  isIp: boolean;
  likelySrv: boolean;
}

export function parseServerAddress(raw: string): ParsedServer | { error: string } {
  let value = raw.trim().replace(/^minecraft:\/\//i, "").replace(/\s+/g, "");
  if (!value) return { error: "请输入服务器地址" };
  value = value.replace(/\/.*$/, "");
  let host = value;
  let port = 25565;

  if (value.startsWith("[")) {
    const close = value.indexOf("]");
    if (close < 0) return { error: "IPv6 地址缺少右括号" };
    host = value.slice(1, close);
    const rest = value.slice(close + 1);
    if (rest.startsWith(":")) {
      const parsed = Number(rest.slice(1));
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return { error: "端口应为 1–65535" };
      port = parsed;
    }
  } else {
    const colonCount = (value.match(/:/g) ?? []).length;
    if (colonCount > 1) {
      return { error: "IPv6 地址请使用 [地址]:端口 的形式" };
    }
    if (colonCount === 1) {
      const [left, right] = value.split(":");
      host = left ?? "";
      const parsed = Number(right ?? "");
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return { error: "端口应为 1–65535" };
      port = parsed;
    }
  }

  if (!host || /[^\w.\-:]/u.test(host)) return { error: "主机名包含不支持的字符" };
  const local = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)$/i.test(host);
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
  const likelySrv = !local && !isIp && port === 25565;
  return {
    host,
    port,
    display: `${host.includes(":") ? `[${host}]` : host}:${port}`,
    isLocal: local,
    isIp,
    likelySrv,
  };
}

// ---- JVM presets ----------------------------------------------------------

export function gcArgs(gc: JvmPreset["garbageCollector"]): string[] {
  switch (gc) {
    case "zgc":
      return ["-XX:+UseZGC", "-XX:+ZGenerational"];
    case "shenandoah":
      return ["-XX:+UseShenandoahGC"];
    case "parallel":
      return ["-XX:+UseParallelGC"];
    case "serial":
      return ["-XX:+UseSerialGC"];
    default:
      return ["-XX:+UseG1GC", "-XX:+ParallelRefProcEnabled", "-XX:MaxGCPauseMillis=200"];
  }
}

export function buildJvmArgs(preset: Pick<JvmPreset, "minMb" | "maxMb" | "garbageCollector" | "extraArgs">): string[] {
  return [...new Set([
    `-Xms${preset.minMb}M`,
    `-Xmx${preset.maxMb}M`,
    ...gcArgs(preset.garbageCollector),
    ...preset.extraArgs.map((arg) => arg.trim()).filter(Boolean),
  ])];
}

export function recommendMemory(input: {
  minecraftVersion: string;
  modCount: number;
  hasShaders: boolean;
  heavy?: boolean;
}): { minMb: number; maxMb: number; label: string; reason: string } {
  const [major, minor] = input.minecraftVersion.split(".").map(Number);
  let max = 2048;
  if ((major ?? 1) > 1 || (minor ?? 0) >= 18) max += 512;
  max += Math.ceil(input.modCount / 25) * 512;
  if (input.hasShaders) max += 512;
  if (input.heavy) max += 1024;
  max = Math.max(2048, Math.min(12288, Math.round(max / 512) * 512));
  const min = Math.max(1024, Math.round(max / 2 / 512) * 512);
  const label = max <= 3072 ? "轻量" : max <= 6144 ? "标准" : max <= 8192 ? "大型整合包" : "超大型整合包";
  const reason = `Minecraft ${input.minecraftVersion} 基线 2048 MB，${input.modCount} 个 Mod 与${input.hasShaders ? "光影" : "原版画面"}修正后建议 ${max} MB。`;
  return { minMb: min, maxMb: max, label, reason };
}

// ---- crash log analyzer ---------------------------------------------------

export interface CrashFinding {
  id: string;
  severity: "fatal" | "warning" | "info";
  title: string;
  detail: string;
  fix: string;
}

const CRASH_RULES: Array<{ id: string; pattern: RegExp; severity: CrashFinding["severity"]; title: string; detail: string; fix: string }> = [
  {
    id: "oom",
    pattern: /OutOfMemoryError|Java heap space|GC overhead limit exceeded/i,
    severity: "fatal",
    title: "Java 堆内存不足",
    detail: "游戏在分配对象时耗尽了 -Xmx 指定的堆空间，常见于大型整合包或区块加载过载。",
    fix: "把最大内存提高 1–2 GB，关闭占用内存的光影或减少同时加载的 Mod；不要超过物理内存的 60%。",
  },
  {
    id: "mixin",
    pattern: /Mixin apply failed|MixinApplyError|mixin\.injection|InvalidMixinException/i,
    severity: "fatal",
    title: "Mixin 注入失败",
    detail: "某个 Mod 的 Mixin 与当前加载器、Minecraft 版本或另一个 Mod 的注入目标冲突。",
    fix: "查看错误上方最后一个 Mod 名，先单独禁用它；确认所有 Mod 都适配当前 Minecraft 与加载器版本。",
  },
  {
    id: "missing-dep",
    pattern: /NoClassDefFoundError|ClassNotFoundException|Missing or unsupported mandatory dependencies|requires .* which is missing/i,
    severity: "fatal",
    title: "缺少前置 Mod 或依赖",
    detail: "运行时找不到某个类或声明的前置项目，通常是漏装 Fabric API / Kotlin / 库文件。",
    fix: "在市场详情页安装所列前置；或从整合包 manifest 重新补全 libraries 与 mods。",
  },
  {
    id: "duplicate-mod",
    pattern: /Duplicate mods found|duplicate mod|two mods with the same id/i,
    severity: "warning",
    title: "检测到重复 Mod",
    detail: "同一个 Mod 存在多个版本或复制文件，加载器无法决定使用哪一个。",
    fix: "用工作室的「Mod 冲突扫描」找出同名前缀文件，只保留与当前版本匹配的一份。",
  },
  {
    id: "java-version",
    pattern: /UnsupportedClassVersionError|class file version|requires Java (\d+)|Java 17|Java 21/i,
    severity: "fatal",
    title: "Java 版本不匹配",
    detail: "当前 Java 主版本低于或高于游戏/加载器要求，类文件无法加载。",
    fix: "在设置 → Java 中扫描运行时，并为该实例选择匹配的 Java 17（1.18–1.20.4）或 Java 21（1.20.5+）。",
  },
  {
    id: "glfw",
    pattern: /GLFW error|Failed to create window|OpenGL|Pixel format|WGL/i,
    severity: "fatal",
    title: "图形驱动或窗口创建失败",
    detail: "游戏无法创建 OpenGL 上下文，可能是显卡驱动、远程桌面或强制独显设置导致。",
    fix: "更新显卡驱动；笔记本切换到独显运行；远程桌面环境改用本地会话或软件渲染。",
  },
  {
    id: "natives",
    pattern: /UnsatisfiedLinkError|lwjgl.*\.dll|Failed to locate library|zip END header/i,
    severity: "fatal",
    title: "本地库缺失或文件损坏",
    detail: "natives 解压失败，或某个 jar 下载不完整（常见于网络中断）。",
    fix: "对实例执行「修复」重新校验并下载核心文件；删除损坏的 libraries 后重启。",
  },
  {
    id: "auth",
    pattern: /AuthenticationException|Invalid credentials|401|403|Failed to verify username/i,
    severity: "warning",
    title: "账户验证失败",
    detail: "认证服务器拒绝了本次登录，可能是令牌过期或外置登录服务不可用。",
    fix: "在账户页重新登录；离线账户仅能进入离线/局域网服务器。",
  },
  {
    id: "port",
    pattern: /Address already in use|Failed to bind|Port .* in use/i,
    severity: "warning",
    title: "端口被占用",
    detail: "另一个进程占用了游戏或服务端需要监听的端口。",
    fix: "关闭重复启动的游戏实例或占用端口的程序，再重新启动。",
  },
  {
    id: "watchdog",
    pattern: /Server thread dump|Watchdog|Timed out|A single server tick took/i,
    severity: "warning",
    title: "服务端线程超时 / 卡死",
    detail: "游戏主线程长时间无响应，常见于实体过多、区块生成压力或死循环 Mod。",
    fix: "降低模拟距离、移除近期新增 Mod，并查看 watchdog 线程栈定位卡住的 Mod。",
  },
  {
    id: "shader",
    pattern: /Iris|OptiFine|shaderpack|Shaders? (?:failed|error)/i,
    severity: "info",
    title: "光影相关错误",
    detail: "日志提到了光影加载器或光影包，可能是光影与显卡/Mod 组合不兼容。",
    fix: "先禁用光影验证是否为根因；更新 Iris/OptiFine 与光影包到匹配版本。",
  },
];

export function analyzeCrashLog(raw: string): CrashFinding[] {
  const text = raw.trim();
  if (!text) return [];
  const findings: CrashFinding[] = [];
  for (const rule of CRASH_RULES) {
    if (rule.pattern.test(text)) {
      findings.push({
        id: rule.id,
        severity: rule.severity,
        title: rule.title,
        detail: rule.detail,
        fix: rule.fix,
      });
    }
  }
  if (findings.length === 0) {
    return [
      {
        id: "unknown",
        severity: "info",
        title: "未匹配到已知错误签名",
        detail: "日志没有命中内置的崩溃规则库，仍可通过搜索第一个 Exception 或 Caused by 找到根因。",
        fix: "复制完整日志到 mclo.gs 分享，并附上 Minecraft 版本、加载器、Mod 列表与 Java 版本。",
      },
    ];
  }
  const rank = { fatal: 0, warning: 1, info: 2 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// ---- log redaction --------------------------------------------------------

export function redactLog(raw: string): { text: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  const apply = (label: string, pattern: RegExp, replacement: string): void => {
    const matches = raw.match(pattern);
    if (matches?.length) counts[label] = (counts[label] ?? 0) + matches.length;
    raw = raw.replace(pattern, replacement);
  };
  apply("访问令牌", /(accessToken|refreshToken|clientToken|Authorization|Bearer)(["'\s:=]+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1$2[redacted]");
  apply("邮箱", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
  apply("UUID", /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[uuid]");
  apply("IPv4", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]");
  apply("家目录", /(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[^\\/\s"']+/g, "[home]");
  apply("会话 ID", /\b(sessionId|session|pid)["'\s:=]+\d{2,}\b/gi, "$1=[redacted]");
  return { text: raw, counts };
}

// ---- offline UUID (MD5 v3, same as Java's UUID.nameUUIDFromBytes) ---------

function md5(bytes: Uint8Array): Uint8Array {
  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const k = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 2 ** 32), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const rotl = (value: number, shift: number): number => ((value << shift) | (value >>> (32 - shift))) >>> 0;

  for (let offset = 0; offset < paddedLength; offset += 64) {
    const m = Array.from({ length: 16 }, (_, i) => view.getUint32(offset + i * 4, true));
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const tmp = d;
      d = c;
      c = b;
      b = (b + rotl((a + f + (k[i] ?? 0) + (m[g] ?? 0)) >>> 0, s[i] ?? 0)) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

export function offlineUuid(name: string): string {
  const input = new TextEncoder().encode(`OfflinePlayer:${name.trim()}`);
  const hash = md5(input);
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x30;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---- Minecraft formatting codes ------------------------------------------

export interface FormatSegment {
  text: string;
  color: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  obfuscated: boolean;
}

const MC_COLORS: Record<string, string> = {
  "0": "#000000", "1": "#0000aa", "2": "#00aa00", "3": "#00aaaa",
  "4": "#aa0000", "5": "#aa00aa", "6": "#ffaa00", "7": "#aaaaaa",
  "8": "#555555", "9": "#5555ff", a: "#55ff55", b: "#55ffff",
  c: "#ff5555", d: "#ff55ff", e: "#ffff55", f: "#ffffff",
};

export function parseMinecraftColors(input: string): FormatSegment[] {
  const segments: FormatSegment[] = [];
  let current = { color: null as string | null, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
  let buffer = "";
  const flush = (): void => {
    if (!buffer) return;
    segments.push({ text: buffer, ...current });
    buffer = "";
  };
  for (let i = 0; i < input.length; i++) {
    const char = input[i] ?? "";
    if ((char === "&" || char === "§") && i + 1 < input.length) {
      const code = (input[++i] ?? "").toLowerCase();
      flush();
      if (MC_COLORS[code]) {
        current = { ...current, color: MC_COLORS[code] };
      } else if (code === "l") current.bold = true;
      else if (code === "o") current.italic = true;
      else if (code === "n") current.underline = true;
      else if (code === "m") current.strike = true;
      else if (code === "k") current.obfuscated = true;
      else if (code === "r") current = { color: null, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
      continue;
    }
    buffer += char;
  }
  flush();
  if (segments.length === 0) segments.push({ text: input, color: null, bold: false, italic: false, underline: false, strike: false, obfuscated: false });
  return segments;
}

// ---- mod conflict scanner -------------------------------------------------

export interface ModConflict {
  key: string;
  fileName: string;
  entries: ContentEntry[];
  kind: "version" | "duplicate" | "known";
  detail: string;
}

const INCOMPATIBLE_PAIRS: Array<[RegExp, RegExp, string]> = [
  [/optifine/i, /sodium/i, "OptiFine 与 Sodium 同时安装会争夺渲染管线"],
  [/optifine/i, /iris/i, "OptiFine 与 Iris 只能保留一个光影加载器"],
  [/fabric-api/i, /quilted-fabric-api/i, "Fabric API 与 Quilted Fabric API 可能重复提供同一模块"],
  [/sodium/i, /embeddium/i, "Sodium 与 Embeddium 是互斥的渲染优化实现"],
];

export function normalizeModName(fileName: string): string {
  let base = fileName.toLowerCase().replace(/\.disabled$/i, "").replace(/\.jar$/i, "");
  base = base.replace(/\((\d+)\)$/, "");
  base = base.replace(/[-_](fabric|forge|neoforge|quilt|common|universal|mc\d+[\d.]*)$/i, "");
  base = base.replace(/[-_ ]?v?\d+(\.\d+)+(?:[-+][a-z0-9.-]+)?$/i, "");
  base = base.replace(/[-_ ]?\d+\.\d+.*$/i, "");
  return base.replace(/[-_]+/g, "-").replace(/^-|-$/g, "");
}

export function scanModConflicts(entries: ContentEntry[]): ModConflict[] {
  const groups = new Map<string, ContentEntry[]>();
  for (const entry of entries) {
    const key = normalizeModName(entry.fileName);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  }
  const conflicts: ModConflict[] = [];
  for (const [key, group] of groups) {
    const first = group[0];
    if (first && group.length > 1) {
      const disabled = group.filter((entry) => !entry.enabled).length;
      const firstName = first.fileName.replace(/\.disabled$/i, "").toLowerCase();
      conflicts.push({
        key,
        fileName: first.fileName,
        entries: group,
        kind: group.every((entry) => entry.fileName.replace(/\.disabled$/i, "").toLowerCase() === firstName) ? "duplicate" : "version",
        detail: `${group.length} 个文件共享同一 Mod 标识${disabled > 0 ? `，其中 ${disabled} 个已禁用` : ""}`,
      });
    }
  }
  for (const [left, right, reason] of INCOMPATIBLE_PAIRS) {
    const a = entries.find((entry) => left.test(entry.fileName));
    const b = entries.find((entry) => right.test(entry.fileName));
    if (a && b) {
      conflicts.push({
        key: `${a.fileName}::${b.fileName}`,
        fileName: a.fileName,
        entries: [a, b],
        kind: "known",
        detail: reason,
      });
    }
  }
  return conflicts;
}

// ---- manifests / reports --------------------------------------------------

export function buildModpackManifest(instance: InstanceDto, mods: ContentEntry[], notes: string): string {
  return JSON.stringify(
    {
      formatVersion: 1,
      generatedAt: new Date().toISOString(),
      name: instance.name,
      minecraftVersion: instance.minecraftVersion,
      loader: instance.loader,
      loaderVersion: instance.loaderVersion,
      notes: notes || undefined,
      mods: mods.map((mod) => ({
        fileName: mod.fileName,
        size: mod.size,
        enabled: mod.enabled,
      })),
    },
    null,
    2,
  );
}

export function buildInstanceReport(instance: InstanceDto, notes: string, collections: string[]): string {
  const lines = [
    `# ${instance.name}`,
    "",
    `- Minecraft：${instance.minecraftVersion}`,
    `- 加载器：${instance.loader}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ""}`,
    `- 内存：${instance.memoryMinMb ?? "自动"}–${instance.memoryMaxMb} MB`,
    `- 状态：${instance.status}`,
    `- 游戏目录：\`${instance.gameDir}\``,
    `- 创建时间：${new Date(instance.createdAt).toLocaleString("zh-CN")}`,
    `- 最后安装：${instance.installedAt ? new Date(instance.installedAt).toLocaleString("zh-CN") : "未安装"}`,
    `- 标签：${instance.tags.length ? instance.tags.map((tag) => `#${tag}`).join(" ") : "无"}`,
    `- 集合：${collections.length ? collections.join("、") : "无"}`,
    "",
    "## 启动配置",
    "",
    `- Java：${instance.javaPath ?? "自动选择"}`,
    `- 窗口：${instance.fullscreen ? "全屏" : `${instance.width ?? "默认"}×${instance.height ?? "默认"}`}`,
    `- 服务器：${instance.serverIp ?? "无"}`,
    `- JVM 参数：${instance.jvmArgs.length ? instance.jvmArgs.join(" ") : "无"}`,
    "",
    "## 备注",
    "",
    notes || "_暂无备注_",
    "",
    `> 由 flu launcher 于 ${new Date().toLocaleString("zh-CN")} 生成`,
  ];
  return lines.join("\n");
}

// ---- playtime analytics ---------------------------------------------------

export type SessionLike = Pick<HistorySession, "instanceId" | "startedAt" | "endedAt"> & { status?: string };

export interface DayBucket {
  key: string;
  label: string;
  ms: number;
  sessions: number;
}

export interface PlaytimeStats {
  totalMs: number;
  sessions: number;
  averageMs: number;
  longestMs: number;
  activeDays: number;
  byInstance: Array<{ instanceId: string; ms: number; sessions: number }>;
  days: DayBucket[];
}

export function sessionDuration(session: { startedAt: string; endedAt: string | null; status?: string }, now = Date.now()): number {
  const start = new Date(session.startedAt).getTime();
  const end = session.endedAt ? new Date(session.endedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, end - start);
}

const localDayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function playtimeStats(
  history: SessionLike[],
  live: LiveSession[],
  now = Date.now(),
  days = 14,
): PlaytimeStats {
  const all = [
    ...history.map((session) => ({
      instanceId: session.instanceId,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      status: session.status,
    })),
    ...live
      .filter((session) => ["starting", "running", "stopping"].includes(session.status))
      .map((session) => ({
        instanceId: session.instanceId,
        startedAt: new Date(session.startedAtMs).toISOString(),
        endedAt: null,
        status: session.status,
      })),
  ];
  const byInstance = new Map<string, { ms: number; sessions: number }>();
  const dayMap = new Map<string, { ms: number; sessions: number }>();
  let totalMs = 0;
  let longestMs = 0;
  let counted = 0;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const buckets: DayBucket[] = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() - offset);
    const key = localDayKey(date);
    buckets.push({
      key,
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      ms: 0,
      sessions: 0,
    });
    dayMap.set(key, { ms: 0, sessions: 0 });
  }

  for (const session of all) {
    const duration = sessionDuration(session, now);
    if (duration <= 0) continue;
    counted += 1;
    totalMs += duration;
    longestMs = Math.max(longestMs, duration);
    const current = byInstance.get(session.instanceId) ?? { ms: 0, sessions: 0 };
    current.ms += duration;
    current.sessions += 1;
    byInstance.set(session.instanceId, current);
    const key = localDayKey(new Date(session.startedAt));
    const bucket = dayMap.get(key);
    if (bucket) {
      bucket.ms += duration;
      bucket.sessions += 1;
    }
  }

  const daysWithPlay = [...dayMap.values()].filter((day) => day.sessions > 0).length;
  return {
    totalMs,
    sessions: counted,
    averageMs: counted > 0 ? Math.round(totalMs / counted) : 0,
    longestMs,
    activeDays: daysWithPlay,
    byInstance: [...byInstance.entries()]
      .map(([instanceId, value]) => ({ instanceId, ...value }))
      .sort((a, b) => b.ms - a.ms),
    days: buckets.map((bucket) => ({ ...bucket, ...(dayMap.get(bucket.key) ?? {}) })),
  };
}

export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 分钟";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

export function fmtTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}
