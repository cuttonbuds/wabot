import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { gatewaySendText, getPlatformSettings, prismaMock } = vi.hoisted(() => ({
  gatewaySendText: vi.fn(),
  getPlatformSettings: vi.fn(),
  prismaMock: { userProfile: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/gateway", () => ({ gatewaySendText }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings }));

import {
  shouldNotifyHandoff,
  validateNotifyPhone,
  buildInboxUrl,
  buildHandoffMessage,
  sendHandoffNotification,
  getHandoffNotifyPhone,
} from "./handoff-notify";

describe("shouldNotifyHandoff", () => {
  it("true hanya saat AI handoff dan status sebelumnya bukan takeover", () => {
    expect(shouldNotifyHandoff("AI_HANDLED", true)).toBe(true);
    expect(shouldNotifyHandoff("MANUAL_TAKEOVER", true)).toBe(false);
    expect(shouldNotifyHandoff("AI_HANDLED", false)).toBe(false);
    expect(shouldNotifyHandoff("AI_HANDLED", undefined)).toBe(false);
  });
});

describe("validateNotifyPhone", () => {
  it("menormalisasi nomor Indonesia", () => {
    expect(validateNotifyPhone("0812-3456-7890")).toEqual({ ok: true, phone: "6281234567890" });
    expect(validateNotifyPhone("+62 812 3456 7890")).toEqual({ ok: true, phone: "6281234567890" });
  });

  it("kosong / null mematikan notifikasi", () => {
    expect(validateNotifyPhone("")).toEqual({ ok: true, phone: null });
    expect(validateNotifyPhone("   ")).toEqual({ ok: true, phone: null });
    expect(validateNotifyPhone(null)).toEqual({ ok: true, phone: null });
  });

  it("input tidak valid ditolak", () => {
    expect(validateNotifyPhone("abc")).toEqual({
      ok: false,
      error: "Nomor WhatsApp tidak valid. Contoh: 081234567890",
    });
    expect(validateNotifyPhone(12345)).toMatchObject({ ok: false });
  });
});

describe("buildInboxUrl", () => {
  it("menyusun link dan membuang slash akhir", () => {
    expect(buildInboxUrl("https://app.id/", 42)).toBe("https://app.id/inbox?contact=42");
    expect(buildInboxUrl(null, 42)).toBeNull();
  });
});

describe("buildHandoffMessage", () => {
  const base = {
    customerName: "Budi",
    phoneNumber: "6281234567890",
    whatsappLid: null,
    reason: "Komplain",
    lastMessage: "saya mau bicara dengan admin",
    inboxUrl: "https://app.id/inbox?contact=7",
  };

  it("format lengkap", () => {
    expect(buildHandoffMessage(base)).toBe(
      "🔔 *Customer minta bicara dengan CS*\n" +
        "Nama: Budi (+6281234567890)\n" +
        "Alasan: Komplain\n" +
        'Pesan terakhir: "saya mau bicara dengan admin"\n' +
        "Balas di: https://app.id/inbox?contact=7",
    );
  });

  it("kontak LID: tanpa nomor; tanpa link: baris Balas dihapus; alasan kosong", () => {
    const msg = buildHandoffMessage({
      ...base,
      customerName: null,
      phoneNumber: "1234",
      whatsappLid: "1234",
      reason: null,
      inboxUrl: null,
    });
    expect(msg).toContain("Nama: Customer\n");
    expect(msg).toContain("Alasan: Tidak disebutkan");
    expect(msg).not.toContain("Balas di");
    expect(msg).not.toContain("1234");
  });

  it("pesan panjang dipotong 200 karakter + …", () => {
    const msg = buildHandoffMessage({ ...base, lastMessage: "a".repeat(500) });
    expect(msg).toContain(`"${"a".repeat(200)}…"`);
  });
});

describe("sendHandoffNotification", () => {
  const args = {
    userId: "u1",
    sessionId: "s1",
    notifyPhone: "6281111",
    contactId: 7,
    customerName: "Budi",
    phoneNumber: "6281234567890",
    whatsappLid: null,
    reason: "Komplain",
    lastMessage: "halo",
  };
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    getPlatformSettings.mockResolvedValue({ webhookBaseUrl: "http://internal:3000" });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("mengirim via sesi user dengan link dari APP_URL", async () => {
    process.env.APP_URL = "https://app.id/";
    gatewaySendText.mockResolvedValue({ success: true });
    await expect(sendHandoffNotification(args)).resolves.toBe(true);
    expect(gatewaySendText).toHaveBeenCalledWith(
      "6281111",
      expect.stringContaining("Balas di: https://app.id/inbox?contact=7"),
      { userId: "u1", sessionId: "s1" },
    );
  });

  it("tanpa APP_URL memakai webhook base URL", async () => {
    gatewaySendText.mockResolvedValue({ success: true });
    await sendHandoffNotification(args);
    expect(gatewaySendText.mock.calls[0][1]).toContain("http://internal:3000/inbox?contact=7");
  });

  it("gateway melempar error -> false, tidak melempar", async () => {
    gatewaySendText.mockRejectedValue(new Error("down"));
    await expect(sendHandoffNotification(args)).resolves.toBe(false);
  });

  it("gateway mengembalikan success:false -> false", async () => {
    gatewaySendText.mockResolvedValue({ success: false, error: "x" });
    await expect(sendHandoffNotification(args)).resolves.toBe(false);
  });
});

describe("getHandoffNotifyPhone", () => {
  it("mengembalikan nomor tersimpan", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue({ handoffNotifyPhone: "6281111" });
    await expect(getHandoffNotifyPhone("u1")).resolves.toBe("6281111");
    expect(prismaMock.userProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: "u1" },
      select: { handoffNotifyPhone: true },
    });
  });

  it("kolom belum dimigrasi (P2022) -> null, tidak melempar", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    prismaMock.userProfile.findUnique.mockRejectedValue(
      Object.assign(new Error("column does not exist"), { code: "P2022" }),
    );
    await expect(getHandoffNotifyPhone("u1")).resolves.toBeNull();
  });

  it("profil tidak ada -> null", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    await expect(getHandoffNotifyPhone("u1")).resolves.toBeNull();
  });
});
