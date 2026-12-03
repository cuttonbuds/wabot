import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { platformSetting: { findUnique } } }));

import {
  resolvePlatformSettings,
  maskSecret,
  applySecretUpdate,
  DEFAULT_SYSTEM_PROMPT,
  type PlatformSettingRow,
} from "./platform-settings";

const emptyRow: PlatformSettingRow = {
  id: "global",
  wahaBaseUrl: null,
  wahaApiKey: null,
  webhookBaseUrl: null,
  webhookHmacKey: null,
  aiProviderBaseUrl: null,
  aiApiKey: null,
  aiModelName: null,
  aiTemperature: null,
  aiMaxTokens: null,
  defaultSystemPrompt: null,
  updatedAt: new Date(),
};

describe("resolvePlatformSettings", () => {
  it("nilai DB mengalahkan env", () => {
    const s = resolvePlatformSettings({ ...emptyRow, wahaBaseUrl: "http://waha-db:3000" }, { WAHA_BASE_URL: "http://waha-env:3000" });
    expect(s.wahaBaseUrl).toBe("http://waha-db:3000");
  });
  it("string kosong di DB jatuh ke env", () => {
    const s = resolvePlatformSettings({ ...emptyRow, wahaApiKey: "" }, { WAHA_API_KEY: "envkey" });
    expect(s.wahaApiKey).toBe("envkey");
  });
  it("tanpa DB dan env memakai default", () => {
    const s = resolvePlatformSettings(null, {});
    expect(s).toMatchObject({ wahaBaseUrl: "http://localhost:3000", aiProviderBaseUrl: "https://api.openai.com/v1", aiModelName: "gpt-4o-mini", aiTemperature: 0.6, aiMaxTokens: 600, wahaApiKey: null, webhookHmacKey: null, aiApiKey: null });
    expect(s.defaultSystemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
  });
  it("webhookBaseUrl fallback WEBHOOK_BASE_URL → APP_URL → NEXT_PUBLIC_APP_URL", () => {
    expect(resolvePlatformSettings(null, { APP_URL: "https://a.id/" }).webhookBaseUrl).toBe("https://a.id");
    expect(resolvePlatformSettings(null, { NEXT_PUBLIC_APP_URL: "https://n.id" }).webhookBaseUrl).toBe("https://n.id");
    expect(resolvePlatformSettings(null, { WEBHOOK_BASE_URL: "https://w.id", APP_URL: "https://a.id" }).webhookBaseUrl).toBe("https://w.id");
  });
  it("membuang slash di akhir URL", () => {
    expect(resolvePlatformSettings({ ...emptyRow, wahaBaseUrl: "http://w:3000//" }, {}).wahaBaseUrl).toBe("http://w:3000");
  });
  it("HMAC dari env WAHA_WEBHOOK_HMAC_KEY", () => {
    expect(resolvePlatformSettings(null, { WAHA_WEBHOOK_HMAC_KEY: " k " }).webhookHmacKey).toBe("k");
  });
});

describe("maskSecret", () => {
  it("menampilkan 4 karakter terakhir", () => expect(maskSecret("sk-abcdef1234")).toBe("••••1234"));
  it("secret pendek tertutup penuh", () => expect(maskSecret("abc")).toBe("••••"));
  it("null tetap null", () => expect(maskSecret(null)).toBeNull());
});

describe("applySecretUpdate", () => {
  it("undefined → tetap", () => expect(applySecretUpdate("old", undefined)).toBe("old"));
  it("string kosong → tetap", () => expect(applySecretUpdate("old", "  ")).toBe("old"));
  it("nilai ter-mask → tetap", () => expect(applySecretUpdate("old", "••••1234")).toBe("old"));
  it("null → dihapus", () => expect(applySecretUpdate("old", null)).toBeNull());
  it("nilai baru → diganti (trim)", () => expect(applySecretUpdate("old", " new ")).toBe("new"));
});

describe("getPlatformSettings (tabel belum ada)", () => {
  beforeEach(() => {
    vi.resetModules();
    findUnique.mockReset();
  });

  it("P2021 -> memakai env/default, tidak melempar, warning sekali", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    findUnique.mockRejectedValue(Object.assign(new Error("table missing"), { code: "P2021" }));
    vi.stubEnv("WAHA_BASE_URL", "http://env-waha:3000/");
    try {
      const mod = await import("./platform-settings");
      const s = await mod.getPlatformSettings();
      expect(s.wahaBaseUrl).toBe("http://env-waha:3000");
      expect(s.aiModelName).toBe("gpt-4o-mini");
      // The fallback is not cached (picks up the table as soon as it exists),
      // but the warning is logged only once.
      const s2 = await mod.getPlatformSettings();
      expect(s2.wahaBaseUrl).toBe("http://env-waha:3000");
      expect(findUnique).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
  });

  it("'relation ... does not exist' -> fallback juga", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    findUnique.mockRejectedValue(new Error('relation "platform_settings" does not exist'));
    try {
      const mod = await import("./platform-settings");
      await expect(mod.getPlatformSettings()).resolves.toMatchObject({ aiMaxTokens: 600 });
    } finally {
      warn.mockRestore();
    }
  });

  it("error lain tetap dilempar", async () => {
    findUnique.mockRejectedValue(new Error("connection refused"));
    const mod = await import("./platform-settings");
    await expect(mod.getPlatformSettings()).rejects.toThrow("connection refused");
  });
});
