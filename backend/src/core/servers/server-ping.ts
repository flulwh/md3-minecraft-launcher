import { Socket } from "node:net";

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
}

const PING_TIMEOUT_MS = 5_000;
const MAX_PACKET_LENGTH = 2_097_151;

export function writeVarInt(value: number): Buffer {
  const out: number[] = [];
  let v = value;
  for (;;) {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
    if (v === 0) break;
  }
  return Buffer.from(out);
}

/** Buffered packet reader over a TCP socket (bytes may arrive coalesced). */
class PacketReader {
  private buf = Buffer.alloc(0);
  private wake: (() => void) | null = null;

  constructor(private socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      const w = this.wake;
      this.wake = null;
      w?.();
    });
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
    });
  }

  private available(): number {
    return this.buf.length;
  }

  private take(n: number): Buffer {
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  async readExact(n: number): Promise<Buffer> {
    while (this.available() < n) {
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
      if ((byte & 0x80) === 0) return value;
      shift += 7;
      if (shift > 28) throw new Error("varint too large");
    }
  }

  async readPacket(): Promise<{ id: number; body: Buffer }> {
    const length = await this.readVarInt();
    if (length > MAX_PACKET_LENGTH) throw new Error("packet too large");
    const packet = await this.readExact(length);
    const id = packet[0]!;
    return { id, body: packet.subarray(1) };
  }
}

function collectText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    const extra = Array.isArray(obj.extra) ? obj.extra : [];
    const parts = extra.map(collectText).filter((t): t is string => t !== null);
    if (parts.length > 0) return parts.join("");
  }
  return null;
}

export async function pingServer(host: string, port = 25565, timeoutMs = PING_TIMEOUT_MS): Promise<ServerStatus> {
  const base: ServerStatus = { host, port, online: false, latencyMs: null, motd: null, favicon: null, playersOnline: null, playersMax: null, versionName: null, protocolVersion: null };
  return new Promise<ServerStatus>((resolve) => {
    const socket = new Socket();
    let settled = false;
    const started = Date.now();
    const finish = (status: ServerStatus) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(status);
    };
    socket.setTimeout(timeoutMs);
    socket.once("timeout", () => finish(base));
    socket.once("error", () => finish(base));
    socket.connect(port, host, () => {
      const hostBytes = Buffer.byteLength(host, "utf8");
      const handshakeBody = Buffer.concat([
        writeVarInt(0x00), // packet id: handshake
        writeVarInt(757), // protocol 1.18
        writeVarInt(hostBytes),
        Buffer.from(host, "utf8"),
        Buffer.from([port & 0xff, (port >>> 8) & 0xff]),
        writeVarInt(1), // next state: status
      ]);
      const handshakeFrame = Buffer.concat([writeVarInt(handshakeBody.length), handshakeBody]);
      const request = Buffer.concat([writeVarInt(1), writeVarInt(0x00)]);
      socket.write(handshakeFrame);
      socket.write(request);
      const reader = new PacketReader(socket);
      reader.readPacket().then(async ({ body }) => {
        const payload = body; // status response payload is the JSON (packet id byte already stripped)
        try {
          const json = JSON.parse(payload.toString("utf8")) as Record<string, unknown>;
          const players = json.players as Record<string, number> | undefined;
          const version = json.version as Record<string, unknown> | undefined;
          finish({
            ...base,
            online: true,
            latencyMs: Date.now() - started,
            motd: collectText(json.description) ?? collectText(json.motd),
            favicon: typeof json.favicon === "string" ? json.favicon : null,
            playersOnline: players && typeof players.online === "number" ? players.online : null,
            playersMax: players && typeof players.max === "number" ? players.max : null,
            versionName: version && typeof version.name === "string" ? version.name : null,
            protocolVersion: version && typeof version.protocol === "number" ? version.protocol : null,
          });
        } catch {
          finish(base);
        }
      }).catch(() => finish(base));
    });
  });
}
