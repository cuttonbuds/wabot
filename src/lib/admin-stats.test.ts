import { describe, it, expect } from "vitest";
import {
  aggregateDashboard,
  classifyActivity,
  dayKey,
  dayKeys,
  parseRange,
  rangeStart,
} from "./admin-stats";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 2026-12-07 10:00 WIB
const NOW = new Date("2026-12-07T03:00:00Z");

describe("parseRange", () => {
  it("accepts 7, 30 and 90", () => {
    expect(parseRange("7")).toBe(7);
    expect(parseRange("30")).toBe(30);
    expect(parseRange("90")).toBe(90);
  });
  it("falls back to 30 for anything else", () => {
    expect(parseRange(undefined)).toBe(30);
    expect(parseRange("14")).toBe(30);
    expect(parseRange(["7", "90"])).toBe(7);
    expect(parseRange("abc")).toBe(30);
  });
});

describe("Jakarta day helpers", () => {
  it("buckets by WIB, not UTC", () => {
    // 2026-12-06 18:00 UTC = 2026-12-07 01:00 WIB
    expect(dayKey(new Date("2026-12-06T18:00:00Z"))).toBe("2026-12-07");
    expect(dayKey(new Date("2026-12-06T16:59:59Z"))).toBe("2026-12-06");
  });
  it("lists the last N days ending today, oldest first", () => {
    expect(dayKeys(NOW, 3)).toEqual(["2026-12-05", "2026-12-06", "2026-12-07"]);
  });
  it("starts the range at WIB midnight of the first day", () => {
    expect(rangeStart(NOW, 3).toISOString()).toBe("2026-12-04T17:00:00.000Z");
  });
});

describe("classifyActivity", () => {
  it("grades by time since the last message", () => {
    expect(classifyActivity(null, NOW)).toBe("NEVER");
    expect(classifyActivity(new Date(NOW.getTime() - 2 * HOUR), NOW)).toBe("TODAY");
    expect(classifyActivity(new Date(NOW.getTime() - 3 * DAY), NOW)).toBe("WEEK");
    expect(classifyActivity(new Date(NOW.getTime() - 20 * DAY), NOW)).toBe("MONTH");
    expect(classifyActivity(new Date(NOW.getTime() - 45 * DAY), NOW)).toBe("DORMANT");
  });
});

describe("aggregateDashboard", () => {
  const tenants = [
    { id: "u1", email: "a@x.id", businessName: "A", isActive: true, waStatus: "CONNECTED" },
    { id: "u2", email: "b@x.id", businessName: "B", isActive: true, waStatus: "SCAN_QR" },
    { id: "u3", email: "c@x.id", businessName: "C", isActive: false, waStatus: null },
  ];

  const stats = aggregateDashboard({
    now: NOW,
    range: 7,
    tenants,
    messageRows: [
      { day: "2026-12-07", userId: "u1", senderType: "customer", count: 5 },
      { day: "2026-12-07", userId: "u1", senderType: "ai", count: 4 },
      { day: "2026-12-06", userId: "u1", senderType: "agent", count: 1 },
      { day: "2026-12-06", userId: "u2", senderType: "customer", count: 2 },
      // not a tenant (admin / legacy data) — must be ignored
      { day: "2026-12-07", userId: "admin", senderType: "customer", count: 99 },
      // outside the window — must be ignored
      { day: "2026-11-01", userId: "u2", senderType: "ai", count: 50 },
    ],
    lastActivity: [
      { userId: "u1", lastAt: new Date(NOW.getTime() - HOUR) },
      { userId: "u2", lastAt: new Date(NOW.getTime() - DAY - HOUR) },
      { userId: "admin", lastAt: NOW },
    ],
    newContacts: [{ userId: "u1", count: 3 }],
    broadcasts: [{ userId: "u2", sent: 12 }],
  });

  it("totals only tenant messages inside the range", () => {
    expect(stats.totals.messages).toBe(12);
    expect(stats.totals.customerMessages).toBe(7);
    expect(stats.totals.aiMessages).toBe(4);
    expect(stats.totals.agentMessages).toBe(1);
  });

  it("counts accounts, connections and weekly active users", () => {
    expect(stats.totals.users).toBe(3);
    expect(stats.totals.activeAccounts).toBe(2);
    expect(stats.totals.connected).toBe(1);
    expect(stats.totals.activeWeek).toBe(2);
  });

  it("builds a zero-filled daily series with distinct active users", () => {
    expect(stats.daily).toHaveLength(7);
    expect(stats.daily[0]).toEqual({ day: "2026-12-01", customer: 0, ai: 0, agent: 0, activeUsers: 0 });
    expect(stats.daily[5]).toEqual({ day: "2026-12-06", customer: 2, ai: 0, agent: 1, activeUsers: 2 });
    expect(stats.daily[6]).toEqual({ day: "2026-12-07", customer: 5, ai: 4, agent: 0, activeUsers: 1 });
  });

  it("distributes users over activity levels", () => {
    expect(stats.activity).toEqual({ TODAY: 1, WEEK: 1, MONTH: 0, DORMANT: 0, NEVER: 1 });
  });

  it("lists users most recently active first, never-active last", () => {
    expect(stats.users.map((u) => u.id)).toEqual(["u1", "u2", "u3"]);
    const u1 = stats.users[0];
    expect(u1).toMatchObject({ messages: 10, customer: 5, ai: 4, agent: 1, newContacts: 3, broadcastsSent: 0, level: "TODAY" });
    expect(stats.users[1]).toMatchObject({ messages: 2, broadcastsSent: 12, level: "WEEK" });
    expect(stats.users[2]).toMatchObject({ messages: 0, lastActivityAt: null, level: "NEVER" });
  });
});
