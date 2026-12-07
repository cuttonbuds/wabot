import { prisma } from "@/lib/prisma";
import { normalizePhoneNumber } from "@/lib/phone";
import { getWahaCapabilities } from "./capabilities";
import { estimateFinish, parseHHMM, startOfWibDay } from "./schedule";
import { validateTemplate } from "./spintax";
import {
  ACTIVE_CAMPAIGN_STATUSES,
  BlastError,
  CAMPAIGN_STATUS,
  RECIPIENT_STATUS,
} from "./types";

export const MAX_RECIPIENTS = 1000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];

export type CampaignInput = {
  title: string;
  message: string;
  /** contactId from the client is ignored: contacts are resolved server-side by phone. */
  recipients: { phone: string; name?: string | null; contactId?: number | null }[];
  delayMinSec: number;
  delayMaxSec: number;
  windowStart: string;
  windowEnd: string;
  dailyLimit: number;
  image?: { mimetype: string; filename: string; bytes: Buffer } | null;
};

export type CleanRecipient = { phone: string; name: string | null };

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

export function validateCampaignInput(
  input: CampaignInput
): { ok: true; recipients: CleanRecipient[] } | { ok: false; error: string } {
  const tpl = validateTemplate(input.message ?? "");
  if (!tpl.ok) return tpl;
  if ((input.title ?? "").length > 200) return { ok: false, error: "Judul kampanye maksimal 200 karakter." };

  const { delayMinSec: min, delayMaxSec: max } = input;
  if (!isInt(min) || !isInt(max) || min < 60 || max > 1800 || min > max) {
    return { ok: false, error: "Jeda harus antara 1–30 menit, dan minimum tidak boleh melebihi maksimum." };
  }

  const ws = parseHHMM(input.windowStart);
  const we = parseHHMM(input.windowEnd);
  if (ws === null || we === null || ws >= we) {
    return { ok: false, error: "Jam kirim tidak valid. Jam mulai harus lebih awal dari jam selesai." };
  }

  if (!isInt(input.dailyLimit) || input.dailyLimit < 1 || input.dailyLimit > 500) {
    return { ok: false, error: "Batas harian harus antara 1–500 pesan." };
  }

  if (input.image) {
    if (!ALLOWED_IMAGE_MIME.includes(input.image.mimetype)) {
      return { ok: false, error: "Format gambar harus JPG, PNG, atau WEBP." };
    }
    if (input.image.bytes.length > MAX_IMAGE_BYTES) {
      return { ok: false, error: "Ukuran gambar maksimal 5 MB." };
    }
  }

  const seen = new Set<string>();
  const recipients: CleanRecipient[] = [];
  for (const r of input.recipients ?? []) {
    const phone = normalizePhoneNumber(r?.phone);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const name = (r.name ?? "").toString().trim() || null;
    recipients.push({ phone, name });
  }
  if (recipients.length === 0) return { ok: false, error: "Tidak ada nomor penerima yang valid." };
  if (recipients.length > MAX_RECIPIENTS) {
    return { ok: false, error: `Maksimal 1.000 penerima per kampanye (saat ini ${recipients.length}).` };
  }

  return { ok: true, recipients };
}

