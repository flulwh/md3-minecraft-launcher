import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "node:net";
import { pingServer, writeString, writeVarInt } from "../src/core/servers/server-ping.js";

vi.mock("node:dns/promises", () => ({
  resolveSrv: vi.fn(async (hostname: string) => {
    if (hostname === "_minecraft._tcp.srv.example.test") {
      return [{ name: "127.0.0.1", port: srvPort, priority: 0, weight: 0 }];
    }
    throw Object.assign(new Error("querySrv ENOTFOUND"), { code: "ENOTFOUND" });
  }),
}));

function frame(payload: Buffer): Buffer {
  return Buffer.concat([writeVarInt(payload.length), payload]);
}

function readVarInt(buf: Buffer, offset: number): { value: number; offset: number } {
  let value = 0;
  let shift = 0;
  let i = offset;
  for (;;) {
    const byte = buf[i++]!;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, offset: i };
    shift += 7;
  }
}

const STATUS_JSON = JSON.stringify({
  description: { text: "A Test Server" },
  players: { online: 3, max: 20 },
  version: { name: "1.18.2", protocol: 757 },
  favicon: "data:image/png;base64,AAAA",
});

const LONG_JSON = JSON.stringify({
  description: [{ text: "Long " }, { text: "motd ".repeat(40) }],
  players: { online: 8, max: 40 },
  version: { name: "1.21.1", protocol: 767 },
});

let server: ReturnType<typeof createServer>;
let port = 0;
let srvPort = 0;
let lastHandshake: { protocol: number; host: string; port: number } | null = null;

function attachStatusServer(socket: import("node:net").Socket, json: string): void {
  let buf = Buffer.alloc(0);
  let handshakeSeen = false;
  socket.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 1) break;
      let len = 0;
      let shift = 0;
      let i = 0;
      let byte = 0;
      do {
        if (i >= buf.length) return;
        byte = buf[i++]!;
        len |= (byte & 0x7f) << shift;
        shift += 7;
      } while (byte & 0x80);
      if (buf.length - i < len) return;
      const packet = buf.subarray(i, i + len);
      buf = buf.subarray(i + len);
      if (!handshakeSeen) {
        handshakeSeen = true;
        const id = readVarInt(packet, 0);
        const protocol = readVarInt(packet, id.offset);
        const hostLen = readVarInt(packet, protocol.offset);
        const host = packet.subarray(hostLen.offset, hostLen.offset + hostLen.value).toString("utf8");
        const portOffset = hostLen.offset + hostLen.value;
        lastHandshake = { protocol: protocol.value === 0xffffffff ? -1 : protocol.value, host, port: packet.readUInt16BE(portOffset) };
        continue;
      }
      const packetId = readVarInt(packet, 0);
      if (packetId.value === 0x00) {
        const body = Buffer.concat([writeVarInt(0x00), writeString(json)]);
        socket.write(frame(body));
        continue;
      }
      if (packetId.value === 0x01) {
        socket.write(frame(packet));
      }
    }
  });
}

beforeAll(async () => {
  server = createServer((socket) => attachStatusServer(socket, STATUS_JSON));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (addr && typeof addr === "object") {
    port = addr.port;
    srvPort = addr.port;
  }
});

afterAll(() => {
  server?.close();
});

describe("pingServer", () => {
  it("parses a status response whose JSON is prefixed with a VarInt length", async () => {
    const status = await pingServer("127.0.0.1", port);
    expect(status.online).toBe(true);
    expect(status.error).toBeNull();
    expect(status.motd).toBe("A Test Server");
    expect(status.playersOnline).toBe(3);
    expect(status.playersMax).toBe(20);
    expect(status.versionName).toBe("1.18.2");
    expect(status.protocolVersion).toBe(757);
    expect(status.favicon).toBe("data:image/png;base64,AAAA");
    expect(status.latencyMs).not.toBeNull();
    expect(lastHandshake).toEqual({ protocol: -1, host: "127.0.0.1", port });
  });

  it("parses a status JSON longer than 127 bytes", async () => {
    const longServer = createServer((socket) => attachStatusServer(socket, LONG_JSON));
    await new Promise<void>((resolve) => longServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = longServer.address();
    const longPort = addr && typeof addr === "object" ? addr.port : 0;
    try {
      const status = await pingServer("127.0.0.1", longPort);
      expect(status.online).toBe(true);
      expect(status.playersOnline).toBe(8);
      expect(status.versionName).toBe("1.21.1");
      expect(status.motd?.startsWith("Long motd")).toBe(true);
    } finally {
      longServer.close();
    }
  });

  it("follows an SRV record when the port was omitted", async () => {
    const status = await pingServer("srv.example.test");
    expect(status.online).toBe(true);
    expect(status.host).toBe("srv.example.test");
    expect(status.port).toBe(25565);
    expect(lastHandshake?.host).toBe("srv.example.test");
    expect(lastHandshake?.port).toBe(port);
  });

  it("reads a legacy 1.6 ping when the modern handshake is rejected", async () => {
    const legacy = createServer((socket) => {
      socket.on("data", (chunk: Buffer) => {
        if (chunk[0] === 0xfe) {
          const text = "\u00a71\u000047\u00001.4.7\u0000Legacy Box\u00002\u00008";
          const payload = Buffer.alloc(text.length * 2);
          for (let i = 0; i < text.length; i += 1) payload.writeUInt16BE(text.charCodeAt(i), i * 2);
          const header = Buffer.alloc(3);
          header[0] = 0xff;
          header.writeUInt16BE(text.length, 1);
          socket.write(Buffer.concat([header, payload]));
          return;
        }
        socket.end();
      });
    });
    await new Promise<void>((resolve) => legacy.listen(0, "127.0.0.1", () => resolve()));
    const addr = legacy.address();
    const legacyPort = addr && typeof addr === "object" ? addr.port : 0;
    try {
      const status = await pingServer("127.0.0.1", legacyPort);
      expect(status.online).toBe(true);
      expect(status.motd).toBe("Legacy Box");
      expect(status.versionName).toBe("1.4.7");
      expect(status.playersOnline).toBe(2);
      expect(status.playersMax).toBe(8);
    } finally {
      legacy.close();
    }
  });

  it("reports offline for a dead port", async () => {
    const status = await pingServer("127.0.0.1", 1);
    expect(status.online).toBe(false);
    expect(status.latencyMs).toBeNull();
    expect(status.error).toBeTruthy();
  }, 10_000);

  it("builds correct varint", () => {
    expect(writeVarInt(0).equals(Buffer.from([0]))).toBe(true);
    expect(writeVarInt(127).equals(Buffer.from([0x7f]))).toBe(true);
    expect(writeVarInt(128).equals(Buffer.from([0x80, 0x01]))).toBe(true);
    expect(writeVarInt(757).equals(Buffer.from([0xf5, 0x05]))).toBe(true);
    expect(writeVarInt(-1).equals(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f]))).toBe(true);
  });
});
