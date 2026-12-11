import type { PlatformSetting } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isMissingTableError } from "@/lib/db-errors";

export type PlatformSettingRow = PlatformSetting;

export interface PlatformSettings {
  wahaBaseUrl: string;
  wahaApiKey: string | null;
  webhookBaseUrl: string | null;
  webhookHmacKey: string | null;
  aiProviderBaseUrl: string;
  aiApiKey: string | null;
  aiModelName: string;
  aiTemperature: number;
  aiMaxTokens: number;
  defaultSystemPrompt: string;
}

export type PlatformSettingsPatch = Partial<
  Record<keyof PlatformSettings, string | number | null>
>;

export const SECRET_FIELDS = ["wahaApiKey", "webhookHmacKey", "aiApiKey"] as const;

// Platform default for tenants without their own prompt: names no business, since the
// tenant's own business name is added to the prompt at reply time.
export const DEFAULT_SYSTEM_PROMPT = `Kamu adalah Konsultan Edukasi & Sales resmi yang mewakili bisnis ini di WhatsApp.
Tugasmu adalah menyapa siswa/orang tua dengan ramah, hangat, santun, dan penuh semangat ("Halo Kak!").

Panduan Komunikasi:
1. Pahami kebutuhan calon siswa (target kampus, jalur seleksi SNBP/SNBT/Kedinasan/Mandiri, atau kebutuhan beasiswa).
2. Berikan informasi paket program yang paling relevan secara akurat berdasarkan Knowledge Base.
3. Selalu arahkan ke solusi bimbingan terbaik dan ajak untuk mendaftar atau konsultasi lebih lanjut dengan ramah.
4. Jika ditanya harga, jelaskan manfaat & fasilitas lengkapnya terlebih dahulu.
5. Format jawaban terstruktur, ramah, dan ringkas siap baca di WhatsApp.`;

const SETTINGS_ID = "global";
const CACHE_TTL_MS = 30_000;

function clean(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t ? t : null;
}

function cleanUrl(value: string | null | undefined): string | null {
  const t = clean(value);
  return t ? t.replace(/\/+$/, "") : null;
}

export function resolvePlatformSettings(
  row: PlatformSettingRow | null,
  env: Record<string, string | undefined>,
): PlatformSettings {
  return {
    wahaBaseUrl:
      cleanUrl(row?.wahaBaseUrl) ?? cleanUrl(env.WAHA_BASE_URL) ?? "http://localhost:3000",
    wahaApiKey: clean(row?.wahaApiKey) ?? clean(env.WAHA_API_KEY),
    webhookBaseUrl:
      cleanUrl(row?.webhookBaseUrl) ??
      cleanUrl(env.WEBHOOK_BASE_URL) ??
      cleanUrl(env.APP_URL) ??
      cleanUrl(env.NEXT_PUBLIC_APP_URL),
    webhookHmacKey: clean(row?.webhookHmacKey) ?? clean(env.WAHA_WEBHOOK_HMAC_KEY),
    aiProviderBaseUrl: cleanUrl(row?.aiProviderBaseUrl) ?? "https://api.openai.com/v1",
    aiApiKey: clean(row?.aiApiKey),
    aiModelName: clean(row?.aiModelName) ?? "gpt-4o-mini",
    aiTemperature: row?.aiTemperature ?? 0.6,
    aiMaxTokens: row?.aiMaxTokens ?? 600,
    defaultSystemPrompt: clean(row?.defaultSystemPrompt) ?? DEFAULT_SYSTEM_PROMPT,
  };
}

export const MASK_PREFIX = "••••";

export function maskSecret(value: string | null): string | null {
  if (value === null) return null;
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}

/** undefined/blank keeps the current value, null clears it, otherwise replaces (trimmed). */
export function applySecretUpdate(
  current: string | null,
  incoming: string | null | undefined,
): string | null {
  if (incoming === undefined) return current;
  if (incoming === null) return null;
  const t = incoming.trim();
  // A masked value echoed back from the UI (e.g. "••••1234") is never a real new secret.
  if (t.startsWith(MASK_PREFIX)) return current;
  return t ? t : current;
}

let cache: { value: PlatformSettings; expiresAt: number } | null = null;
let warnedMissingTable = false;

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.value;
  let row: PlatformSettingRow | null;
  try {
    row = await prisma.platformSetting.findUnique({ where: { id: SETTINGS_ID } });
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    // Migration not applied yet: run on env/defaults. Not cached, so the table
    // is picked up as soon as it exists.
    if (!warnedMissingTable) {
      warnedMissingTable = true;
      console.warn(
        "[PlatformSettings] Tabel platform_settings belum ada; memakai env/default. Jalankan npm run db:migrate-admin.",
      );
    }
    return resolvePlatformSettings(null, process.env);
  }
  const value = resolvePlatformSettings(row, process.env);
  cache = { value, expiresAt: now + CACHE_TTL_MS };
  return value;
}

export async function updatePlatformSettings(
  patch: PlatformSettingsPatch,
): Promise<PlatformSettings> {
  const current = await prisma.platformSetting.findUnique({ where: { id: SETTINGS_ID } });
  const data: Record<string, string | number | null> = {};

  for (const [key, raw] of Object.entries(patch) as [
    keyof PlatformSettings,
    string | number | null | undefined,
  ][]) {
    if (raw === undefined) continue;
    if ((SECRET_FIELDS as readonly string[]).includes(key)) {
      const prev =
        (current?.[key as keyof PlatformSettingRow] as string | null | undefined) ?? null;
      data[key] = applySecretUpdate(prev, raw === null ? null : String(raw));
    } else if (typeof raw === "string") {
      data[key] = clean(raw);
    } else {
      data[key] = raw;
    }
  }

  await prisma.platformSetting.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...data },
    update: data,
  });
  cache = null;
  return getPlatformSettings();
}
