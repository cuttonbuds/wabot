import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    userProfile: { findMany: vi.fn(async () => [{ userId: "off" }]) },
    followUpRule: { findMany: vi.fn(async () => []) },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/gateway", () => ({ gatewaySendText: vi.fn() }));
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
});
