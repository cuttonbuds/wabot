import { PrismaClient } from "@prisma/client";

// Mirrors DEFAULT_FALLBACK_USER_ID in src/lib/auth-server.ts (not imported:
// that module pulls next/headers, which does not load under tsx).
export const DEFAULT_FALLBACK_USER_ID = "2dddb6d7-eb94-4056-9fe3-e13dca2f4e71";

// The temperature the bot effectively used before the admin split. Deliberately
// NOT taken from Lampung Cerdas's stored ai_configurations.temperature.
export const SEED_AI_TEMPERATURE = 0.2;

const BAN_FOREVER = "876000h";

export async function applyDdl(prisma: PrismaClient): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS platform_settings (
      id TEXT PRIMARY KEY DEFAULT 'global',
      waha_base_url TEXT,
      waha_api_key TEXT,
      webhook_base_url TEXT,
      webhook_hmac_key TEXT,
      ai_provider_base_url TEXT,
      ai_api_key TEXT,
      ai_model_name TEXT,
      ai_temperature DOUBLE PRECISION,
      ai_max_tokens INTEGER,
      default_system_prompt TEXT,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    // Supabase exposes every public table over REST with the (public) anon key.
    // RLS without policies + REVOKE closes that; Prisma connects as the table
    // owner and is unaffected. All three statements are idempotent.
    `ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;`,
    `ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;`,
    `REVOKE ALL ON platform_settings, user_profiles FROM anon, authenticated;`,
  ];

  for (const q of statements) {
    await prisma.$executeRawUnsafe(q);
  }
}

// ---------------------------------------------------------------------------
// Pure planning logic (unit-tested; no I/O)
// ---------------------------------------------------------------------------

export interface PlanAuthUser {
  id: string;
  email?: string | null;
  app_metadata?: Record<string, unknown> | null;
  banned_until?: string | null;
}

export interface PlanSession {
  id: string;
  userId: string;
  apiUrl: string | null;
  apiKey: string | null;
}

export interface PlanAiConfig {
  providerBaseUrl: string | null;
  apiKey: string | null;
  modelName: string | null;
  temperature?: number | null;
  maxTokens: number | null;
  systemPrompt: string | null;
}

export interface PlanCurrentSettings {
  wahaBaseUrl?: string | null;
  wahaApiKey?: string | null;
  aiProviderBaseUrl?: string | null;
  aiApiKey?: string | null;
  aiModelName?: string | null;
  aiTemperature?: number | null;
  aiMaxTokens?: number | null;
  defaultSystemPrompt?: string | null;
  webhookBaseUrl?: string | null;
  webhookHmacKey?: string | null;
}

export interface MigrationInputs {
  authUsers: PlanAuthUser[];
  profiles: { userId: string; isActive: boolean }[];
  sessions: PlanSession[];
  luCerdasAiConfig: PlanAiConfig | null;
  currentSettings: PlanCurrentSettings | null;
  env: Record<string, string | undefined>;
  fallbackUserId?: string;
  now?: Date;
}

export type SeedField = keyof PlanCurrentSettings;
export const VERIFY_FIELDS = [
  "wahaBaseUrl",
  "webhookBaseUrl",
  "aiProviderBaseUrl",
  "aiModelName",
] as const;
export type VerifyField = (typeof VERIFY_FIELDS)[number];
export interface SettingsSeed {
  wahaBaseUrl?: string;
  wahaApiKey?: string;
  webhookBaseUrl?: string;
  webhookHmacKey?: string;
  aiProviderBaseUrl?: string;
  aiApiKey?: string;
  aiModelName?: string;
  aiTemperature?: number;
  aiMaxTokens?: number;
  defaultSystemPrompt?: string;
}

