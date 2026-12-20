import { ValidationError } from "../errors/index.js";

/**
 * Safety bounds for extracting and exporting archives (instance import /
 * restore / export).
 *
 * Extraction guards against zip bombs and pathological archives: the biggest
 * risk is a single entry whose *uncompressed* size is enormous, because callers
 * hand the whole decompressed stream to `Buffer` in memory (`entry.getData()`).
 * We check `entry.header.size` (the central-directory uncompressed length)
 * *before* decompressing, and then verify the *actual* byte count with
 * {@link ExtractBudget.commit} so a forged header cannot bypass the limits.
 *
 * Bounds rationale:
 * - 256 MiB per file keeps a single `getData()` buffer small; real instance
 *   files (mods, resource packs, region files) are far below this.
 * - 4 GiB aggregate still covers real instances (heavily modded packs plus
 *   resource packs and saves) while halving the previous 8 GiB worst case.
 * - Export limits cap how much of an instance directory can be packed.
 */
export const MAX_EXTRACT_ENTRIES = 200_000;
export const MAX_EXTRACT_BYTES = 4 * 1024 ** 3; // 4 GiB aggregate uncompressed
export const MAX_ENTRY_BYTES = 256 * 1024 ** 2; // 256 MiB per file

export const MAX_EXPORT_ENTRIES = 50_000;
export const MAX_EXPORT_BYTES = 2 * 1024 ** 3; // 2 GiB aggregate uncompressed

export interface ZipEntryLike {
  header?: { size?: number };
}

/**
 * Tracks extraction budget across a loop of entries. Call {@link reserve} for
 * every entry (directories included) before reading its payload; it throws a
 * {@link ValidationError} as soon as any header-declared bound is exceeded, so
 * a malicious archive is rejected up front instead of exhausting memory
 * mid-loop. After decompressing an entry, call {@link commit} with the actual
 * byte length to reject forged headers (actual > declared) and enforce the
 * per-file and aggregate limits on real data.
 */
export class ExtractBudget {
  private declaredBytes = 0;
  private committedBytes = 0;
  private entryCount = 0;

  constructor(
    readonly maxEntries = MAX_EXTRACT_ENTRIES,
    readonly maxBytes = MAX_EXTRACT_BYTES,
    readonly maxEntryBytes = MAX_ENTRY_BYTES,
  ) {}

  /**
   * Reserves budget for one entry based on its header declaration. Returns
   * its uncompressed size (0 for entries with no header, e.g. directory
   * records).
   */
  reserve(entry: ZipEntryLike): number {
    this.entryCount += 1;
    if (this.entryCount > this.maxEntries) {
      throw new ValidationError(`压缩包条目过多（超过 ${this.maxEntries} 个），已中止解压`);
    }

    const size = entry.header?.size ?? 0;
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new ValidationError("压缩包条目大小声明无效，已中止解压");
    }
    if (size > this.maxEntryBytes) {
      throw new ValidationError(`压缩包内存在超大文件（解压后 ${size} 字节），已中止解压`);
    }

    this.declaredBytes += size;
    if (this.declaredBytes > this.maxBytes) {
      throw new ValidationError(`压缩包解压后总大小超过上限（${this.maxBytes} 字节），已中止解压`);
    }
    return size;
  }

  /**
   * Validates the actual decompressed length of an entry against its header
   * declaration and the budget limits. Call this right after `getData()`
   * and before writing the bytes to disk. Throws when the real size exceeds
   * the declared size (forged header), the per-file limit, or the aggregate
   * limit on committed bytes.
   */
  commit(entry: ZipEntryLike, actualBytes: number): void {
    const declared = entry.header?.size ?? 0;
    if (!Number.isSafeInteger(actualBytes) || actualBytes < 0) {
      throw new ValidationError("压缩包条目实际大小无效，已中止解压");
    }
    if (actualBytes > this.maxEntryBytes) {
      throw new ValidationError(`压缩包内存在超大文件（实际解压后 ${actualBytes} 字节），已中止解压`);
    }
    if (actualBytes > declared) {
      throw new ValidationError(
        `压缩包条目实际大小（${actualBytes} 字节）超过声明大小（${declared} 字节），已中止解压`,
      );
    }

    this.committedBytes += actualBytes;
    if (this.committedBytes > this.maxBytes) {
      throw new ValidationError(`压缩包解压后总大小超过上限（${this.maxBytes} 字节），已中止解压`);
    }
  }
}
