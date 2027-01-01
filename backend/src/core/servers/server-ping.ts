import { resolveSrv } from "node:dns/promises";
import { isIP, Socket } from "node:net";

export interface ServerStatus {
  host: string;
  port: number;
  online: boolean;
  latencyMs: number | null;
  motd: string | null;
  favicon: string | null;
  playersOnline: number | null;
  playersMax: number | null;
  versionName: string | null;
  protocolVersion: number | null;
  error: string | null;
}

const PING_TIMEOUT_MS = 6_000;
const SRV_TIMEOUT_MS = 2_000;
const MAX_PACKET_LENGTH = 2_097_151;
const MAX_FAVICON_CHARS = 256_000;
/** Status ping protocol. -1 asks the server for its own version instead of claiming 1.18. */
const STATUS_PROTOCOL = -1;

export function writeVarInt(value: number): Buffer {
  const out: number[] = [];
  let v = value >>> 0;
  for (;;) {
    if ((v & ~0x7f) === 0) {
      out.push(v);
      return Buffer.from(out);
    }
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
}

export function writeString(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  return Buffer.concat([writeVarInt(bytes.length), bytes]);
}

function frame(body: Buffer): Buffer {
  return Buffer.concat([writeVarInt(body.length), body]);
}

function readVarIntAt(buf: Buffer, offset: number): { value: number; offset: number } {
  let value = 0;
  let shift = 0;
  let i = offset;
  for (;;) {
    if (i >= buf.length) throw new Error("truncated varint");
    const byte = buf[i]!;
    i += 1;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, offset: i };
    shift += 7;
    if (shift > 35) throw new Error("varint too large");
  }
}

/** Buffered packet reader over a TCP socket (bytes may arrive coalesced). */
class PacketReader {
  private buf = Buffer.alloc(0);
  private wake: (() => void) | null = null;
  private failure: Error | null = null;

  constructor(private socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.notify();
    });
    socket.on("error", (error) => this.fail(error instanceof Error ? error : new Error("socket error")));
    socket.on("timeout", () => this.fail(new Error("timeout")));
    socket.on("close", () => this.fail(new Error("closed")));
  }

  private notify(): void {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.notify();
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
    });
  }

  private take(n: number): Buffer {
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  async readExact(n: number): Promise<Buffer> {
    while (this.buf.length < n) {
      if (this.failure) throw this.failure;
      await this.wait();
    }
    return this.take(n);
  }

  async readVarInt(): Promise<number> {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = (await this.readExact(1))[0]!;
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value >>> 0;
      shift += 7;
      if (shift > 35) throw new Error("varint too large");
    }
  }

  async readPacket(): Promise<Buffer> {
    const length = await this.readVarInt();
    if (length <= 0 || length > MAX_PACKET_LENGTH) throw new Error("packet too large");
    return this.readExact(length);
  }
}

function stripCodes(value: string): string {
  return value.replace(/\u00a7./g, "");
}

function collectText(value: unknown): string | null {
  const raw = collectRawText(value);
  if (raw === null) return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return text.length > 0 ? text : null;
}

function collectRawText(value: unknown): string | null {
  if (typeof value === "string") {
    const text = stripCodes(value);
    return text.length > 0 ? text : null;
  }
  if (Array.isArray(value)) {
    const parts = value.map(collectRawText).filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join("") : null;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const head = typeof obj.text === "string" ? stripCodes(obj.text) : "";
    const extra = Array.isArray(obj.extra) ? obj.extra.map(collectRawText).filter((part): part is string => part !== null).join("") : "";
    const text = `${head}${extra}`;
    return text.length > 0 ? text : null;
  }
  return null;
}

function safeFavicon(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("data:image/png;base64,")) return null;
  if (value.length > MAX_FAVICON_CHARS) return null;
  return value;
}

function offline(host: string, port: number, error: string): ServerStatus {
  return {
    host,
    port,
    online: false,
    latencyMs: null,
    motd: null,
    favicon: null,
    playersOnline: null,
    playersMax: null,
    versionName: null,
    protocolVersion: null,
    error,
  };
}

function describeFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "找不到服务器地址";
  if (code === "ECONNREFUSED") return "连接被拒绝";
  if (code === "ECONNRESET") return "连接被重置";
  if (code === "ETIMEDOUT" || message === "timeout") return "连接超时";
  if (message === "closed") return "服务器关闭了连接";
  if (/parse|json|packet|varint|truncated|status/i.test(message)) return "服务器状态数据无法解析";
  return "无法读取服务器状态";
}

function parseStatusJson(packet: Buffer): Record<string, unknown> {
  const id = readVarIntAt(packet, 0);
  if (id.value !== 0) throw new Error("unexpected status packet");
  let jsonText: string;
  if (packet[id.offset] === 0x7b) {
    // Some test servers and a few proxies send the JSON without a string length.
    jsonText = packet.subarray(id.offset).toString("utf8");
  } else {
    const length = readVarIntAt(packet, id.offset);
    const end = length.offset + length.value;
    if (length.value < 0 || end > packet.length) throw new Error("truncated status json");
    jsonText = packet.subarray(length.offset, end).toString("utf8");
  }
  const parsed = JSON.parse(jsonText) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid status json");
  return parsed as Record<string, unknown>;
}

function statusFromJson(host: string, port: number, json: Record<string, unknown>, latencyMs: number): ServerStatus {
  const players = json.players && typeof json.players === "object" ? json.players as Record<string, unknown> : undefined;
  const version = json.version && typeof json.version === "object" ? json.version as Record<string, unknown> : undefined;
  return {
    host,
    port,
    online: true,
    latencyMs,
    motd: collectText(json.description) ?? collectText(json.motd),
    favicon: safeFavicon(json.favicon),
    playersOnline: players && typeof players.online === "number" ? players.online : null,
    playersMax: players && typeof players.max === "number" ? players.max : null,
    versionName: version && typeof version.name === "string" ? collectText(version.name) : null,
    protocolVersion: version && typeof version.protocol === "number" ? version.protocol : null,
    error: null,
  };
}

function connectTcp(host: string, port: number, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.setTimeout(0);
      socket.removeListener("timeout", onTimeout);
      socket.removeListener("error", onError);
      if (error) {
        socket.destroy();
        reject(error);
        return;
      }
      resolve(socket);
    };
    const onTimeout = () => finish(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }));
    const onError = (error: Error) => finish(error);
    socket.setTimeout(timeoutMs);
    socket.once("timeout", onTimeout);
    socket.once("error", onError);
    socket.connect(port, host, () => finish());
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolveConnectTarget(host: string, port?: number): Promise<{ connectHost: string; connectPort: number }> {
  if (port !== undefined || isIP(host) !== 0) {
    return { connectHost: host, connectPort: port ?? 25565 };
  }
  try {
    const records = await withTimeout(resolveSrv(`_minecraft._tcp.${host}`), SRV_TIMEOUT_MS);
    const picked = records
      .filter((record) => record.name && record.port > 0 && record.port <= 65535)
      .sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0];
    if (picked) {
      return { connectHost: picked.name.replace(/\.$/, ""), connectPort: picked.port };
    }
  } catch {
    // No SRV record, or lookup failed. Fall back to the default Minecraft port.
  }
  return { connectHost: host, connectPort: 25565 };
}

function handshakePacket(host: string, port: number): Buffer {
  const portBytes = Buffer.alloc(2);
  portBytes.writeUInt16BE(port);
  const body = Buffer.concat([
    writeVarInt(0x00),
    writeVarInt(STATUS_PROTOCOL),
    writeString(host),
    portBytes,
    writeVarInt(1),
  ]);
  return frame(body);
}

async function pingModern(displayHost: string, displayPort: number, connectHost: string, connectPort: number, timeoutMs: number): Promise<ServerStatus> {
  const started = Date.now();
  const socket = await connectTcp(connectHost, connectPort, timeoutMs);
  const reader = new PacketReader(socket);
  socket.setTimeout(timeoutMs);
  try {
    socket.write(handshakePacket(displayHost, connectPort));
    socket.write(frame(writeVarInt(0x00)));
    const statusPacket = await withTimeout(reader.readPacket(), timeoutMs);
    const json = parseStatusJson(statusPacket);
    let latencyMs = Date.now() - started;
    try {
      const payload = Buffer.alloc(8);
      payload.writeBigInt64BE(BigInt(Date.now()));
      const pingStarted = Date.now();
      socket.write(frame(Buffer.concat([writeVarInt(0x01), payload])));
      const pong = await withTimeout(reader.readPacket(), Math.min(1_500, timeoutMs));
      const pongId = readVarIntAt(pong, 0);
      if (pongId.value === 1) latencyMs = Date.now() - pingStarted;
    } catch {
      // Status already succeeded. Keep the status round-trip if the server skips pong.
    }
    return statusFromJson(displayHost, displayPort, json, latencyMs);
  } finally {
    socket.destroy();
  }
}