export interface MigrationPlan {
  profilesToCreate: { userId: string; email: string; businessName: string; isActive: boolean }[];
  usersToBan: { userId: string; email: string; sessionId: string | null }[];
  skippedAdmins: string[];
  settingsToSeed: SettingsSeed;
  /** Non-secret values the platform will use after the run, for operator verification. */
  verifyValues: { key: VerifyField; value: string | null; source: "db" | "seed" | null }[];
  effectiveWahaBaseUrl: string | null;
  sessionsWithDifferentUrl: { sessionId: string; email: string; apiUrl: string }[];
}

function clean(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function cleanUrl(v: string | null | undefined): string | null {
  const t = clean(v);
  return t ? t.replace(/\/+$/, "") : null;
}

function localPart(email: string): string {
  return email.split("@")[0] || email;
}

export function planMigration(input: MigrationInputs): MigrationPlan {
  const fallbackId = input.fallbackUserId ?? DEFAULT_FALLBACK_USER_ID;
  const profileById = new Map(input.profiles.map((p) => [p.userId, p]));
  const now = input.now ?? new Date();
  const sessionByUser = new Map(input.sessions.map((s) => [s.userId, s]));

  const profilesToCreate: MigrationPlan["profilesToCreate"] = [];
  const usersToBan: MigrationPlan["usersToBan"] = [];
  const skippedAdmins: string[] = [];
  const nonAdminIds = new Set<string>();
  const emailById = new Map<string, string>();

  for (const u of input.authUsers) {
    const email = u.email ?? "";
    if (u.app_metadata?.role === "admin") {
      skippedAdmins.push(email || u.id);
      continue;
    }
    nonAdminIds.add(u.id);
    emailById.set(u.id, email);
    const profile = profileById.get(u.id);
    const isLc = u.id === fallbackId;

    // Existing profiles are never rewritten (an admin may have changed them).
    if (!profile) {
      profilesToCreate.push({
        userId: u.id,
        email,
        businessName: localPart(email) || u.id,
        isActive: isLc,
      });
    }

    // Ban is planned from actual state, so a partially failed run is fixed by re-running.
    const shouldBeInactive = !isLc && (!profile || !profile.isActive);
    const bannedUntil = u.banned_until ? new Date(u.banned_until) : null;
    const alreadyBanned = bannedUntil !== null && bannedUntil.getTime() > now.getTime();
    if (shouldBeInactive && !alreadyBanned) {
      usersToBan.push({ userId: u.id, email, sessionId: sessionByUser.get(u.id)?.id ?? null });
    }
  }

  // --- platform_settings seed (only columns that are currently NULL) ---
  const cur = input.currentSettings ?? {};
  const lcSession = sessionByUser.get(fallbackId);
  const ai = input.luCerdasAiConfig;

  const candidates: Record<string, string | number> = {};
  const put = (k: SeedField, v: string | number | null) => {
    if (v !== null && v !== undefined) candidates[k] = v;
  };
  put("wahaBaseUrl", cleanUrl(lcSession?.apiUrl) ?? cleanUrl(input.env.WAHA_BASE_URL));
  put("wahaApiKey", clean(lcSession?.apiKey) ?? clean(input.env.WAHA_API_KEY));
  put(
    "webhookBaseUrl",
    cleanUrl(input.env.WEBHOOK_BASE_URL) ??
      cleanUrl(input.env.APP_URL) ??
      cleanUrl(input.env.NEXT_PUBLIC_APP_URL),
  );
  put("webhookHmacKey", clean(input.env.WAHA_WEBHOOK_HMAC_KEY));
  put("aiProviderBaseUrl", cleanUrl(ai?.providerBaseUrl));
  put("aiApiKey", clean(ai?.apiKey));
  put("aiModelName", clean(ai?.modelName));
  put("aiTemperature", SEED_AI_TEMPERATURE);
  put("aiMaxTokens", ai?.maxTokens ?? null);
  put("defaultSystemPrompt", clean(ai?.systemPrompt));

  const settingsToSeed: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(candidates) as [SeedField, string | number][]) {
    const existing = cur[k];
    if (existing === null || existing === undefined) settingsToSeed[k] = v;
  }

  const verifyValues: MigrationPlan["verifyValues"] = VERIFY_FIELDS.map((key) => {
    const existing = clean(cur[key]);
    if (existing) return { key, value: existing, source: "db" as const };
    const seeded = settingsToSeed[key];
    if (typeof seeded === "string") return { key, value: seeded, source: "seed" as const };
    return { key, value: null, source: null };
  });

  const effectiveWahaBaseUrl =
    cleanUrl(cur.wahaBaseUrl) ??
    (typeof settingsToSeed.wahaBaseUrl === "string" ? settingsToSeed.wahaBaseUrl : null);

  const sessionsWithDifferentUrl: MigrationPlan["sessionsWithDifferentUrl"] = [];
  for (const s of input.sessions) {
    if (!nonAdminIds.has(s.userId)) continue;
    const url = cleanUrl(s.apiUrl);
    if (url && url !== effectiveWahaBaseUrl) {
      sessionsWithDifferentUrl.push({
        sessionId: s.id,
        email: emailById.get(s.userId) ?? "",
        apiUrl: url,
      });
    }
  }

  return {
    profilesToCreate,
    usersToBan,
    skippedAdmins,
    settingsToSeed: settingsToSeed as SettingsSeed,
    verifyValues,
    effectiveWahaBaseUrl,
    sessionsWithDifferentUrl,
  };
}

