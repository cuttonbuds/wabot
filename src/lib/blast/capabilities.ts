import { getServerVersion } from "@/lib/waha";

export type WahaCapabilities = {
  imageSupported: boolean;
  tier: string | null;
  engine: string | null;
  reason: string | null;
};

const TTL_MS = 10 * 60 * 1000;
let cache: { at: number; value: WahaCapabilities } | null = null;

/** Detected WAHA edition, cached in memory for 10 minutes. Images need WAHA Plus. */
export async function getWahaCapabilities(): Promise<WahaCapabilities> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;

  const { tier, engine } = await getServerVersion();
  const value: WahaCapabilities = {
    imageSupported: tier === "PLUS",
    tier,
    engine,
    reason:
      tier === "PLUS"
        ? null
        : tier === "CORE"
          ? "Kirim gambar butuh WAHA Plus"
          : "Edisi WAHA tidak terdeteksi",
  };
  cache = { at: Date.now(), value };
  return value;
}

/** Test helper. */
export function __resetCapabilitiesCache() {
  cache = null;
}
