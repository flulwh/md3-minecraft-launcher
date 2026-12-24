import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:net";
import { pingServer, writeVarInt } from "../src/core/servers/server-ping.js";

function frame(payload: Buffer): Buffer {
  return Buffer.concat([writeVarInt(payload.length), payload]);
}

const STATUS_JSON = JSON.stringify({
  description: { text: "A Test Server" },
  players: { online: 3, max: 20 },
  version: { name: "1.18.2", protocol: 757 },
  favicon: "data:image/png;base64,AAAA",
});

let server: ReturnType<typeof createServer>;
let port = 0;

beforeAll(async () => {
  server = createServer((socket) => {
    let buf = Buffer.alloc(0);
    let handshakeSeen = false;
    socket.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      // read frames
      for (;;) {
        if (buf.length < 1) break;
        // parse varint length
        let len = 0, shift = 0, i = 0, byte = 0;
        do {
          if (i >= buf.length) return; // wait for more
          byte = buf[i++]!;
          len |= (byte & 0x7f) << shift;
          shift += 7;
        } while (byte & 0x80);
        if (buf.length - i < len) return; // wait
        buf = buf.subarray(i + len); // consume frame (ignore contents)
        if (!handshakeSeen) {
          handshakeSeen = true;
          continue;
        }
        const body = Buffer.concat([writeVarInt(0x00), Buffer.from(STATUS_JSON, "utf8")]);
        socket.write(frame(body));
        socket.end();
        return;
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (addr && typeof addr === "object") port = addr.port;
});

afterAll(() => {
  server?.close();
});

describe("pingServer", () => {
  it("parses status JSON from a mock server", async () => {
    const status = await pingServer("127.0.0.1", port);
    expect(status.online).toBe(true);
    expect(status.motd).toBe("A Test Server");
    expect(status.playersOnline).toBe(3);
    expect(status.playersMax).toBe(20);
    expect(status.versionName).toBe("1.18.2");
    expect(status.protocolVersion).toBe(757);
    expect(status.favicon).toBe("data:image/png;base64,AAAA");
    expect(status.latencyMs).not.toBeNull();
  });

  it("reports offline for a dead port", async () => {
    const status = await pingServer("127.0.0.1", 1);
    expect(status.online).toBe(false);
    expect(status.latencyMs).toBeNull();
  }, 10_000);

  it("builds correct varint", () => {
    expect(writeVarInt(0).equals(Buffer.from([0]))).toBe(true);
    expect(writeVarInt(127).equals(Buffer.from([0x7f]))).toBe(true);
    expect(writeVarInt(128).equals(Buffer.from([0x80, 0x01]))).toBe(true);
    expect(writeVarInt(757).equals(Buffer.from([0xf5, 0x05]))).toBe(true);
  });
});
