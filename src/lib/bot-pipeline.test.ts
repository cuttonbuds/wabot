import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, aiAgentMock, sendHandoffNotification } = vi.hoisted(() => ({
  prismaMock: {
    message: { findUnique: vi.fn(async () => null), create: vi.fn(), findMany: vi.fn(async () => []) },
    waSession: { findUnique: vi.fn(async () => ({ id: "s1", userId: "u1" })) },
    userProfile: { findUnique: vi.fn() },
    contact: { upsert: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  },
  aiAgentMock: { processCustomerMessageWithAi: vi.fn() },
  sendHandoffNotification: vi.fn(async () => true),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("./prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings: vi.fn() }));
vi.mock("./ai-agent", () => ({
  processCustomerMessageWithAi: aiAgentMock.processCustomerMessageWithAi,
  validateAndCleanCustomerName: (name: unknown) => (typeof name === "string" && name ? name : null),
}));
vi.mock("./gateway", () => ({
  gatewaySendSeen: vi.fn(async () => {}),
  gatewayStartTyping: vi.fn(async () => {}),
  gatewayStopTyping: vi.fn(async () => {}),
  gatewaySendText: vi.fn(async () => ({ success: true })),
}));
vi.mock("./handoff-notify", async (importActual) => ({
  ...(await importActual<typeof import("./handoff-notify")>()),
  sendHandoffNotification,
}));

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

describe("executeBotPipeline: notifikasi handoff", () => {
  const contact = {
    id: 7,
    userId: "u1",
    phoneNumber: "628123",
    whatsappLid: null,
    customerName: "Budi",
    handlingStatus: "AI_HANDLED",
  };

  function setup(opts: { notifyPhone: string | null; humanHandoff: boolean }) {
    prismaMock.userProfile.findUnique.mockResolvedValue({
      isActive: true,
      handoffNotifyPhone: opts.notifyPhone,
    });
    prismaMock.contact.findFirst.mockResolvedValue({ ...contact });
    prismaMock.contact.update.mockImplementation(async ({ data }: any) => ({ ...contact, ...data }));
    aiAgentMock.processCustomerMessageWithAi.mockResolvedValue({
      replyMessage: "ok",
      structuredOutput: {
        human_handoff: opts.humanHandoff,
        handoff_reason: opts.humanHandoff ? "Komplain" : null,
      },
    });
  }

  it("handoff AI + nomor notifikasi ada -> kirim sekali", async () => {
    setup({ notifyPhone: "6281111", humanHandoff: true });
    const res = await executeBotPipeline({ ...payload });
    expect(res.actionTaken).toBe("AI_REPLIED");
    expect(sendHandoffNotification).toHaveBeenCalledTimes(1);
    expect(sendHandoffNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        sessionId: "s1",
        notifyPhone: "6281111",
        contactId: 7,
        reason: "Komplain",
        lastMessage: "halo",
      }),
    );
  });

  it("nomor notifikasi kosong -> tidak kirim", async () => {
    setup({ notifyPhone: null, humanHandoff: true });
    await executeBotPipeline({ ...payload });
    expect(sendHandoffNotification).not.toHaveBeenCalled();
  });

  it("bukan handoff -> tidak kirim", async () => {
    setup({ notifyPhone: "6281111", humanHandoff: false });
    await executeBotPipeline({ ...payload });
    expect(sendHandoffNotification).not.toHaveBeenCalled();
  });

  it("notifikasi gagal -> pipeline tetap AI_REPLIED", async () => {
    setup({ notifyPhone: "6281111", humanHandoff: true });
    sendHandoffNotification.mockResolvedValueOnce(false);
    const res = await executeBotPipeline({ ...payload });
    expect(res.actionTaken).toBe("AI_REPLIED");
  });
});

describe("executeBotPipeline: balasan dari nomor notifikasi", () => {
  it("pesan dari nomor notifikasi owner diabaikan, bukan jadi lead", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: true, handoffNotifyPhone: "628123" });
    const res = await executeBotPipeline({ ...payload });
    expect(res.actionTaken).toBe("IGNORED_NOTIFY_NUMBER");
    expect(prismaMock.contact.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
    expect(aiAgentMock.processCustomerMessageWithAi).not.toHaveBeenCalled();
  });
});
