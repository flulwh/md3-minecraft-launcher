import { Logger } from "../../../config/logger.js";
import { AppError, ValidationError } from "../../../errors/index.js";
import type { MarketContentType } from "../models/market-item.js";
import type { MarketVersion } from "../models/market-version.js";
import type { MarketHomeOptions, MarketProvider, MarketSearchParams, MarketHome } from "./provider.interface.js";

/**
 * CurseForge Minecraft class ids for the market content types we support.
 * "world" (classId 17) is intentionally absent: the market contract (API
 * schema, Modrinth type map) and the content installer cannot express worlds
 * consistently, so the type is not part of MarketContentType.
 */
export const CURSEFORGE_CLASS_IDS: Record<MarketContentType, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
};

export function curseForgeClassId(type: MarketContentType): number {
  return CURSEFORGE_CLASS_IDS[type];
}

/**
 * Placeholder for the CurseForge provider (requires an API key). Registered in
 * the provider map so a single flag flips it on later — no core changes needed.
 */
export class CurseForgeProvider implements MarketProvider {
  readonly id = "curseforge";
  /** Registered as a stub so a flag can flip it on; not usable yet. */
  readonly available = false;

  constructor(private readonly logger: Logger) {}

  private unavailable(): never {
    this.logger.warn("curseforge provider invoked but not configured");
    throw new AppError(
      "PROVIDER_NOT_CONFIGURED",
      "CurseForge requires an API key; it is not enabled in this build.",
      501,
    );
  }

  /** True when the type has a CurseForge class id mapping. */
  static supportsType(type: MarketContentType): boolean {
    return Object.prototype.hasOwnProperty.call(CURSEFORGE_CLASS_IDS, type);
  }

  search(params: MarketSearchParams): Promise<never> {
    // Validate the content type before the availability check so an unknown
    // type always fails as a validation error rather than a config error.
    if (params.type !== undefined && !CurseForgeProvider.supportsType(params.type)) {
      return Promise.reject(new ValidationError(`Unsupported market content type '${String(params.type)}'`));
    }
    return Promise.reject(this.unavailable());
  }

  getProject(_id: string, type?: MarketContentType): Promise<never> {
    if (type !== undefined && !CurseForgeProvider.supportsType(type)) {
      return Promise.reject(new ValidationError(`Unsupported market content type '${String(type)}'`));
    }
    return Promise.reject(this.unavailable());
  }

  getVersions(_id: string): Promise<never> {
    return Promise.reject(this.unavailable());
  }

  getVersion(_id: string): Promise<never> {
    return Promise.reject(this.unavailable());
  }

  getHome(_options?: MarketHomeOptions): Promise<never> {
    return Promise.reject(this.unavailable());
  }
}
