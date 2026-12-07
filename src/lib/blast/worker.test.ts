import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, gw } = vi.hoisted(() => ({
  prismaMock: {
    blastCampaign: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    blastRecipient: { count: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    userProfile: { findUnique: vi.fn() },
    message: { create: vi.fn() },
    contact: { update: vi.fn() },
    $queryRaw: vi.fn(),
  },
  gw: {
    gatewayGetStatus: vi.fn(),
    gatewayCheckNumber: vi.fn(),
    gatewaySendText: vi.fn(),
    gatewaySendImage: vi.fn(),
    gatewayStartTyping: vi.fn(),
    gatewayStopTyping: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/gateway", () => gw);

import { claimDueCampaigns, processCampaign, recoverStuckRecipients, runBlastTick } from "./worker";

const NOW = new Date("2026-12-07T02:00:00Z"); // 09:00 WIB
const deps = { now: () => NOW, random: () => 0, sleep: async () => {} };

const campaign = (over: Record<string, unknown> = {}) => ({
  id: 1,
  userId: "u1",
  message: "{Halo|Hai} {{nama}}",
  imageData: null,
  imageMime: null,
  imageName: null,
  status: "RUNNING",
  delayMinSec: 300,
  delayMaxSec: 900,
  windowStart: "08:00",
  windowEnd: "20:00",
  dailyLimit: 50,
  consecutiveFailures: 0,
  ...over,
});
const recipient = { id: 10, contactId: 5, phone: "6281234567890", name: "Budi" };

function allWrites() {
  return [
    ...prismaMock.blastCampaign.update.mock.calls,
    ...prismaMock.blastCampaign.updateMany.mock.calls,
  ].map((c) => c[0]);
}
function campaignNextSendAt(): Date | undefined {
  const w = allWrites().find((a) => a.data?.nextSendAt);
  return w?.data.nextSendAt;
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$queryRaw.mockReset();
  prismaMock.blastCampaign.findUnique.mockResolvedValue(campaign());
  prismaMock.blastCampaign.update.mockImplementation(async (a: { data?: { consecutiveFailures?: { increment?: number } } }) => ({
    ...campaign(),
    consecutiveFailures: a.data?.consecutiveFailures?.increment ? 1 : 0,
  }));
  prismaMock.blastCampaign.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: true });
  prismaMock.blastRecipient.count.mockResolvedValue(0);
  prismaMock.blastRecipient.findFirst.mockResolvedValue(recipient);
  prismaMock.blastRecipient.updateMany.mockResolvedValue({ count: 1 });
  gw.gatewayGetStatus.mockResolvedValue({ isConnected: true, status: "CONNECTED" });
  gw.gatewayCheckNumber.mockResolvedValue({ supported: true, exists: true, chatId: "6281234567890@c.us" });
  gw.gatewaySendText.mockResolvedValue({ success: true, messageId: "m1" });
  gw.gatewaySendImage.mockResolvedValue({ success: true, messageId: "m2" });
});

describe("processCampaign", () => {
  it("sends text and schedules next", async () => {
    expect(await processCampaign(1, deps)).toBe("SENT");
    expect(gw.gatewaySendText).toHaveBeenCalledWith("6281234567890@c.us", "Halo Budi", { userId: "u1", lidFallback: false });
    expect(prismaMock.message.create).toHaveBeenCalledWith({
      data: { contactId: 5, senderType: "ai", messageBody: "Halo Budi", wahaMessageId: "m1" },
    });
    expect(prismaMock.blastRecipient.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: expect.objectContaining({ status: "SENT", renderedMessage: "Halo Budi", sentAt: NOW }),
    });
    expect(campaignNextSendAt()).toEqual(new Date(NOW.getTime() + 300_000));
    expect(prismaMock.contact.update).not.toHaveBeenCalled();
    expect(gw.gatewayStartTyping).toHaveBeenCalled();
    expect(gw.gatewayStopTyping).toHaveBeenCalled();
  });

  it("image campaign uses sendImage with caption", async () => {
    prismaMock.blastCampaign.findUnique.mockResolvedValue(
      campaign({ imageData: Buffer.from("PNG"), imageMime: "image/png", imageName: "p.png" })
    );
    expect(await processCampaign(1, deps)).toBe("SENT");
    expect(gw.gatewaySendImage).toHaveBeenCalledWith(
      "6281234567890@c.us",
      { mimetype: "image/png", filename: "p.png", data: Buffer.from("PNG").toString("base64") },
      "Halo Budi",
      { userId: "u1" }
    );
    expect(gw.gatewaySendText).not.toHaveBeenCalled();
  });

  it("number not registered: gagal tanpa menambah kegagalan berturut-turut", async () => {
    gw.gatewayCheckNumber.mockResolvedValue({ supported: true, exists: false });
    expect(await processCampaign(1, deps)).toBe("NOT_REGISTERED");
    expect(gw.gatewaySendText).not.toHaveBeenCalled();
    expect(prismaMock.blastRecipient.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: expect.objectContaining({ status: "FAILED", error: "Nomor tidak terdaftar di WhatsApp" }),
    });
    for (const w of allWrites()) expect(w.data).not.toHaveProperty("consecutiveFailures");
    expect(campaignNextSendAt()).toEqual(new Date(NOW.getTime() + 30_000));
  });

  it("unsupported check falls back to sending to the phone", async () => {
    gw.gatewayCheckNumber.mockResolvedValue({ supported: false, exists: true });
    expect(await processCampaign(1, deps)).toBe("SENT");
    expect(gw.gatewaySendText).toHaveBeenCalledWith("6281234567890", "Halo Budi", { userId: "u1", lidFallback: false });
  });

  it("fifth consecutive failure auto-pauses", async () => {
    gw.gatewaySendText.mockResolvedValue({ success: false, error: "boom" });
    prismaMock.blastCampaign.update.mockResolvedValue({ ...campaign(), consecutiveFailures: 5 });
    expect(await processCampaign(1, deps)).toBe("AUTO_PAUSED_FAILURES");
    expect(prismaMock.blastCampaign.updateMany).toHaveBeenCalledWith({
      where: { id: 1, status: "RUNNING" },
      data: { status: "AUTO_PAUSED", pauseReason: "5 pesan berturut-turut gagal — cek koneksi WhatsApp" },
    });
    expect(prismaMock.blastRecipient.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: expect.objectContaining({ status: "FAILED", error: "boom" }),
    });
  });

  it("a single failure continues with the next contact", async () => {
    gw.gatewaySendText.mockResolvedValue({ success: false, error: "boom" });
    expect(await processCampaign(1, deps)).toBe("FAILED");
    expect(campaignNextSendAt()).toEqual(new Date(NOW.getTime() + 300_000));
  });

  it("pause during send keeps PAUSED: status writes are guarded and never set RUNNING", async () => {
    gw.gatewaySendText.mockResolvedValue({ success: false, error: "boom" });
    prismaMock.blastCampaign.update.mockResolvedValue({ ...campaign(), consecutiveFailures: 5 });
    await processCampaign(1, deps);
    for (const w of allWrites()) {
      expect(w.data?.status).not.toBe("RUNNING");
      if (w.data?.status) expect(w.where).toEqual({ id: 1, status: "RUNNING" });
    }
  });

  it("outside window defers to next window start", async () => {
    const late = { ...deps, now: () => new Date("2026-12-07T14:00:00Z") }; // 21:00 WIB
    expect(await processCampaign(1, late)).toBe("DEFERRED_WINDOW");
    expect(campaignNextSendAt()).toEqual(new Date("2026-12-08T01:00:00Z"));
    expect(gw.gatewaySendText).not.toHaveBeenCalled();
  });

  it("quota reached defers to tomorrow", async () => {
    prismaMock.blastRecipient.count.mockResolvedValue(50);
    expect(await processCampaign(1, deps)).toBe("DEFERRED_QUOTA");
    expect(campaignNextSendAt()).toEqual(new Date("2026-12-08T01:00:00Z"));
    expect(prismaMock.blastRecipient.count).toHaveBeenCalledWith({
      where: { status: "SENT", sentAt: { gte: new Date("2026-12-06T17:00:00Z") }, campaign: { userId: "u1" } },
    });
  });

  it("status check error defers 5 minutes without touching recipients", async () => {
    gw.gatewayGetStatus.mockRejectedValue(new Error("timeout"));
    expect(await processCampaign(1, deps)).toBe("DEFERRED_STATUS_UNKNOWN");
    expect(campaignNextSendAt()).toEqual(new Date(NOW.getTime() + 300_000));
    expect(prismaMock.blastRecipient.updateMany).not.toHaveBeenCalled();
  });

  it("unreachable/starting session defers instead of pausing", async () => {
    gw.gatewayGetStatus.mockResolvedValue({ isConnected: false, status: "DISCONNECTED" });
    expect(await processCampaign(1, deps)).toBe("DEFERRED_STATUS_UNKNOWN");
  });

  it("disconnected (logged out) auto-pauses", async () => {
    gw.gatewayGetStatus.mockResolvedValue({ isConnected: false, status: "SCAN_QR" });
    expect(await processCampaign(1, deps)).toBe("PAUSED_DISCONNECTED");
    expect(prismaMock.blastCampaign.updateMany).toHaveBeenCalledWith({
      where: { id: 1, status: "RUNNING" },
      data: expect.objectContaining({ status: "AUTO_PAUSED", pauseReason: expect.stringContaining("WhatsApp terputus") }),
    });
  });

  it("inactive account auto-pauses", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: false });
    expect(await processCampaign(1, deps)).toBe("PAUSED_INACTIVE");
  });

  it("account without profile auto-pauses", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    expect(await processCampaign(1, deps)).toBe("PAUSED_INACTIVE");
  });

  it("no pending completes", async () => {
    prismaMock.blastRecipient.findFirst.mockResolvedValue(null);
    expect(await processCampaign(1, deps)).toBe("COMPLETED");
    expect(prismaMock.blastCampaign.updateMany).toHaveBeenCalledWith({
      where: { id: 1, status: "RUNNING" },
      data: { status: "COMPLETED", finishedAt: NOW },
    });
  });

  it("campaign no longer RUNNING is skipped", async () => {
    prismaMock.blastCampaign.findUnique.mockResolvedValue(campaign({ status: "PAUSED" }));
    expect(await processCampaign(1, deps)).toBe("SKIPPED");
    expect(gw.gatewaySendText).not.toHaveBeenCalled();
  });

  it("recipient claimed by someone else is skipped", async () => {
    prismaMock.blastRecipient.updateMany.mockResolvedValue({ count: 0 });
    expect(await processCampaign(1, deps)).toBe("SKIPPED");
    expect(gw.gatewaySendText).not.toHaveBeenCalled();
  });

  it("claims the recipient as SENDING with the claim time", async () => {
    await processCampaign(1, deps);
    expect(prismaMock.blastRecipient.updateMany).toHaveBeenCalledWith({
      where: { id: 10, status: "PENDING" },
      data: { status: "SENDING", sentAt: NOW },
    });
  });

  it("duplicate wahaMessageId still records the message", async () => {
    prismaMock.message.create
      .mockRejectedValueOnce(Object.assign(new Error("Unique"), { code: "P2002" }))
      .mockResolvedValueOnce({});
    expect(await processCampaign(1, deps)).toBe("SENT");
    expect(prismaMock.message.create).toHaveBeenLastCalledWith({
      data: { contactId: 5, senderType: "ai", messageBody: "Halo Budi" },
    });
  });
});

