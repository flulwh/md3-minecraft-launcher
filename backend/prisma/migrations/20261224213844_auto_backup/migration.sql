-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Instance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "minecraftVersion" TEXT NOT NULL,
    "loader" TEXT NOT NULL DEFAULT 'vanilla',
    "loaderVersion" TEXT,
    "javaPath" TEXT,
    "memoryMinMb" INTEGER,
    "memoryMaxMb" INTEGER NOT NULL DEFAULT 2048,
    "jvmArgs" TEXT,
    "gameArgs" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "fullscreen" BOOLEAN NOT NULL DEFAULT false,
    "serverIp" TEXT,
    "autoBackup" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT,
    "iconPath" TEXT,
    "notes" TEXT,
    "customGameDir" TEXT,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "preferredAccountId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "installedAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Instance" ("createdAt", "customGameDir", "favorite", "fullscreen", "gameArgs", "height", "iconPath", "id", "installedAt", "javaPath", "jvmArgs", "lastError", "loader", "loaderVersion", "memoryMaxMb", "memoryMinMb", "minecraftVersion", "name", "notes", "preferredAccountId", "serverIp", "status", "tags", "updatedAt", "width") SELECT "createdAt", "customGameDir", "favorite", "fullscreen", "gameArgs", "height", "iconPath", "id", "installedAt", "javaPath", "jvmArgs", "lastError", "loader", "loaderVersion", "memoryMaxMb", "memoryMinMb", "minecraftVersion", "name", "notes", "preferredAccountId", "serverIp", "status", "tags", "updatedAt", "width" FROM "Instance";
DROP TABLE "Instance";
ALTER TABLE "new_Instance" RENAME TO "Instance";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
