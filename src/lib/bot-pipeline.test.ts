import { describe, it, expect, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    message: { findUnique: vi.fn(async () => null) },
    waSession: { findUnique: vi.fn(async () => ({ id: "s1", userId: "u1" })) },
    userProfile: { findUnique: vi.fn(async () => ({ isActive: false })) },
    contact: { upsert: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("./prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings: vi.fn() }));

import { executeBotPipeline, type InboundMessagePayload } from "./bot-pipeline";

describe("executeBotPipeline", () => {
  it("pesan untuk sesi milik user nonaktif diabaikan sebelum kontak dibuat", async () => {
    const res = await executeBotPipeline({
      session: "s1",
      from: "628123@c.us",
      body: "halo",
      type: "chat",
      fromMe: false,
      wahaMessageId: "m1",
    } as InboundMessagePayload);
    expect(res.actionTaken).toBe("IGNORED_INACTIVE_USER");
    expect(prismaMock.contact.upsert).not.toHaveBeenCalled();
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
    expect(prismaMock.contact.findFirst).not.toHaveBeenCalled();
  });
});
