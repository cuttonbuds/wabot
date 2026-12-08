import { gatewayGetStatus, gatewaySendText } from "./gateway";
import { recordBroadcastLog, updateBroadcastCampaign } from "./broadcast";

/**
 * Group broadcast sending, run in the background of the Node server.
 *
 * The send loop used to run inside the POST request: N groups x (delay + send time)
 * easily passed the 100s proxy timeout (Cloudflare) with ~20+ groups, so the browser
 * got an error while the server kept going or stopped mid-way. Now the route creates
 * the campaign, starts this runner without awaiting it and returns at once; the page
 * polls /api/broadcast/history?id= for progress.
 */

export type GroupTarget = { jid: string; name: string };

export type GroupBroadcastJob = {
  campaignId: number;
  userId: string;
  sessionId: string;
  message: string;
  groups: GroupTarget[];
  delaySeconds: number;
};

export type CampaignFinalStatus = "COMPLETED" | "PARTIAL" | "FAILED";

export type RunnerDeps = {
  sendText: (jid: string, text: string, job: GroupBroadcastJob) => Promise<{ success: boolean; error?: string }>;
  /** true = connected, false = logged out / stopped, null = unknown (keep going). */
  isConnected: (job: GroupBroadcastJob) => Promise<boolean | null>;
  recordLog: typeof recordBroadcastLog;
  updateCampaign: typeof updateBroadcastCampaign;
  sleep: (ms: number) => Promise<void>;
};

export const DISCONNECTED_SKIP_ERROR =
  "Tidak dikirim: WhatsApp terputus di tengah broadcast. Hubungkan ulang sesi lalu kirim ulang ke grup ini.";

// Same rule as the Blast worker. "DISCONNECTED" is left out on purpose: the adapter also
// reports it when WAHA simply did not answer, which must not stop the broadcast.
const LOGGED_OUT_STATES = new Set(["SCAN_QR", "STOPPED", "FAILED"]);

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const defaultDeps: RunnerDeps = {
  sendText: (jid, text, job) =>
    gatewaySendText(jid, text, { userId: job.userId, sessionId: job.sessionId, lidFallback: false }),
  isConnected: async (job) => {
    try {
      const status = await gatewayGetStatus({ userId: job.userId });
      if (status.isConnected) return true;
      return LOGGED_OUT_STATES.has(status.status) ? false : null;
    } catch {
      return null;
    }
  },
  recordLog: recordBroadcastLog,
  updateCampaign: updateBroadcastCampaign,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export function finalStatusFor(successCount: number, failedCount: number): CampaignFinalStatus {
  if (failedCount === 0) return "COMPLETED";
  return successCount === 0 ? "FAILED" : "PARTIAL";
}

export async function runGroupBroadcast(
  job: GroupBroadcastJob,
  overrides?: Partial<RunnerDeps>
): Promise<{ status: CampaignFinalStatus; successCount: number; failedCount: number }> {
  const deps: RunnerDeps = { ...defaultDeps, ...overrides };
  let successCount = 0;
  let failedCount = 0;

  try {
    for (let i = 0; i < job.groups.length; i++) {
      const { jid, name } = job.groups[i];

      let result: { success: boolean; error?: string };
      try {
        result = await deps.sendText(jid, job.message, job);
      } catch (err: unknown) {
        result = { success: false, error: errorText(err) || "Kesalahan jaringan gateway" };
      }

      if (result.success) {
        successCount++;
        await deps.recordLog({ campaignId: job.campaignId, groupJid: jid, groupName: name, status: "SENT" });
      } else {
        failedCount++;
        await deps.recordLog({
          campaignId: job.campaignId,
          groupJid: jid,
          groupName: name,
          status: "FAILED",
          errorMessage: result.error || "Gagal mengirim pesan via Gateway",
        });

        // A logged-out session fails every remaining group: stop instead of burning through them.
        if ((await deps.isConnected(job)) === false) {
          const remaining = job.groups.slice(i + 1);
          for (const g of remaining) {
            await deps.recordLog({
              campaignId: job.campaignId,
              groupJid: g.jid,
              groupName: g.name,
              status: "FAILED",
              errorMessage: DISCONNECTED_SKIP_ERROR,
            });
          }
          failedCount += remaining.length;
          break;
        }
      }

      // Live progress for the page's polling.
      await deps.updateCampaign(job.campaignId, { status: "SENDING", successCount, failedCount });

      if (i < job.groups.length - 1) {
        await deps.sleep(job.delaySeconds * 1000);
      }
    }
  } catch (err: unknown) {
    // DB error mid-run: count what was not processed as failed so the campaign never stays SENDING.
    console.error(`[Broadcast] Kampanye ${job.campaignId} berhenti karena error:`, errorText(err));
    failedCount = job.groups.length - successCount;
  }

  const status = finalStatusFor(successCount, failedCount);
  try {
    await deps.updateCampaign(job.campaignId, { status, successCount, failedCount });
  } catch (err: unknown) {
    console.error(`[Broadcast] Gagal menyimpan status akhir kampanye ${job.campaignId}:`, errorText(err));
  }
  return { status, successCount, failedCount };
}

// One broadcast per user at a time: two loops in parallel would double the send rate.
const runningByUser = new Map<string, number>();

export function getRunningBroadcast(userId: string): number | null {
  return runningByUser.get(userId) ?? null;
}

/** Starts the job without awaiting it. Returns false if this user already has one running. */
export function startGroupBroadcast(job: GroupBroadcastJob): boolean {
  if (runningByUser.has(job.userId)) return false;
  runningByUser.set(job.userId, job.campaignId);

  void runGroupBroadcast(job)
    .then((r) =>
      console.log(
        `[Broadcast] Kampanye ${job.campaignId} selesai: ${r.status}, berhasil ${r.successCount}, gagal ${r.failedCount}.`
      )
    )
    .catch((err) => console.error(`[Broadcast] Kampanye ${job.campaignId} error:`, err))
    .finally(() => {
      if (runningByUser.get(job.userId) === job.campaignId) runningByUser.delete(job.userId);
    });

  return true;
}
