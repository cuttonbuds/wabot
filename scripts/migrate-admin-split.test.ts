import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { applyDdl, planMigration, formatPlan, type MigrationInputs } from "./migrate-admin-split";

const LC = "2dddb6d7-eb94-4056-9fe3-e13dca2f4e71";

function inputs(over: Partial<MigrationInputs> = {}): MigrationInputs {
  return {
    authUsers: [
      { id: LC, email: "cs@lampungcerdas.id", app_metadata: {} },
      { id: "u2", email: "budi.santoso@gmail.com", app_metadata: {} },
      { id: "a1", email: "boss@x.com", app_metadata: { role: "admin" } },
    ],
    profiles: [],
    sessions: [
      { id: "bot", userId: LC, apiUrl: "http://waha.internal:3000", apiKey: "sess-key" },
      { id: "s2", userId: "u2", apiUrl: "http://other-host:3000", apiKey: null },
    ],
    luCerdasAiConfig: {
      providerBaseUrl: "https://ai.example/v1",
      apiKey: "ai-secret",
      modelName: "gpt-x",
      temperature: 0.9,
      maxTokens: 800,
      systemPrompt: "prompt",
    },
    currentSettings: null,
    env: {},
    ...over,
  };
}

describe("planMigration", () => {
  it("creates active profile for Lampung Cerdas and inactive profile + ban for others", () => {
    const p = planMigration(inputs());
    expect(p.profilesToCreate).toEqual([
      { userId: LC, email: "cs@lampungcerdas.id", businessName: "cs", isActive: true },
      { userId: "u2", email: "budi.santoso@gmail.com", businessName: "budi.santoso", isActive: false },
    ]);
    expect(p.usersToBan).toEqual([{ userId: "u2", email: "budi.santoso@gmail.com", sessionId: "s2" }]);
  });

  it("skips admins entirely", () => {
    const p = planMigration(inputs());
    expect(p.skippedAdmins).toEqual(["boss@x.com"]);
    expect(p.profilesToCreate.find((x) => x.userId === "a1")).toBeUndefined();
    expect(p.usersToBan.find((x) => x.userId === "a1")).toBeUndefined();
  });

  it("does not touch users that already have a profile (idempotent)", () => {
    const p = planMigration(inputs({ profiles: [{ userId: "u2", isActive: true }, { userId: LC, isActive: true }] }));
    expect(p.profilesToCreate).toEqual([]);
    expect(p.usersToBan).toEqual([]);
  });

  it("plans a ban when the profile exists (inactive) but the user is not banned", () => {
    const p = planMigration(
      inputs({ profiles: [{ userId: "u2", isActive: false }, { userId: LC, isActive: true }] }),
    );
    expect(p.profilesToCreate).toEqual([]);
    expect(p.usersToBan).toEqual([{ userId: "u2", email: "budi.santoso@gmail.com", sessionId: "s2" }]);
  });

  it("does not re-ban users whose ban is still in the future", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    const p = planMigration(
      inputs({
        now,
        authUsers: [
          { id: "u2", email: "b@x.com", app_metadata: {}, banned_until: "2126-01-01T00:00:00Z" },
        ],
        profiles: [{ userId: "u2", isActive: false }],
      }),
    );
    expect(p.usersToBan).toEqual([]);
  });

  it("re-plans a ban when the previous ban has expired", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    const p = planMigration(
      inputs({
        now,
        authUsers: [{ id: "u2", email: "b@x.com", app_metadata: {}, banned_until: "2020-01-01T00:00:00Z" }],
        profiles: [{ userId: "u2", isActive: false }],
      }),
    );
    expect(p.usersToBan.map((u) => u.userId)).toEqual(["u2"]);
  });

  it("never bans Lampung Cerdas even if its profile is inactive", () => {
    const p = planMigration(inputs({ profiles: [{ userId: LC, isActive: false }] }));
    expect(p.usersToBan.map((u) => u.userId)).not.toContain(LC);
  });

  it("seeds webhook settings from env (NULL-only) and hides the HMAC key", () => {
    const env = { APP_URL: "https://app.example/", WAHA_WEBHOOK_HMAC_KEY: "hmac-secret" };
    const p = planMigration(inputs({ env }));
    expect(p.settingsToSeed.webhookBaseUrl).toBe("https://app.example");
    expect(p.settingsToSeed.webhookHmacKey).toBe("hmac-secret");
    expect(formatPlan(p)).not.toContain("hmac-secret");
    const p2 = planMigration(inputs({ env, currentSettings: { webhookBaseUrl: "https://x", webhookHmacKey: "k" } }));
    expect(p2.settingsToSeed.webhookBaseUrl).toBeUndefined();
    expect(p2.settingsToSeed.webhookHmacKey).toBeUndefined();
  });

  it("prefers WEBHOOK_BASE_URL over APP_URL over NEXT_PUBLIC_APP_URL", () => {
    const p = planMigration(
      inputs({ env: { WEBHOOK_BASE_URL: "https://w", APP_URL: "https://a", NEXT_PUBLIC_APP_URL: "https://n" } }),
    );
    expect(p.settingsToSeed.webhookBaseUrl).toBe("https://w");
  });

  it("seeds settings from Lampung Cerdas with temperature fixed at 0.2", () => {
    const p = planMigration(inputs());
    expect(p.settingsToSeed).toEqual({
      wahaBaseUrl: "http://waha.internal:3000",
      wahaApiKey: "sess-key",
      aiProviderBaseUrl: "https://ai.example/v1",
      aiApiKey: "ai-secret",
      aiModelName: "gpt-x",
      aiTemperature: 0.2,
      aiMaxTokens: 800,
      defaultSystemPrompt: "prompt",
    });
  });

  it("falls back to env for WAHA when the session has no api_url/api_key", () => {
    const p = planMigration(
      inputs({
        sessions: [{ id: "bot", userId: LC, apiUrl: " ", apiKey: "" }],
        env: { WAHA_BASE_URL: "http://env-waha:3000/", WAHA_API_KEY: "env-key" },
      }),
    );
    expect(p.settingsToSeed.wahaBaseUrl).toBe("http://env-waha:3000");
    expect(p.settingsToSeed.wahaApiKey).toBe("env-key");
  });

  it("only fills columns that are currently NULL", () => {
    const p = planMigration(
      inputs({
        currentSettings: {
          wahaBaseUrl: "http://admin-edited:3000",
          wahaApiKey: null,
          aiModelName: "admin-model",
          aiTemperature: 0.5,
        },
      }),
    );
    expect(p.settingsToSeed.wahaBaseUrl).toBeUndefined();
    expect(p.settingsToSeed.aiModelName).toBeUndefined();
    expect(p.settingsToSeed.aiTemperature).toBeUndefined();
    expect(p.settingsToSeed.wahaApiKey).toBe("sess-key");
    expect(p.settingsToSeed.aiMaxTokens).toBe(800);
  });

  it("omits seed values that are blank/missing", () => {
    const p = planMigration(inputs({ luCerdasAiConfig: null, sessions: [], env: {} }));
    expect(p.settingsToSeed).toEqual({ aiTemperature: 0.2 });
  });

  it("lists sessions whose api_url differs from the effective wahaBaseUrl", () => {
    const p = planMigration(inputs());
    expect(p.sessionsWithDifferentUrl).toEqual([
      { sessionId: "s2", email: "budi.santoso@gmail.com", apiUrl: "http://other-host:3000" },
    ]);
  });

  it("compares against the existing wahaBaseUrl when already set", () => {
    const p = planMigration(
      inputs({ currentSettings: { wahaBaseUrl: "http://other-host:3000/" } }),
    );
    expect(p.sessionsWithDifferentUrl.map((s) => s.sessionId)).toEqual(["bot"]);
  });

  it("ignores sessions of admins and users without a session", () => {
    const p = planMigration(
      inputs({
        sessions: [{ id: "adm", userId: "a1", apiUrl: "http://zzz", apiKey: null }],
      }),
    );
    expect(p.sessionsWithDifferentUrl).toEqual([]);
    expect(p.usersToBan[0].sessionId).toBeNull();
  });
});

