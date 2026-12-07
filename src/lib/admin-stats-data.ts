// SERVER ONLY: loads usage numbers for the admin dashboard. Admins only see
// aggregates (counts per tenant/day), never contact names or message bodies.
import { prisma } from "@/lib/prisma";
import { listTenantUsers } from "@/lib/admin-users";
import { aggregateDashboard, rangeStart, type AdminDashboardStats, type RangeDays } from "@/lib/admin-stats";

export async function getAdminDashboardStats(range: RangeDays, now = new Date()): Promise<AdminDashboardStats> {
  const since = rangeStart(now, range);

  // `created_at` may be `timestamp` (Prisma, stored as UTC) or `timestamptz`
  // (supabase_schema.sql); casting to timestamptz handles both under the
  // UTC session timezone, then the day is taken in WIB.
  const [tenants, messageRows, lastActivity, newContacts, broadcasts] = await Promise.all([
    listTenantUsers(),
    prisma.$queryRaw<{ day: string; userId: string; senderType: string; count: number }[]>`
      SELECT to_char((m.created_at::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS "day",
             c.user_id::text AS "userId",
             m.sender_type AS "senderType",
             COUNT(*)::int AS "count"
      FROM messages m
      JOIN contacts c ON c.id = m.contact_id
      WHERE m.created_at >= ${since}
      GROUP BY 1, 2, 3`,
    prisma.$queryRaw<{ userId: string; lastAt: Date | null }[]>`
      SELECT c.user_id::text AS "userId", MAX(m.created_at::timestamptz) AS "lastAt"
      FROM messages m
      JOIN contacts c ON c.id = m.contact_id
      GROUP BY 1`,
    prisma.contact.groupBy({
      by: ["userId"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.broadcastCampaign.groupBy({
      by: ["userId"],
      where: { createdAt: { gte: since } },
      _sum: { successCount: true },
    }),
  ]);

  return aggregateDashboard({
    now,
    range,
    tenants,
    messageRows,
    lastActivity,
    newContacts: newContacts.map((r) => ({ userId: r.userId, count: r._count._all })),
    broadcasts: broadcasts.map((r) => ({ userId: r.userId, sent: r._sum.successCount ?? 0 })),
  });
}
