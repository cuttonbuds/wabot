// Notifikasi WhatsApp ke user saat AI menyerahkan chat ke manusia (human handoff).

import { prisma } from "@/lib/prisma";
import { normalizePhoneNumber } from "@/lib/phone";
import { gatewaySendText } from "@/lib/gateway";
import { getPlatformSettings } from "@/lib/platform-settings";

export const INVALID_NOTIFY_PHONE_ERROR = "Nomor WhatsApp tidak valid. Contoh: 081234567890";

export const HANDOFF_TEST_MESSAGE =
  "✅ Tes notifikasi handoff berhasil. Nomor ini akan menerima kabar saat customer minta bicara dengan CS.";

const LAST_MESSAGE_MAX = 200;

export type HandoffMessageInput = {
  customerName: string | null;
  phoneNumber: string | null;
  whatsappLid: string | null;
  reason: string | null;
  lastMessage: string;
  inboxUrl: string | null;
};

/** Kirim hanya saat AI baru saja mengalihkan chat; pesan selama takeover tidak memicu ulang. */
export function shouldNotifyHandoff(
  prevHandlingStatus: string | null | undefined,
  humanHandoff: boolean | null | undefined,
): boolean {
  return humanHandoff === true && prevHandlingStatus !== "MANUAL_TAKEOVER";
}

/** Kosong/null mematikan notifikasi; selain itu wajib nomor yang bisa dinormalisasi. */
export function validateNotifyPhone(
  raw: unknown,
): { ok: true; phone: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, phone: null };
  if (typeof raw !== "string") return { ok: false, error: INVALID_NOTIFY_PHONE_ERROR };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, phone: null };
  const phone = normalizePhoneNumber(trimmed);
  return phone ? { ok: true, phone } : { ok: false, error: INVALID_NOTIFY_PHONE_ERROR };
}

export function buildInboxUrl(baseUrl: string | null, contactId: number): string | null {
  const clean = baseUrl?.trim().replace(/\/+$/, "");
  return clean ? `${clean}/inbox?contact=${contactId}` : null;
}

export function buildHandoffMessage(input: HandoffMessageInput): string {
  const name = input.customerName?.trim() || "Customer";
  const showPhone = Boolean(input.phoneNumber) && input.phoneNumber !== input.whatsappLid;
  const nameLine = showPhone ? `Nama: ${name} (+${input.phoneNumber})` : `Nama: ${name}`;

  const text = input.lastMessage.trim();
  const lastMessage = text.length > LAST_MESSAGE_MAX ? `${text.slice(0, LAST_MESSAGE_MAX)}…` : text;

  const lines = [
    "🔔 *Customer minta bicara dengan CS*",
    nameLine,
    `Alasan: ${input.reason?.trim() || "Tidak disebutkan"}`,
    `Pesan terakhir: "${lastMessage}"`,
  ];
  if (input.inboxUrl) lines.push(`Balas di: ${input.inboxUrl}`);
  return lines.join("\n");
}

// APP_URL didahulukan: Webhook Base URL bisa berupa host internal yang tidak bisa dibuka user.
async function resolveAppBaseUrl(): Promise<string | null> {
  const fromEnv = process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (fromEnv) return fromEnv;
  const settings = await getPlatformSettings();
  return settings.webhookBaseUrl;
}

/** Tidak pernah melempar: kegagalan notifikasi tidak boleh mengganggu balasan ke customer. */
export async function sendHandoffNotification(args: {
  userId: string;
  sessionId: string;
  notifyPhone: string;
  contactId: number;
  customerName: string | null;
  phoneNumber: string | null;
  whatsappLid: string | null;
  reason: string | null;
  lastMessage: string;
}): Promise<boolean> {
  try {
    const inboxUrl = buildInboxUrl(await resolveAppBaseUrl(), args.contactId);
    const text = buildHandoffMessage({
      customerName: args.customerName,
      phoneNumber: args.phoneNumber,
      whatsappLid: args.whatsappLid,
      reason: args.reason,
      lastMessage: args.lastMessage,
      inboxUrl,
    });
    const result = await gatewaySendText(args.notifyPhone, text, {
      userId: args.userId,
      sessionId: args.sessionId,
    });
    if (result?.success !== true) {
      console.warn(`[Handoff] Notifikasi ke ${args.notifyPhone} gagal:`, result?.error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[Handoff] Notifikasi ke ${args.notifyPhone} gagal:`, err);
    return false;
  }
}

/** Nomor notifikasi user, atau null. Tidak pernah melempar (mis. kolom belum dimigrasi). */
export async function getHandoffNotifyPhone(userId: string): Promise<string | null> {
  try {
    const profile = await prisma.userProfile.findUnique({
      where: { userId },
      select: { handoffNotifyPhone: true },
    });
    return profile?.handoffNotifyPhone ?? null;
  } catch (err) {
    console.warn("[Handoff] Gagal membaca nomor notifikasi:", err);
    return null;
  }
}
