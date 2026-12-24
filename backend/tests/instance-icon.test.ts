import { describe, expect, it, vi } from "vitest";
import { InstanceService, instanceCreateSchema } from "../src/services/instance-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

function makeService() {
  const client = {
    instance: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "inst1", createdAt: new Date(), ...data })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "inst1", createdAt: new Date(), ...data })),
      findUnique: vi.fn(async () => ({
        id: "inst1", name: "n", minecraftVersion: "1.20.1", loader: "vanilla", loaderVersion: null,
        javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: null, gameArgs: null,
        width: null, height: null, fullscreen: false, serverIp: null, tags: null,
        favorite: false, iconPath: "C:/icons/face.png", preferredAccountId: null,
        status: "READY", installedAt: null, lastError: null, createdAt: new Date(),
      })),
      findUniqueOrThrow: vi.fn(async () => ({
        id: "inst1", name: "n", minecraftVersion: "1.20.1", loader: "vanilla", loaderVersion: null,
        javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: null, gameArgs: null,
        width: null, height: null, fullscreen: false, serverIp: null, tags: null,
        favorite: false, iconPath: "C:/icons/face.png", preferredAccountId: null,
        status: "READY", installedAt: null, lastError: null, createdAt: new Date(),
      })),
    },
  };
  const db = { client } as never;
  return { service: new InstanceService(makeConfig(), db, { publish: vi.fn() } as never, makeLogger()), client };
}

describe("instance iconPath", () => {
  it("accepts iconPath in create schema (nullable string)", () => {
    const parsed = instanceCreateSchema.parse({ name: "x", minecraftVersion: "1.20.1", iconPath: "C:/i.png" });
    expect(parsed.iconPath).toBe("C:/i.png");
    const cleared = instanceCreateSchema.parse({ name: "x", minecraftVersion: "1.20.1", iconPath: null });
    expect(cleared.iconPath).toBeNull();
  });

  it("persists iconPath on create and patch", async () => {
    const { service, client } = makeService();
    await service.create({ name: "x", minecraftVersion: "1.20.1", loader: "vanilla", iconPath: "C:/i.png" });
    expect(client.instance.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ iconPath: "C:/i.png" }) }));
    await service.update("inst1", { iconPath: null });
    expect(client.instance.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ iconPath: null }) }));
  });

  it("exposes iconPath in the DTO", async () => {
    const { service } = makeService();
    const dto = await service.require("inst1");
    expect(dto.iconPath).toBe("C:/icons/face.png");
  });
});