const SECRET_SEED_FIELDS: SeedField[] = ["wahaApiKey", "aiApiKey", "webhookHmacKey"];

/** Human-readable plan. Secret values are never printed. */
export function formatPlan(plan: MigrationPlan): string {
  const L: string[] = [];
  L.push("== Profil pengguna yang akan dibuat ==");
  if (!plan.profilesToCreate.length) L.push("  (tidak ada)");
  for (const p of plan.profilesToCreate) {
    L.push(`  ${p.email || p.userId}  bisnis="${p.businessName}"  ${p.isActive ? "AKTIF" : "nonaktif"}`);
  }
  L.push("", "== Akun yang akan dinonaktifkan (ban) dan sesi WAHA dihentikan ==");
  if (!plan.usersToBan.length) L.push("  (tidak ada)");
  for (const u of plan.usersToBan) {
    L.push(`  ${u.email || u.userId}  sesi=${u.sessionId ?? "(tidak ada)"}`);
  }
  L.push("", "== Admin yang dilewati ==");
  if (!plan.skippedAdmins.length) L.push("  (tidak ada)");
  for (const a of plan.skippedAdmins) L.push(`  ${a}`);

  L.push("", "== platform_settings yang akan diisi (hanya kolom yang masih NULL) ==");
  const keys = Object.keys(plan.settingsToSeed) as SeedField[];
  if (!keys.length) L.push("  (tidak ada)");
  for (const k of keys) {
    const v = plan.settingsToSeed[k];
    if (SECRET_SEED_FIELDS.includes(k)) L.push(`  ${k}: ${v ? "(diisi)" : "(kosong)"}`);
    else if (k === "defaultSystemPrompt") L.push(`  ${k}: (diisi, ${String(v).length} karakter)`);
    else L.push(`  ${k}: ${v}`);
  }

  L.push(
    "",
    "== PERIKSA: nilai URL/model yang dipakai platform setelah migrasi ==",
    "  (nilai di DB mengalahkan env; pastikan ini nilai PRODUKSI, bukan dari .env lokal)",
  );
  for (const v of plan.verifyValues) {
    const label =
      v.source === "db" ? "(sudah ada di DB)" : v.source === "seed" ? "(akan diisi)" : "";
    L.push(
      v.value
        ? `  ${v.key} = ${v.value}  ${label}`
        : `  ${v.key} = (kosong, memakai env/default saat runtime)`,
    );
  }

  L.push("", "== Sesi dengan api_url berbeda dari wahaBaseUrl (scan QR ulang bila diaktifkan) ==");
  L.push(`  wahaBaseUrl efektif: ${plan.effectiveWahaBaseUrl ?? "(kosong, memakai env/default)"}`);
  if (!plan.sessionsWithDifferentUrl.length) L.push("  (tidak ada)");
  for (const s of plan.sessionsWithDifferentUrl) {
    L.push(`  ${s.email || s.sessionId}  sesi=${s.sessionId}  api_url=${s.apiUrl}`);
  }
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// I/O
// ---------------------------------------------------------------------------

/** Reads a table that may not exist yet (dry-run before DDL): returns null on P2021. */
async function readOrNull<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "P2021") return null;
    throw e;
  }
}

