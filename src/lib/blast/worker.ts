import { prisma } from "@/lib/prisma";
import {
  gatewayCheckNumber,
  gatewayGetStatus,
  gatewaySendImage,
  gatewaySendText,
  gatewayStartTyping,
  gatewayStopTyping,
} from "@/lib/gateway";
import { isWithinWindow, nextWindowStart, randomDelaySec, startOfWibDay } from "./schedule";
import { renderTemplate } from "./spintax";
import { CAMPAIGN_STATUS, RECIPIENT_STATUS } from "./types";

export type WorkerDeps = {
  now: () => Date;
  random: () => number;
  sleep: (ms: number) => Promise<void>;
};

const defaultDeps: WorkerDeps = {
  now: () => new Date(),
  random: Math.random,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export type TickOutcome =
  | "SKIPPED"
  | "PAUSED_INACTIVE"
  | "PAUSED_DISCONNECTED"
  | "DEFERRED_STATUS_UNKNOWN"
  | "DEFERRED_WINDOW"
  | "DEFERRED_QUOTA"
  | "COMPLETED"
  | "SENT"
  | "FAILED"
  | "NOT_REGISTERED"
  | "AUTO_PAUSED_FAILURES";

const TICK_MS = 20_000;
const STUCK_MS = 5 * 60_000;
const STATUS_RETRY_MS = 5 * 60_000;
const MAX_CONSECUTIVE_FAILURES = 5;
const DAY_MS = 24 * 60 * 60_000;
const STUCK_ERROR = "Status tidak pasti (pengiriman terputus)";

const PAUSE_REASON = {
  inactive: "Akun nonaktif",
  disconnected: "WhatsApp terputus. Hubungkan ulang di halaman WhatsApp Gateway lalu lanjutkan.",
  failures: "5 pesan berturut-turut gagal — cek koneksi WhatsApp",
};

/** Session states that mean "the user must reconnect" (vs. transient/unknown). */
const LOGGED_OUT_STATES = new Set(["SCAN_QR", "STOPPED", "FAILED"]);

const withDeps = (d?: Partial<WorkerDeps>): WorkerDeps => ({ ...defaultDeps, ...d });

/** Changes status only while the campaign is still RUNNING, so a user pause/cancel always wins. */
async function setStatusIfRunning(id: number, data: Record<string, unknown>) {
  await prisma.blastCampaign.updateMany({ where: { id, status: CAMPAIGN_STATUS.RUNNING }, data });
}

async function scheduleNext(id: number, at: Date) {
  await prisma.blastCampaign.update({ where: { id }, data: { nextSendAt: at } });
}

/**
 * Marks recipients stuck in SENDING (process killed or DB error mid-send) as FAILED and adds
 * them to their campaign's failed_count, in one statement. Runs every tick: a fast restart
 * must not leave a row "Mengirim" forever. Never re-sends: the outcome is unknown.
 */
export async function recoverStuckRecipients(d?: Partial<WorkerDeps>): Promise<number> {
  const { now } = withDeps(d);
  const cutoff = new Date(now().getTime() - STUCK_MS);
  const rows = await prisma.$queryRaw<{ count: number | bigint | null }[]>`
    WITH stuck AS (
      UPDATE blast_recipients
         SET status = 'FAILED', error = ${STUCK_ERROR}
       WHERE status = 'SENDING' AND sent_at < ${cutoff}::timestamptz
      RETURNING campaign_id
    ), per AS (
      SELECT campaign_id, count(*)::int AS n FROM stuck GROUP BY campaign_id
    ), upd AS (
      UPDATE blast_campaigns c
         SET failed_count = c.failed_count + per.n
        FROM per
       WHERE c.id = per.campaign_id
      RETURNING per.n
    )
    SELECT COALESCE(SUM(n), 0)::int AS count FROM upd`;
  return Number(rows[0]?.count ?? 0);
}

/**
 * Atomically leases up to `limit` due campaigns for 10 minutes (safe with several app replicas).
 * The interval is a literal: Prisma binds JS numbers as bigint and make_interval() rejects that.
 */
export async function claimDueCampaigns(now: Date, limit = 5): Promise<number[]> {
  const rows = await prisma.$queryRaw<{ id: number | bigint }[]>`
    UPDATE blast_campaigns
       SET next_send_at = ${now}::timestamptz + interval '10 minutes'
     WHERE id IN (
       SELECT id FROM blast_campaigns
        WHERE status = 'RUNNING' AND next_send_at <= ${now}::timestamptz
        ORDER BY next_send_at
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
     )
    RETURNING id`;
  return rows.map((r) => Number(r.id));
}

export async function processCampaign(campaignId: number, d?: Partial<WorkerDeps>): Promise<TickOutcome> {
  const { now: clock, random, sleep } = withDeps(d);
  const now = clock();

  const c = await prisma.blastCampaign.findUnique({ where: { id: campaignId } });
  if (!c || c.status !== CAMPAIGN_STATUS.RUNNING) return "SKIPPED";

  const profile = await prisma.userProfile.findUnique({
    where: { userId: c.userId },
    select: { isActive: true },
  });
  if (profile?.isActive !== true) {
    await setStatusIfRunning(c.id, { status: CAMPAIGN_STATUS.AUTO_PAUSED, pauseReason: PAUSE_REASON.inactive });
    return "PAUSED_INACTIVE";
  }

  let status;
  try {
    status = await gatewayGetStatus({ userId: c.userId });
  } catch {
    await scheduleNext(c.id, new Date(now.getTime() + STATUS_RETRY_MS));
    return "DEFERRED_STATUS_UNKNOWN";
  }
  if (!status.isConnected) {
    if (LOGGED_OUT_STATES.has(status.status)) {
      await setStatusIfRunning(c.id, {
        status: CAMPAIGN_STATUS.AUTO_PAUSED,
        pauseReason: PAUSE_REASON.disconnected,
      });
      return "PAUSED_DISCONNECTED";
    }
    // Unreachable WAHA or session still starting: try again later, send nothing.
    await scheduleNext(c.id, new Date(now.getTime() + STATUS_RETRY_MS));
    return "DEFERRED_STATUS_UNKNOWN";
  }

  if (!isWithinWindow(now, c.windowStart, c.windowEnd)) {
    await scheduleNext(c.id, nextWindowStart(now, c.windowStart, c.windowEnd));
    return "DEFERRED_WINDOW";
  }

  const dayStart = startOfWibDay(now);
  const sentToday = await prisma.blastRecipient.count({
    where: { status: RECIPIENT_STATUS.SENT, sentAt: { gte: dayStart }, campaign: { userId: c.userId } },
  });
  if (sentToday >= c.dailyLimit) {
    const tomorrow = new Date(dayStart.getTime() + DAY_MS);
    await scheduleNext(c.id, nextWindowStart(tomorrow, c.windowStart, c.windowEnd));
    return "DEFERRED_QUOTA";
  }

  const r = await prisma.blastRecipient.findFirst({
    where: { campaignId: c.id, status: RECIPIENT_STATUS.PENDING },
    orderBy: { position: "asc" },
    select: { id: true, contactId: true, phone: true, name: true },
  });
  if (!r) {
    await setStatusIfRunning(c.id, { status: CAMPAIGN_STATUS.COMPLETED, finishedAt: now });
    return "COMPLETED";
  }

  // sentAt doubles as the claim time so a crash mid-send can be detected on restart.
  const claimed = await prisma.blastRecipient.updateMany({
    where: { id: r.id, status: RECIPIENT_STATUS.PENDING },
    data: { status: RECIPIENT_STATUS.SENDING, sentAt: now },
  });
  if (claimed.count === 0) {
    await scheduleNext(c.id, now);
    return "SKIPPED";
  }

  const check = await gatewayCheckNumber(r.phone, { userId: c.userId });
  if (check.supported && !check.exists) {
    await prisma.blastRecipient.update({
      where: { id: r.id },
      data: { status: RECIPIENT_STATUS.FAILED, error: "Nomor tidak terdaftar di WhatsApp", sentAt: now },
    });
    await prisma.blastCampaign.update({
      where: { id: c.id },
      data: {
        failedCount: { increment: 1 },
        nextSendAt: new Date(now.getTime() + randomDelaySec(30, 90, random) * 1000),
      },
    });
    return "NOT_REGISTERED";
  }
  const chatId = check.supported && check.chatId ? check.chatId : r.phone;

  const text = renderTemplate(c.message, { nama: r.name }, random);

  try {
    await gatewayStartTyping(chatId, { userId: c.userId });
    await sleep(Math.min(8000, Math.max(3000, 3000 + text.length * 30)));
    await gatewayStopTyping(chatId, { userId: c.userId });
  } catch {
    // Typing is cosmetic; some engines don't support it.
  }

  let result: { success: boolean; messageId?: string; error?: string };
  try {
    result =
      c.imageData && c.imageMime
        ? await gatewaySendImage(
            chatId,
            {
              mimetype: c.imageMime,
              filename: c.imageName || "gambar",
              data: Buffer.from(c.imageData).toString("base64"),
            },
            text,
            { userId: c.userId }
          )
        : await gatewaySendText(chatId, text, { userId: c.userId, lidFallback: false });
  } catch (err) {
    result = { success: false, error: err instanceof Error ? err.message : "Gagal mengirim pesan" };
  }

  const sentAt = clock();
  const nextAt = new Date(sentAt.getTime() + randomDelaySec(c.delayMinSec, c.delayMaxSec, random) * 1000);

  if (result.success) {
    await prisma.blastRecipient.update({
      where: { id: r.id },
      data: { status: RECIPIENT_STATUS.SENT, renderedMessage: text, sentAt, error: null },
    });
    await prisma.blastCampaign.update({
      where: { id: c.id },
      data: { sentCount: { increment: 1 }, consecutiveFailures: 0, nextSendAt: nextAt },
    });
    if (r.contactId) await recordMessage(r.contactId, text, result.messageId);
    return "SENT";
  }

  await prisma.blastRecipient.update({
    where: { id: r.id },
    data: {
      status: RECIPIENT_STATUS.FAILED,
      renderedMessage: text,
      sentAt,
      error: result.error || "Gagal mengirim pesan",
    },
  });
  const updated = await prisma.blastCampaign.update({
    where: { id: c.id },
    data: { failedCount: { increment: 1 }, consecutiveFailures: { increment: 1 }, nextSendAt: nextAt },
  });
  if (updated.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
    await setStatusIfRunning(c.id, { status: CAMPAIGN_STATUS.AUTO_PAUSED, pauseReason: PAUSE_REASON.failures });
    return "AUTO_PAUSED_FAILURES";
  }
  return "FAILED";
}

/** Stores the blast in the chat history so the AI knows what was sent when the lead replies. */
async function recordMessage(contactId: number, text: string, wahaMessageId?: string) {
  const base = { contactId, senderType: "ai", messageBody: text };
  try {
    await prisma.message.create({ data: wahaMessageId ? { ...base, wahaMessageId } : base });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002" && wahaMessageId) {
      await prisma.message.create({ data: base }).catch(() => {});
    } else {
      console.warn("[Blast Worker] gagal menyimpan riwayat pesan:", err);
    }
  }
}

export async function runBlastTick(d?: Partial<WorkerDeps>): Promise<void> {
  const deps = withDeps(d);
  try {
    const n = await recoverStuckRecipients(deps);
    if (n > 0) console.warn(`[Blast Worker] ${n} penerima macet ditandai gagal.`);
  } catch (err) {
    console.error("[Blast Worker] recovery error:", err);
  }
  const ids = await claimDueCampaigns(deps.now());
  for (const id of ids) {
    try {
      await processCampaign(id, deps);
    } catch (err) {
      console.error(`[Blast Worker] kampanye ${id} error:`, err);
    }
  }
}

declare global {
  var __blastWorkerStarted: boolean | undefined;
}

/** Starts the in-process blast loop once per server process. Never throws. */
export function startBlastWorker(): void {
  if (globalThis.__blastWorkerStarted) return;
  globalThis.__blastWorkerStarted = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runBlastTick();
    } catch (err) {
      console.error("[Blast Worker] tick error:", err);
    } finally {
      running = false;
    }
  };

  // unref: the timer alone never keeps a process (e.g. a build worker) alive.
  setInterval(tick, TICK_MS).unref?.();
  console.log("[Blast Worker] aktif, cek setiap 20 detik.");
}
