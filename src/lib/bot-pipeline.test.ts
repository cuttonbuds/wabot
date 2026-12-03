import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    message: { findUnique: vi.fn(async () => null) },
    waSession: { findUnique: vi.fn(async () => ({ id: "s1", userId: "u1" })) },
    userProfile: { findUnique: vi.fn() },
    contact: { upsert: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("./prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings: vi.fn() }));

import { executeBotPipeline, type InboundMessagePayload } from "./bot-pipeline";

const payload = {
  session: "s1",
  from: "628123@c.us",
  body: "halo",
  type: "chat",
  fromMe: false,
  wahaMessageId: "m1",
} as InboundMessagePayload;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("executeBotPipeline", () => {
  it("pesan untuk sesi milik user nonaktif diabaikan sebelum kontak dibuat", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: false });
    const res = await executeBotPipeline({ ...payload });
    expect(res.actionTaken).toBe("IGNORED_INACTIVE_USER");
    expect(prismaMock.contact.upsert).not.toHaveBeenCalled();
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
    expect(prismaMock.contact.findFirst).not.toHaveBeenCalled();
  });

  it("tabel user_profiles belum ada (P2021) -> pesan tetap diproses", async () => {
    prismaMock.userProfile.findUnique.mockRejectedValue(
      Object.assign(new Error("table missing"), { code: "P2021" }),
    );
    const res = await executeBotPipeline({ ...payload });
    expect(res.actionTaken).not.toBe("IGNORED_INACTIVE_USER");
    const touchedContacts =
      prismaMock.contact.upsert.mock.calls.length +
      prismaMock.contact.create.mock.calls.length +
      prismaMock.contact.findFirst.mock.calls.length;
    expect(touchedContacts).toBeGreaterThan(0);
  });
});
