import { describe, expect, it } from "vitest";
import { mapTerracottaState, normalizePlayerName, normalizeRoomCode } from "../src/core/terracotta/terracotta-service.js";

describe("terracotta helpers", () => {
  it("accepts a Terracotta room code and rejects an address", () => {
    expect(normalizeRoomCode("u/5a27-1c13-p3t0-185f")).toBe("U/5A27-1C13-P3T0-185F");
    expect(normalizeRoomCode("来玩：U/5A27-1C13-P3T0-185F！")).toBe("U/5A27-1C13-P3T0-185F");
    expect(() => normalizeRoomCode("192.168.1.8:25565")).toThrow(/房间码/);
  });

  it("falls back to a default player name", () => {
    expect(normalizePlayerName("  ")).toBe("玩家");
    expect(normalizePlayerName("weakboy")).toBe("weakboy");
  });

  it("maps host and guest states", () => {
    expect(mapTerracottaState({ state: "host-ok", room: "U/AAAA-BBBB-CCCC-DDDD" }).room).toBe("U/AAAA-BBBB-CCCC-DDDD");
    expect(mapTerracottaState({ state: "guest-ok", url: "127.0.0.1:25565" }).url).toBe("127.0.0.1:25565");
    expect(mapTerracottaState({ state: "exception", type: 0 }).message).toContain("连不上房主");
    expect(mapTerracottaState({ state: "host-ok", profiles: [{ machine_id: "a", name: "Steve", kind: "HOST" }] }).members)
      .toEqual([{ id: "a", name: "Steve", kind: "HOST" }]);
  });
});
