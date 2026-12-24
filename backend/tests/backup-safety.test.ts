import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdmZip from "adm-zip";
import { BackupManager } from "../src/instance/BackupManager.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
function temp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "backup-safety-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "backup-1",
    instanceId: "instance-a",
    kind: "manual",
    label: null,
    fileName: "backup.zip",
    sizeBytes: 1,
    fileCount: 1,
    createdAt: new Date(),
    ...overrides,
  };
}

function setup(backupRow = row()) {
  const root = temp();
  const instancesDir = path.join(root, "instances");
  const backupsDir = path.join(root, "backups");
  fs.mkdirSync(instancesDir, { recursive: true });
  fs.mkdirSync(path.join(backupsDir, backupRow.instanceId), { recursive: true });
  const db = {
    client: {
      instanceBackup: {
        findUnique: vi.fn(async () => backupRow),
        delete: vi.fn(async () => backupRow),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => row(data)),
      },
    },
  };
  const instances = { require: vi.fn(), assertIdle: vi.fn() };
  const manager = new BackupManager(
    makeConfig({ instancesDir, backupsDir }),
    db as never,
    { publish: vi.fn() } as never,
    instances as never,
    makeLogger(),
  );
  return { manager, db, instances, instancesDir, backupsDir, backupRow };
}

describe("BackupManager safety", () => {
  it("rejects deleting a backup owned by another instance", async () => {
    const { manager, db, backupsDir, backupRow } = setup();
    const archive = path.join(backupsDir, backupRow.instanceId, backupRow.fileName);
    fs.writeFileSync(archive, "zip");
    await expect(manager.remove("instance-b", "backup-1")).rejects.toThrow("Backup");
    expect(db.client.instanceBackup.delete).not.toHaveBeenCalled();
    expect(fs.existsSync(archive)).toBe(true);
  });

  it("restores by swapping a staged tree and removes files absent from the archive", async () => {
    const { manager, instancesDir, backupsDir, backupRow } = setup();
    const target = path.join(instancesDir, "instance-a");
    fs.mkdirSync(path.join(target, "saves"), { recursive: true });
    fs.writeFileSync(path.join(target, "stale.txt"), "old");
    fs.writeFileSync(path.join(target, "saves", "world.dat"), "old-world");

    const zip = new AdmZip();
    zip.addFile("keep.txt", Buffer.from("new"));
    zip.addFile("config/new.cfg", Buffer.from("cfg"));
    const archive = path.join(backupsDir, backupRow.instanceId, backupRow.fileName);
    zip.writeZip(archive);

    await manager.restore("instance-a", "backup-1");
    expect(fs.readFileSync(path.join(target, "keep.txt"), "utf8")).toBe("new");
    expect(fs.readFileSync(path.join(target, "config", "new.cfg"), "utf8")).toBe("cfg");
    expect(fs.existsSync(path.join(target, "stale.txt"))).toBe(false);
    expect(fs.existsSync(path.join(target, "saves", "world.dat"))).toBe(false);
    expect(fs.readdirSync(instancesDir)).toEqual(["instance-a"]);
  });

  it("leaves the existing instance intact when archive extraction fails", async () => {
    const { manager, instancesDir, backupsDir, backupRow } = setup();
    const target = path.join(instancesDir, "instance-a");
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, "keep.txt"), "original");
    const archive = path.join(backupsDir, backupRow.instanceId, backupRow.fileName);
    fs.writeFileSync(archive, "not-a-zip");

    await expect(manager.restore("instance-a", "backup-1")).rejects.toThrow();
    expect(fs.readFileSync(path.join(target, "keep.txt"), "utf8")).toBe("original");
    expect(fs.readdirSync(instancesDir)).toEqual(["instance-a"]);
  });

  it("creates distinct archive names for backups made in the same second", async () => {
    const { manager, db, instancesDir, backupsDir, backupRow } = setup();
    const source = path.join(instancesDir, "instance-a");
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, "level.dat"), "data");
    // `row(data)` only replaces known fields; keep the generated identifier for each row.
    db.client.instanceBackup.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row({ ...data, id: String(data.fileName) }));
    const first = await manager.create("instance-a");
    const second = await manager.create("instance-a");
    expect(first.fileName).not.toBe(second.fileName);
    expect(first.id).not.toBe(second.id);
    expect(fs.readdirSync(path.join(backupsDir, "instance-a")).filter((f) => f.endsWith(".zip"))).toHaveLength(2);
  });
});