describe("formatPlan", () => {
  it("never prints secret values", () => {
    const out = formatPlan(planMigration(inputs()));
    expect(out).not.toContain("ai-secret");
    expect(out).not.toContain("sess-key");
    expect(out).toContain("(diisi)");
    expect(out).toContain("budi.santoso@gmail.com");
  });

  it("prints non-secret seeded URL/model values explicitly for verification", () => {
    const env = { WEBHOOK_BASE_URL: "https://bot.example.com/" };
    const out = formatPlan(planMigration(inputs({ env })));
    expect(out).toContain("PERIKSA");
    expect(out).toMatch(/wahaBaseUrl\s*=\s*http:\/\/waha\.internal:3000\s+\(akan diisi\)/);
    expect(out).toMatch(/webhookBaseUrl\s*=\s*https:\/\/bot\.example\.com\s+\(akan diisi\)/);
    expect(out).toMatch(/aiProviderBaseUrl\s*=\s*https:\/\/ai\.example\/v1\s+\(akan diisi\)/);
    expect(out).toMatch(/aiModelName\s*=\s*gpt-x\s+\(akan diisi\)/);
  });

  it("shows existing DB values (kept as-is) and marks empty ones", () => {
    const out = formatPlan(
      planMigration(
        inputs({ env: {}, luCerdasAiConfig: null, currentSettings: { webhookBaseUrl: "https://db.example" } }),
      ),
    );
    expect(out).toMatch(/webhookBaseUrl\s*=\s*https:\/\/db\.example\s+\(sudah ada di DB\)/);
    expect(out).toMatch(/aiModelName\s*=\s*\(kosong/);
    expect(out).not.toContain("ai-secret");
  });
});

describe("applyDdl", () => {
  it("creates tables, enables RLS and revokes anon/authenticated access", async () => {
    const exec = vi.fn().mockResolvedValue(0);
    await applyDdl({ $executeRawUnsafe: exec } as unknown as PrismaClient);
    const sql = exec.mock.calls.map((c) => String(c[0]).replace(/\s+/g, " ").trim());
    expect(sql.some((q) => q.startsWith("CREATE TABLE IF NOT EXISTS platform_settings"))).toBe(true);
    expect(sql.some((q) => q.startsWith("CREATE TABLE IF NOT EXISTS user_profiles"))).toBe(true);
    expect(sql).toContain("ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON platform_settings, user_profiles FROM anon, authenticated;");
    const lastCreate = Math.max(
      ...sql.map((q, i) => (q.startsWith("CREATE TABLE") ? i : -1)),
    );
    const firstSecurity = sql.findIndex((q) => q.startsWith("ALTER TABLE") || q.startsWith("REVOKE"));
    expect(firstSecurity).toBeGreaterThan(lastCreate);
  });
});
