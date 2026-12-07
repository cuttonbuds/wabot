// Pure aggregation for the admin usage dashboard (no DB access here, so it can
// be unit tested). The queries live in admin-stats-data.ts.

export const RANGE_OPTIONS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];
const DEFAULT_RANGE: RangeDays = 30;

export function parseRange(raw: string | string[] | undefined): RangeDays {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return (RANGE_OPTIONS as readonly number[]).includes(value) ? (value as RangeDays) : DEFAULT_RANGE;
}

// Days are bucketed in WIB (UTC+7, no DST), the timezone the platform runs in.
const WIB_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/** YYYY-MM-DD of the given instant in WIB. */
export function dayKey(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

/** Instant of WIB midnight on the first day of a `days`-long range ending today. */
export function rangeStart(now: Date, days: number): Date {
  const todayMidnightWib = Date.parse(`${dayKey(now)}T00:00:00Z`) - WIB_OFFSET_MS;
  return new Date(todayMidnightWib - (days - 1) * DAY_MS);
}

/** The `days` WIB day keys ending today, oldest first. */
export function dayKeys(now: Date, days: number): string[] {
  const start = rangeStart(now, days).getTime();
  return Array.from({ length: days }, (_, i) => dayKey(new Date(start + i * DAY_MS)));
}

export type ActivityLevel = "TODAY" | "WEEK" | "MONTH" | "DORMANT" | "NEVER";

export const ACTIVITY_LEVELS: { key: ActivityLevel; label: string; hint: string }[] = [
  { key: "TODAY", label: "Aktif hari ini", hint: "ada pesan dalam 24 jam terakhir" },
  { key: "WEEK", label: "Aktif minggu ini", hint: "pesan terakhir 1–7 hari lalu" },
  { key: "MONTH", label: "Mulai pasif", hint: "pesan terakhir 8–30 hari lalu" },
  { key: "DORMANT", label: "Tidak aktif", hint: "tidak ada pesan lebih dari 30 hari" },
  { key: "NEVER", label: "Belum pernah dipakai", hint: "belum ada pesan sama sekali" },
];

export function classifyActivity(lastAt: Date | null, now: Date): ActivityLevel {
  if (!lastAt) return "NEVER";
  const age = now.getTime() - lastAt.getTime();
  if (age <= DAY_MS) return "TODAY";
  if (age <= 7 * DAY_MS) return "WEEK";
  if (age <= 30 * DAY_MS) return "MONTH";
  return "DORMANT";
}

export interface TenantInput {
  id: string;
  email: string;
  businessName: string;
  isActive: boolean;
  waStatus: string | null;
}

export interface MessageCountRow {
  day: string; // WIB YYYY-MM-DD
  userId: string;
  senderType: string; // customer | ai | agent
  count: number;
}

export interface DailyPoint {
  day: string;
  customer: number;
  ai: number;
  agent: number;
  activeUsers: number;
}

export interface UserUsage extends TenantInput {
  level: ActivityLevel;
  lastActivityAt: string | null;
  messages: number;
  customer: number;
  ai: number;
  agent: number;
  newContacts: number;
  broadcastsSent: number;
}

export interface AdminDashboardStats {
  range: RangeDays;
  generatedAt: string;
  totals: {
    users: number;
    activeAccounts: number;
    connected: number;
    activeWeek: number;
    messages: number;
    customerMessages: number;
    aiMessages: number;
    agentMessages: number;
  };
  daily: DailyPoint[];
  activity: Record<ActivityLevel, number>;
  users: UserUsage[];
}

type SenderKey = "customer" | "ai" | "agent";
function senderKey(raw: string): SenderKey | null {
  return raw === "customer" || raw === "ai" || raw === "agent" ? raw : null;
}

export function aggregateDashboard(input: {
  now: Date;
  range: RangeDays;
  tenants: TenantInput[];
  messageRows: MessageCountRow[];
  lastActivity: { userId: string; lastAt: Date | null }[];
  newContacts: { userId: string; count: number }[];
  broadcasts: { userId: string; sent: number }[];
}): AdminDashboardStats {
  const { now, range, tenants } = input;
  const tenantIds = new Set(tenants.map((t) => t.id));

  const days = dayKeys(now, range);
  const dailyByKey = new Map<string, DailyPoint & { users: Set<string> }>(
    days.map((day) => [day, { day, customer: 0, ai: 0, agent: 0, activeUsers: 0, users: new Set() }]),
  );

  const perUser = new Map<string, Record<SenderKey, number>>();
  for (const row of input.messageRows) {
    const key = senderKey(row.senderType);
    const bucket = dailyByKey.get(row.day);
    if (!key || !bucket || !tenantIds.has(row.userId)) continue;
    bucket[key] += row.count;
    bucket.users.add(row.userId);
    const counts = perUser.get(row.userId) ?? { customer: 0, ai: 0, agent: 0 };
    counts[key] += row.count;
    perUser.set(row.userId, counts);
  }

  const daily: DailyPoint[] = days.map((day) => {
    const { users, ...point } = dailyByKey.get(day)!;
    return { ...point, activeUsers: users.size };
  });

  const lastById = new Map(input.lastActivity.map((r) => [r.userId, r.lastAt]));
  const contactsById = new Map(input.newContacts.map((r) => [r.userId, r.count]));
  const broadcastById = new Map(input.broadcasts.map((r) => [r.userId, r.sent]));

  const activity: Record<ActivityLevel, number> = { TODAY: 0, WEEK: 0, MONTH: 0, DORMANT: 0, NEVER: 0 };
  const users: UserUsage[] = tenants.map((t) => {
    const lastAt = lastById.get(t.id) ?? null;
    const level = classifyActivity(lastAt, now);
    activity[level] += 1;
    const counts = perUser.get(t.id) ?? { customer: 0, ai: 0, agent: 0 };
    return {
      ...t,
      level,
      lastActivityAt: lastAt ? lastAt.toISOString() : null,
      ...counts,
      messages: counts.customer + counts.ai + counts.agent,
      newContacts: contactsById.get(t.id) ?? 0,
      broadcastsSent: broadcastById.get(t.id) ?? 0,
    };
  });

  users.sort((a, b) => {
    if (a.lastActivityAt !== b.lastActivityAt) {
      if (!a.lastActivityAt) return 1;
      if (!b.lastActivityAt) return -1;
      return a.lastActivityAt < b.lastActivityAt ? 1 : -1;
    }
    return b.messages - a.messages;
  });

  const sum = (k: SenderKey) => users.reduce((n, u) => n + u[k], 0);
  const customerMessages = sum("customer");
  const aiMessages = sum("ai");
  const agentMessages = sum("agent");

  return {
    range,
    generatedAt: now.toISOString(),
    totals: {
      users: tenants.length,
      activeAccounts: tenants.filter((t) => t.isActive).length,
      connected: tenants.filter((t) => t.waStatus === "CONNECTED").length,
      activeWeek: activity.TODAY + activity.WEEK,
      messages: customerMessages + aiMessages + agentMessages,
      customerMessages,
      aiMessages,
      agentMessages,
    },
    daily,
    activity,
    users,
  };
}