describe("recoverStuckRecipients", () => {
  it("fails SENDING rows older than 5 minutes and adds them to the campaign failed_count in one statement", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ count: 2 }]);
    expect(await recoverStuckRecipients(deps)).toBe(2);
    const [strings, ...params] = prismaMock.$queryRaw.mock.calls[0];
    const sql = (strings as TemplateStringsArray).join("?");
    expect(sql).toContain("UPDATE blast_recipients");
    expect(sql).toContain("status = 'SENDING'");
    expect(sql).toContain("failed_count = c.failed_count + per.n");
    expect(params).toContainEqual(new Date(NOW.getTime() - 300_000));
  });
});

describe("runBlastTick", () => {
  it("recovers stuck recipients every tick, before claiming campaigns", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ count: 0 }]).mockResolvedValueOnce([]);
    await runBlastTick(deps);
    const sqls = prismaMock.$queryRaw.mock.calls.map((c) => (c[0] as TemplateStringsArray).join("?"));
    expect(sqls[0]).toContain("UPDATE blast_recipients");
    expect(sqls[1]).toContain("FOR UPDATE SKIP LOCKED");
  });

  it("keeps processing the next campaign when one throws", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ count: 0 }]).mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
    prismaMock.blastCampaign.findUnique
      .mockRejectedValueOnce(new Error("db hiccup"))
      .mockResolvedValueOnce(campaign({ id: 2 }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBlastTick(deps);
    expect(prismaMock.blastCampaign.findUnique).toHaveBeenCalledTimes(2);
    expect(gw.gatewaySendText).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("claimDueCampaigns", () => {
  it("uses a literal lease interval (Postgres has no make_interval(bigint)) and returns numeric ids", async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ id: BigInt(3) }]);
    expect(await claimDueCampaigns(NOW)).toEqual([3]);
    const sql = (prismaMock.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join("?");
    expect(sql).toContain("interval '10 minutes'");
    expect(sql).not.toContain("make_interval");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
  });
});
