import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import {
  getPlatformSettings,
  updatePlatformSettings,
  maskSecret,
  SECRET_FIELDS,
  type PlatformSettings,
  type PlatformSettingsPatch,
} from "@/lib/platform-settings";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const STRING_FIELDS = [
  "wahaBaseUrl",
  "webhookBaseUrl",
  "aiProviderBaseUrl",
  "aiModelName",
  "defaultSystemPrompt",
] as const;
const URL_FIELDS: readonly string[] = ["wahaBaseUrl", "webhookBaseUrl", "aiProviderBaseUrl"];

function toPublic(settings: PlatformSettings) {
  const masked: Record<string, unknown> = { ...settings };
  for (const f of SECRET_FIELDS) masked[f] = maskSecret(settings[f]);
  return {
    ...masked,
    hasWahaApiKey: !!settings.wahaApiKey,
    hasAiApiKey: !!settings.aiApiKey,
    hasWebhookHmacKey: !!settings.webhookHmacKey,
  };
}

class ValidationError extends Error {}

function buildPatch(body: Record<string, unknown>): PlatformSettingsPatch {
  const patch: PlatformSettingsPatch = {};

  for (const f of SECRET_FIELDS) {
    if (!(f in body)) continue;
    const v = body[f];
    if (v !== null && typeof v !== "string") throw new ValidationError(`${f} tidak valid.`);
    patch[f] = v;
  }

  for (const f of STRING_FIELDS) {
    if (!(f in body)) continue;
    const v = body[f];
    if (v !== null && typeof v !== "string") throw new ValidationError(`${f} tidak valid.`);
    if (URL_FIELDS.includes(f) && v && v.trim() && !/^https?:\/\//i.test(v.trim())) {
      throw new ValidationError(`${f} harus diawali http:// atau https://.`);
    }
    patch[f] = v;
  }

  if ("aiTemperature" in body) {
    const raw = body.aiTemperature;
    const n = typeof raw === "number" ? raw : parseFloat(String(raw));
    if (!Number.isFinite(n) || n < 0 || n > 2) {
      throw new ValidationError("Temperature harus berupa angka 0 sampai 2.");
    }
    patch.aiTemperature = n;
  }

  if ("aiMaxTokens" in body) {
    const raw = body.aiMaxTokens;
    const n = typeof raw === "number" ? raw : parseInt(String(raw), 10);
    if (!Number.isInteger(n) || n < 50 || n > 4000) {
      throw new ValidationError("Max tokens harus berupa bilangan bulat 50 sampai 4000.");
    }
    patch.aiMaxTokens = n;
  }

  return patch;
}

export async function GET() {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    return NextResponse.json(toPublic(await getPlatformSettings()));
  } catch (error) {
    console.error("[admin-settings] GET error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Body tidak valid." }, { status: 400 });
    }
    const patch = buildPatch(body as Record<string, unknown>);
    return NextResponse.json(toPublic(await updatePlatformSettings(patch)));
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[admin-settings] PUT error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}
