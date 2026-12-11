import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    userProfile: {
      findMany: vi.fn(async () => [{ userId: "off" }]),
      findUnique: vi.fn(async (): Promise<any> => ({ businessName: "Toko Maju Jaya" })),
    },
    followUpRule: { findMany: vi.fn(async (): Promise<any[]> => []) },
    waSession: { findUnique: vi.fn(async () => ({ id: "usr_u1" })) },
    contact: { findMany: vi.fn(async (): Promise<any[]> => []), update: vi.fn(async () => ({})) },
    message: { create: vi.fn(async () => ({})) },
  },
}));
const { getBlastBlockedContactIds } = vi.hoisted(() => ({
  getBlastBlockedContactIds: vi.fn(async (): Promise<number[]> => []),
}));
vi.mock("@/lib/blast/followup-guard", () => ({ getBlastBlockedContactIds }));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
const { gatewaySendText } = vi.hoisted(() => ({ gatewaySendText: vi.fn(async () => undefined) }));
vi.mock("@/lib/gateway", () => ({ gatewaySendText }));
vi.mock("@/lib/ai-agent", () => ({ validateAndCleanCustomerName: vi.fn() }));
const { getAuthenticatedUser, getUserProfile } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(async (): Promise<any> => null),
  getUserProfile: vi.fn(async (): Promise<any> => null),
}));
vi.mock("@/lib/auth-server", () => ({ getAuthenticatedUser, getUserProfile }));

import { POST } from "./route";

describe("followup trigger", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "s";
  });
  it("mode cron melewati rule milik user nonaktif", async () => {
    await POST(
      new NextRequest("http://x/api/followup/trigger", {
        method: "POST",
        headers: { authorization: "Bearer s" },
      }),
    );
    expect(prismaMock.followUpRule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true, userId: { notIn: ["off"] } }),
      }),
    );
  });

  it("user login nonaktif ditolak 403 tanpa memproses rule", async () => {
    prismaMock.followUpRule.findMany.mockClear();
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u9", app_metadata: {} });
    getUserProfile.mockResolvedValueOnce({ isActive: false });
    const res = await POST(
      new NextRequest("http://x/api/followup/trigger", { method: "POST" }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Akun dinonaktifkan. Hubungi admin.");
    expect(prismaMock.followUpRule.findMany).not.toHaveBeenCalled();
  });

  it("user login tanpa profil (bukan tenant) ditolak 403", async () => {
    prismaMock.followUpRule.findMany.mockClear();
    getAuthenticatedUser.mockResolvedValueOnce({ id: "stranger", app_metadata: {} });
    getUserProfile.mockResolvedValueOnce(null);
    const res = await POST(
      new NextRequest("http://x/api/followup/trigger", { method: "POST" }),
    );
    expect(res.status).toBe(403);
    expect(prismaMock.followUpRule.findMany).not.toHaveBeenCalled();
  });

  it("melewati kontak yang sedang/baru diblast (filter di query, bukan setelah take)", async () => {
    prismaMock.followUpRule.findMany.mockResolvedValueOnce([
      { id: 1, userId: "u1", ruleName: "R", targetLeadStatus: "Cold", inactivityHours: 24, aiPromptInstruction: "", isActive: true },
    ]);
    getBlastBlockedContactIds.mockResolvedValueOnce([7, 9]);
    await POST(
      new NextRequest("http://x/api/followup/trigger", {
        method: "POST",
        headers: { authorization: "Bearer s" },
      }),
    );
    expect(getBlastBlockedContactIds).toHaveBeenCalledWith("u1", expect.any(Date));
    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { notIn: [7, 9] } }) }),
    );
  });

  it("tanpa kontak terblokir, where tidak memuat filter id", async () => {
    prismaMock.contact.findMany.mockClear();
    prismaMock.followUpRule.findMany.mockResolvedValueOnce([
      { id: 1, userId: "u1", ruleName: "R", targetLeadStatus: "Cold", inactivityHours: 24, aiPromptInstruction: "", isActive: true },
    ]);
    getBlastBlockedContactIds.mockResolvedValueOnce([]);
    await POST(
      new NextRequest("http://x/api/followup/trigger", {
        method: "POST",
        headers: { authorization: "Bearer s" },
      }),
    );
    const where = (prismaMock.contact.findMany.mock.calls[0] as any)[0].where;
    expect(where).not.toHaveProperty("id");
  });

  it("hanya kontak yang pernah membalas (import WA/Excel tidak di-follow-up)", async () => {
    prismaMock.contact.findMany.mockClear();
    prismaMock.followUpRule.findMany.mockResolvedValueOnce([
      { id: 1, userId: "u1", ruleName: "R", targetLeadStatus: "Cold", inactivityHours: 24, aiPromptInstruction: "", isActive: true },
    ]);
    await POST(
      new NextRequest("http://x/api/followup/trigger", {
        method: "POST",
        headers: { authorization: "Bearer s" },
      }),
    );
    const where = (prismaMock.contact.findMany.mock.calls[0] as any)[0].where;
    expect(where.messages).toEqual({ some: { senderType: "customer" } });
  });

  it("follow-up memakai nama bisnis pemilik rule, bukan Lampung Cerdas", async () => {
    prismaMock.followUpRule.findMany.mockResolvedValueOnce([
      { id: 1, userId: "u1", ruleName: "R", targetLeadStatus: "Cold", inactivityHours: 24, aiPromptInstruction: "", isActive: true },
    ]);
    prismaMock.contact.findMany.mockResolvedValueOnce([
      { id: 5, phoneNumber: "628111", whatsappLid: null, customerName: "Budi", leadStage: "NEW_LEAD" },
    ]);
    vi.useFakeTimers();
    try {
      const pending = POST(
        new NextRequest("http://x/api/followup/trigger", {
          method: "POST",
          headers: { authorization: "Bearer s" },
        }),
      );
      await vi.runAllTimersAsync();
      await pending;
    } finally {
      vi.useRealTimers();
    }
    expect(prismaMock.userProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" } }),
    );
    const sent = (gatewaySendText.mock.calls[0] as any)[1] as string;
    expect(sent).toContain("Toko Maju Jaya");
    expect(sent).not.toMatch(/Lampung Cerdas|Kak Cerdas/);
  });
});
