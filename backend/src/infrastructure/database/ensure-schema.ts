import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import type { Logger } from "../../config/logger.js";

/**
 * Applies bundled Prisma SQL migrations when the SQLite file has no schema yet.
 * Packaged installs cannot rely on the Prisma CLI, so first launch creates tables here.
 */
export async function ensureSchema(client: PrismaClient, rootDir: string, logger: Logger): Promise<void> {
  const tables = await client.$queryRawUnsafe<Array<{ name: string }>>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'Instance'",
  );
  if (tables.length > 0) return;

  const migrationsDir = path.join(rootDir, "prisma", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Database schema is missing and migrations were not found: ${migrationsDir}`);
  }

  const folders = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const statements: string[] = [];
  for (const folder of folders) {
    const file = path.join(migrationsDir, folder, "migration.sql");
    if (!fs.existsSync(file)) continue;
    statements.push(...splitSql(fs.readFileSync(file, "utf8")));
  }
  // A single commit for the whole schema. The tables are empty here, so the
  // foreign-key toggles in the migrations have no rows to affect.
  await client.$transaction(statements.map((statement) => client.$executeRawUnsafe(statement)));
  logger.info({ migrations: folders.length }, "database schema created");
}

function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((part) =>
      part
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((part) => part.length > 0);
}
