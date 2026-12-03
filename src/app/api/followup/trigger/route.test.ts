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
vi.mock("@/lib/auth-server", () => ({ getAuthenticatedUser: vi.fn(async () => null) }));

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
});