async function main() {
  try {
    process.loadEnvFile?.();
  } catch {
    // no .env file; rely on the process environment
  }
  const apply = process.argv.includes("--apply");
  const prisma = new PrismaClient();
  try {
    const { createAdminClient } = await import("../src/lib/supabase/admin");
    const admin = createAdminClient();

    const authUsers: PlanAuthUser[] = [];
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(`listUsers gagal: ${error.status ?? ""}`);
      authUsers.push(...data.users);
      if (data.users.length < 1000) break;
    }

    const profiles =
      (await readOrNull(() =>
        prisma.userProfile.findMany({ select: { userId: true, isActive: true } }),
      )) ?? [];
    const sessions = await prisma.waSession.findMany({
      select: { id: true, userId: true, apiUrl: true, apiKey: true },
    });
    const ai = await prisma.aiConfiguration.findUnique({
      where: { userId: DEFAULT_FALLBACK_USER_ID },
    });
    const currentSettings = await readOrNull(() =>
      prisma.platformSetting.findUnique({ where: { id: "global" } }),
    );

    const plan = planMigration({
      authUsers,
      profiles,
      sessions,
      luCerdasAiConfig: ai,
      currentSettings,
      env: process.env,
    });

    console.log(formatPlan(plan));

    if (!apply) {
      console.log("\nDry-run: tidak ada yang ditulis. Jalankan dengan --apply untuk menerapkan.");
      return;
    }

    console.log("\nMenerapkan...");
    await applyDdl(prisma);

    if (plan.profilesToCreate.length) {
      await prisma.userProfile.createMany({
        data: plan.profilesToCreate.map((p) => ({
          userId: p.userId,
          businessName: p.businessName,
          isActive: p.isActive,
        })),
        skipDuplicates: true,
      });
    }

    if (Object.keys(plan.settingsToSeed).length) {
      await prisma.platformSetting.upsert({
        where: { id: "global" },
        create: { id: "global", ...plan.settingsToSeed },
        update: plan.settingsToSeed,
      });
    }

    // Ban + stop WAHA after seeding so stopWahaSession uses the seeded WAHA URL/key.
    const { stopWahaSession } = await import("../src/lib/waha");
    let failures = 0;
    for (const u of plan.usersToBan) {
      const { error } = await admin.auth.admin.updateUserById(u.userId, {
        ban_duration: BAN_FOREVER,
      });
      if (error) {
        failures++;
        console.error(`Gagal menonaktifkan ${u.email || u.userId}: status ${error.status ?? "?"}`);
      }
      if (u.sessionId) {
        const res = await stopWahaSession(u.sessionId);
        if (!res.success) {
          failures++;
          console.error(`Gagal menghentikan sesi WAHA ${u.sessionId}`);
        }
      }
    }
    if (failures > 0) {
      console.error(
        `Selesai dengan ${failures} kegagalan. Jalankan ulang --apply untuk mencoba lagi (aman diulang).`,
      );
      process.exitCode = 1;
      return;
    }
    console.log("Admin/user split migration completed.");
  } finally {
    await prisma.$disconnect();
  }
}

// Only run when executed directly (not when imported).
if (process.argv[1] && /migrate-admin-split\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error("Migration error:", e instanceof Error ? e.message : "unknown error");
    process.exit(1);
  });
}