export async function createCampaign(userId: string, input: CampaignInput): Promise<{ id: number }> {
  const v = validateCampaignInput(input);
  if (!v.ok) throw new BlastError(400, v.error);

  const active = await prisma.blastCampaign.count({
    where: { userId, status: { in: ACTIVE_CAMPAIGN_STATUSES } },
  });
  if (active > 0) {
    throw new BlastError(409, "Masih ada kampanye aktif. Selesaikan atau batalkan dulu.");
  }

  const session = await prisma.waSession.findUnique({ where: { userId }, select: { id: true } });
  if (!session) {
    throw new BlastError(400, "Sesi WhatsApp belum dibuat. Buka halaman WhatsApp Gateway.");
  }

  if (input.image) {
    const caps = await getWahaCapabilities();
    if (!caps.imageSupported) throw new BlastError(400, caps.reason || "Kirim gambar butuh WAHA Plus");
  }

  const recipients = v.recipients;
  const phones = recipients.map((r) => r.phone);
  const now = new Date();

  return await prisma.$transaction(
    async (tx) => {
      const existing = await tx.contact.findMany({
        where: { userId, phoneNumber: { in: phones } },
        select: { id: true, phoneNumber: true, customerName: true },
      });
      const existingByPhone = new Map(existing.map((c) => [c.phoneNumber, c]));

      // Existing leads: only fill a missing name. Never touch handlingStatus or lead fields.
      // One statement: per-row updates for up to 1000 leads would exceed the transaction timeout.
      const fills = recipients.flatMap((r) => {
        const c = existingByPhone.get(r.phone);
        return c && !c.customerName && r.name ? [{ id: c.id, name: r.name }] : [];
      });
      if (fills.length > 0) {
        const ids = fills.map((f) => f.id);
        const names = fills.map((f) => f.name);
        await tx.$executeRaw`
          UPDATE contacts c
             SET customer_name = v.name
            FROM unnest(${ids}::bigint[], ${names}::text[]) AS v(id, name)
           WHERE c.id = v.id
             AND c.user_id = ${userId}
             AND (c.customer_name IS NULL OR c.customer_name = '')`;
      }

      const fresh = recipients.filter((r) => !existingByPhone.has(r.phone));
      if (fresh.length > 0) {
        await tx.contact.createMany({
          data: fresh.map((r) => ({
            userId,
            phoneNumber: r.phone,
            customerName: r.name,
            leadStatus: "Cold",
            leadStage: "NEW_LEAD",
            leadTemperature: "COLD",
            handlingStatus: "AI_HANDLED",
          })),
          skipDuplicates: true,
        });
      }

      const all = await tx.contact.findMany({
        where: { userId, phoneNumber: { in: phones } },
        select: { id: true, phoneNumber: true },
      });
      const idByPhone = new Map(all.map((c) => [c.phoneNumber, c.id]));

      const campaign = await tx.blastCampaign.create({
        data: {
          userId,
          title: input.title.trim() || `Blast ${now.toLocaleDateString("id-ID")}`,
          message: input.message,
          imageData: input.image ? new Uint8Array(input.image.bytes) : null,
          imageMime: input.image?.mimetype ?? null,
          imageName: input.image?.filename ?? null,
          status: CAMPAIGN_STATUS.RUNNING,
          delayMinSec: input.delayMinSec,
          delayMaxSec: input.delayMaxSec,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          dailyLimit: input.dailyLimit,
          totalCount: recipients.length,
          nextSendAt: now,
          startedAt: now,
        },
        select: { id: true },
      });

      await tx.blastRecipient.createMany({
        data: recipients.map((r, i) => ({
          campaignId: campaign.id,
          contactId: idByPhone.get(r.phone) ?? null,
          phone: r.phone,
          name: r.name,
          position: i,
          status: RECIPIENT_STATUS.PENDING,
        })),
      });

      return { id: campaign.id };
    },
    { timeout: 30000 }
  );
}

const SUMMARY_SELECT = {
  id: true,
  title: true,
  status: true,
  pauseReason: true,
  imageMime: true,
  delayMinSec: true,
  delayMaxSec: true,
  windowStart: true,
  windowEnd: true,
  dailyLimit: true,
  totalCount: true,
  sentCount: true,
  failedCount: true,
  nextSendAt: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
  message: true,
} as const;

type SummaryRow = { imageMime: string | null } & Record<string, unknown>;

function toSummary<T extends SummaryRow>(row: T) {
  const { imageMime, ...rest } = row;
  return { ...rest, hasImage: Boolean(imageMime) };
}

