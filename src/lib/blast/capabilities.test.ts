import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { getServerVersion } = vi.hoisted(() => ({ getServerVersion: vi.fn() }));
vi.mock("@/lib/waha", () => ({ getServerVersion }));

import { __resetCapabilitiesCache, getWahaCapabilities } from "./capabilities";

describe("getWahaCapabilities", () => {
  beforeEach(() => {
    __resetCapabilitiesCache();
    getServerVersion.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T02:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("PLUS → gambar didukung", async () => {
    getServerVersion.mockResolvedValue({ tier: "PLUS", engine: "WEBJS", version: "1" });
    expect(await getWahaCapabilities()).toEqual({
      imageSupported: true,
      tier: "PLUS",
      engine: "WEBJS",
      reason: null,
    });
  });
  it("CORE → gambar tidak didukung dengan alasan", async () => {
    getServerVersion.mockResolvedValue({ tier: "CORE", engine: "NOWEB", version: "1" });
    expect(await getWahaCapabilities()).toMatchObject({
      imageSupported: false,
      reason: "Kirim gambar butuh WAHA Plus",
    });
  });
  it("tidak terdeteksi → dianggap tidak didukung", async () => {
    getServerVersion.mockResolvedValue({ tier: null, engine: null, version: null });
    expect(await getWahaCapabilities()).toMatchObject({
      imageSupported: false,
      reason: "Edisi WAHA tidak terdeteksi",
    });
  });
  it("hasil di-cache 10 menit", async () => {
    getServerVersion.mockResolvedValue({ tier: "CORE", engine: "NOWEB", version: "1" });
    await getWahaCapabilities();
    vi.setSystemTime(new Date("2026-12-07T02:09:00Z"));
    await getWahaCapabilities();
    expect(getServerVersion).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-07T02:11:00Z"));
    await getWahaCapabilities();
    expect(getServerVersion).toHaveBeenCalledTimes(2);
  });
});