function parseLegacyPayload(text: string): { motd: string | null; versionName: string | null; protocolVersion: number | null; playersOnline: number | null; playersMax: number | null } {
  if (text.startsWith("\u00a71\u0000")) {
    const parts = text.split("\u0000");
    const protocol = Number.parseInt(parts[1] ?? "", 10);
    const online = Number.parseInt(parts[4] ?? "", 10);
    const max = Number.parseInt(parts[5] ?? "", 10);
    return {
      motd: parts[3] ? stripCodes(parts[3]) : null,
      versionName: parts[2] ? stripCodes(parts[2]) : null,
      protocolVersion: Number.isFinite(protocol) ? protocol : null,
      playersOnline: Number.isFinite(online) ? online : null,
      playersMax: Number.isFinite(max) ? max : null,
    };
  }
  const parts = text.split("\u00a7");
  const online = Number.parseInt(parts[1] ?? "", 10);
  const max = Number.parseInt(parts[2] ?? "", 10);
  return {
    motd: parts[0] ? stripCodes(parts[0]) : null,
    versionName: null,
    protocolVersion: null,
    playersOnline: Number.isFinite(online) ? online : null,
    playersMax: Number.isFinite(max) ? max : null,
  };
}

async function pingLegacy(displayHost: string, displayPort: number, connectHost: string, connectPort: number, timeoutMs: number): Promise<ServerStatus> {
  const started = Date.now();
  const socket = await connectTcp(connectHost, connectPort, timeoutMs);
  const reader = new PacketReader(socket);
  socket.setTimeout(timeoutMs);
  try {
    socket.write(Buffer.from([0xfe, 0x01]));
    const header = await withTimeout(reader.readExact(3), timeoutMs);
    if (header[0] !== 0xff) throw new Error("unexpected legacy status");
    const chars = header.readUInt16BE(1);
    if (chars <= 0 || chars > 512) throw new Error("legacy status too large");
    const payload = await withTimeout(reader.readExact(chars * 2), timeoutMs);
    const parsed = parseLegacyPayload(swapUtf16(payload));
    return {
      host: displayHost,
      port: displayPort,
      online: true,
      latencyMs: Date.now() - started,
      motd: parsed.motd,
      favicon: null,
      playersOnline: parsed.playersOnline,
      playersMax: parsed.playersMax,
      versionName: parsed.versionName,
      protocolVersion: parsed.protocolVersion,
      error: null,
    };
  } finally {
    socket.destroy();
  }
}

function swapUtf16(payload: Buffer): string {
  const swapped = Buffer.alloc(payload.length);
  for (let i = 0; i + 1 < payload.length; i += 2) {
    swapped[i] = payload[i + 1]!;
    swapped[i + 1] = payload[i]!;
  }
  return swapped.toString("utf16le");
}

/**
 * Minecraft Server List Ping.
 * `port` omitted means the user did not type a port, so `_minecraft._tcp` SRV is tried first.
 */
export async function pingServer(host: string, port?: number, timeoutMs = PING_TIMEOUT_MS): Promise<ServerStatus> {
  const displayPort = port ?? 25565;
  let connectHost = host;
  let connectPort = displayPort;
  try {
    const target = await resolveConnectTarget(host, port);
    connectHost = target.connectHost;
    connectPort = target.connectPort;
  } catch (error) {
    return offline(host, displayPort, describeFailure(error));
  }

  try {
    return await pingModern(host, displayPort, connectHost, connectPort, timeoutMs);
  } catch (modernError) {
    try {
      return await pingLegacy(host, displayPort, connectHost, connectPort, Math.min(timeoutMs, 4_000));
    } catch {
      return offline(host, displayPort, describeFailure(modernError));
    }
  }
}