export async function listCampaigns(userId: string) {
  const rows = await prisma.blastCampaign.findMany({
    where: { userId },
    select: SUMMARY_SELECT,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map(toSummary);
}

export async function getCampaignDetail(
  userId: string,
  id: number,
  opts: { status?: string; page?: number; pageSize?: number } = {}
) {
  const campaign = await prisma.blastCampaign.findFirst({
    where: { id, userId },
    select: SUMMARY_SELECT,
  });
  if (!campaign) return null;

  const pageSize = Math.min(Math.max(opts.pageSize ?? 50, 1), 200);
  const page = Math.max(opts.page ?? 1, 1);
  const statusFilter =
    opts.status && Object.values(RECIPIENT_STATUS).includes(opts.status as never)
      ? opts.status
      : undefined;
  const recipientWhere = { campaignId: id, ...(statusFilter ? { status: statusFilter } : {}) };

  const now = new Date();
  const [pending, sentToday, recipients, totalRecipients] = await Promise.all([
    prisma.blastRecipient.count({
      where: { campaignId: id, status: { in: [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING] } },
    }),
    prisma.blastRecipient.count({
      where: {
        status: RECIPIENT_STATUS.SENT,
        sentAt: { gte: startOfWibDay(now) },
        campaign: { userId },
      },
    }),
    prisma.blastRecipient.findMany({
      where: recipientWhere,
      orderBy: { position: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, phone: true, name: true, status: true, error: true, sentAt: true, renderedMessage: true },
    }),
    prisma.blastRecipient.count({ where: recipientWhere }),
  ]);

  const isActive = ACTIVE_CAMPAIGN_STATUSES.includes(campaign.status as never);
  const estimatedFinish =
    isActive && pending > 0
      ? estimateFinish({
          remaining: pending,
          delayMinSec: campaign.delayMinSec,
          delayMaxSec: campaign.delayMaxSec,
          windowStart: campaign.windowStart,
          windowEnd: campaign.windowEnd,
          dailyLimit: campaign.dailyLimit,
          sentToday,
          now: campaign.nextSendAt > now ? campaign.nextSendAt : now,
        })
      : null;

  return {
    campaign: toSummary(campaign),
    counts: { pending, sent: campaign.sentCount, failed: campaign.failedCount },
    sentToday,
    estimatedFinish: estimatedFinish ? estimatedFinish.toISOString() : null,
    recipients,
    totalRecipients,
    page,
    pageSize,
  };
}

export type CampaignAction = "pause" | "resume" | "cancel";

export async function applyCampaignAction(userId: string, id: number, action: CampaignAction) {
  let from: string[];
  let data: Record<string, unknown>;
  if (action === "pause") {
    from = [CAMPAIGN_STATUS.RUNNING];
    data = { status: CAMPAIGN_STATUS.PAUSED };
  } else if (action === "resume") {
    from = [CAMPAIGN_STATUS.PAUSED, CAMPAIGN_STATUS.AUTO_PAUSED];
    data = {
      status: CAMPAIGN_STATUS.RUNNING,
      consecutiveFailures: 0,
      pauseReason: null,
      nextSendAt: new Date(),
    };
  } else if (action === "cancel") {
    from = [...ACTIVE_CAMPAIGN_STATUSES];
    data = { status: CAMPAIGN_STATUS.CANCELLED, finishedAt: new Date() };
  } else {
    throw new BlastError(400, "Aksi tidak dikenal.");
  }

  const res = await prisma.blastCampaign.updateMany({
    where: { id, userId, status: { in: from } },
    data,
  });
  if (res.count === 0) {
    throw new BlastError(409, "Status kampanye sudah berubah. Muat ulang halaman.");
  }
}

/**
 * A finished campaign is kept for 3 days: its SENT rows feed the daily quota and the
 * Auto Follow-Up guard, so deleting it earlier would weaken both anti-ban rules.
 */
export const DELETE_AFTER_MS = 3 * 24 * 60 * 60_000;

export async function deleteCampaign(userId: string, id: number, now: Date = new Date()) {
  const res = await prisma.blastCampaign.deleteMany({
    where: {
      id,
      userId,
      status: { in: [CAMPAIGN_STATUS.COMPLETED, CAMPAIGN_STATUS.CANCELLED] },
      finishedAt: { lt: new Date(now.getTime() - DELETE_AFTER_MS) },
    },
  });
  if (res.count > 0) return;

  const c = await prisma.blastCampaign.findFirst({
    where: { id, userId },
    select: { status: true, finishedAt: true },
  });
  if (!c) throw new BlastError(404, "Kampanye tidak ditemukan.");
  if (c.status === CAMPAIGN_STATUS.COMPLETED || c.status === CAMPAIGN_STATUS.CANCELLED) {
    throw new BlastError(
      409,
      "Kampanye baru bisa dihapus 3 hari setelah selesai, karena laporannya dipakai untuk batas kirim harian dan jeda Auto Follow-Up."
    );
  }
  throw new BlastError(409, "Hanya kampanye yang selesai atau dibatalkan yang bisa dihapus.");
}

export async function getCampaignRecipientsForExport(userId: string, id: number) {
  const campaign = await prisma.blastCampaign.findFirst({ where: { id, userId }, select: { id: true } });
  if (!campaign) return null;
  return prisma.blastRecipient.findMany({
    where: { campaignId: id },
    orderBy: { position: "asc" },
    select: { phone: true, name: true, status: true, error: true, sentAt: true, renderedMessage: true },
  });
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: "Menunggu",
  SENDING: "Mengirim",
  SENT: "Terkirim",
  FAILED: "Gagal",
};

export function buildCampaignCsv(
  rows: {
    phone: string;
    name: string | null;
    status: string;
    error: string | null;
    sentAt: Date | null;
    renderedMessage: string | null;
  }[]
): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.phone,
      r.name ?? "",
      STATUS_LABEL[r.status] ?? r.status,
      r.error ?? "",
      r.sentAt ? r.sentAt.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "",
      r.renderedMessage ?? "",
    ]
      .map(esc)
      .join(",")
  );
  return "﻿" + ["nomor,nama,status,alasan,waktu,pesan", ...lines].join("\n");
}
