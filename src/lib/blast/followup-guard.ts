import { prisma } from "@/lib/prisma";

/**
 * Contacts that Auto Follow-Up must skip because of a blast:
 * - still waiting for their turn in an active campaign (the promo hasn't arrived yet), or
 * - blasted in the last 3 days and have not replied since.
 * Done in SQL so blocked contacts never crowd out the follow-up batch (`take: 10`).
 */
export async function getBlastBlockedContactIds(userId: string, now: Date): Promise<number[]> {
  const rows = await prisma.$queryRaw<{ contact_id: bigint | number }[]>`
    SELECT DISTINCT r.contact_id
      FROM blast_recipients r
      JOIN blast_campaigns c ON c.id = r.campaign_id
      JOIN contacts ct ON ct.id = r.contact_id
     WHERE c.user_id = ${userId}
       AND r.contact_id IS NOT NULL
       AND (
         (r.status IN ('PENDING', 'SENDING') AND c.status IN ('RUNNING', 'PAUSED', 'AUTO_PAUSED'))
         OR (
           r.status = 'SENT'
           AND r.sent_at >= ${now}::timestamptz - interval '3 days'
           AND (ct.last_customer_message_at IS NULL OR ct.last_customer_message_at <= r.sent_at)
         )
       )`;
  return rows.map((r) => Number(r.contact_id));
}
