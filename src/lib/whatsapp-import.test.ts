import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, wahaMock } = vi.hoisted(() => ({
  prismaMock: {
    contact: {
      findMany: vi.fn(async (): Promise<any[]> => []),
      update: vi.fn(async () => ({})),
      createMany: vi.fn(async (args: any) => ({ count: args.data.length })),
    },
  },
  wahaMock: {
    getWahaChats: vi.fn(),
    getWahaLidMappings: vi.fn(async (): Promise<any[] | null> => []),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/waha", () => wahaMock);

import { importWhatsAppChats, WhatsAppImportError } from "./whatsapp-import";

const ts = 1767225600; // 2026-01-01T00:00:00Z

function chatsPages(...pages: any[][]) {
  for (const page of pages) wahaMock.getWahaChats.mockResolvedValueOnce({ ok: true, chats: page });
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.contact.findMany.mockReset();
  wahaMock.getWahaChats.mockReset();
  wahaMock.getWahaLidMappings.mockReset();
  prismaMock.contact.findMany.mockResolvedValue([]);
  wahaMock.getWahaLidMappings.mockResolvedValue([]);
});

describe("importWhatsAppChats", () => {
  it("hanya chat pribadi: grup, channel, status dilewati", async () => {
    chatsPages([
      { id: "62812000111@c.us", name: "Budi Santoso", lastMessage: { timestamp: ts } },
      { id: "1203@g.us", name: "Grup" },
      { id: "999@newsletter", name: "Channel" },
      { id: "status@broadcast" },
    ]);
    const res = await importWhatsAppChats("u1", "s1");
    expect(res).toMatchObject({ scanned: 4, created: 1, updated: 0, skipped: 0, truncated: false });
    const args = (prismaMock.contact.createMany.mock.calls[0] as any)[0];
    expect(args.skipDuplicates).toBe(true);
    expect(args.data).toEqual([
      expect.objectContaining({
        userId: "u1",
        phoneNumber: "62812000111",
        whatsappLid: null,
        customerName: "Budi Santoso",
        leadStatus: "Cold",
        leadStage: "NEW_LEAD",
        handlingStatus: "AI_HANDLED",
        lastInteractionAt: new Date(ts * 1000),
      }),
    ]);
  });

  it("chat @lid dipetakan ke nomor HP lewat /lids; yang tak terpetakan disimpan sebagai LID", async () => {
    chatsPages([
      { id: "111@lid", name: "Ani" },
      { id: "222@lid", name: "" },
    ]);
    wahaMock.getWahaLidMappings.mockResolvedValueOnce([{ lid: "111@lid", pn: "62812000222@c.us" }]);
    const res = await importWhatsAppChats("u1", "s1");
    expect(res.unresolvedLids).toBe(1);
    const data = (prismaMock.contact.createMany.mock.calls[0] as any)[0].data;
    expect(data).toEqual([
      expect.objectContaining({ phoneNumber: "62812000222", whatsappLid: "111", customerName: "Ani" }),
      expect.objectContaining({ phoneNumber: "222", whatsappLid: "222", customerName: "Pelanggan (WA LID: 222)" }),
    ]);
  });

  it("orang yang sama via @c.us dan @lid hanya dibuat sekali", async () => {
    chatsPages([
      { id: "62812000333@c.us", name: "" },
      { id: "333@lid", name: "Citra" },
    ]);
    wahaMock.getWahaLidMappings.mockResolvedValueOnce([{ lid: "333@lid", pn: "62812000333@c.us" }]);
    await importWhatsAppChats("u1", "s1");
    const data = (prismaMock.contact.createMany.mock.calls[0] as any)[0].data;
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ phoneNumber: "62812000333", whatsappLid: "333", customerName: "Citra" });
  });

  it("kontak lama: hanya nama placeholder & LID kosong yang diisi, status lead tidak diubah", async () => {
    chatsPages([
      { id: "62812000444@c.us", name: "Dewi" },
      { id: "62812000555@c.us", name: "Eko" },
      { id: "62812000666@c.us", name: "Fajar" },
    ]);
    prismaMock.contact.findMany.mockResolvedValueOnce([
      { id: 1, phoneNumber: "62812000444", whatsappLid: null, customerName: "Siswa (+62812000444)" },
      { id: 2, phoneNumber: "62812000555", whatsappLid: null, customerName: "Nama Asli" },
    ]);
    const res = await importWhatsAppChats("u1", "s1");
    expect(res).toMatchObject({ created: 1, updated: 1, skipped: 1 });
    expect(prismaMock.contact.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.contact.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { customerName: "Dewi" },
    });
  });

  it("kontak lama yang hanya punya LID dicocokkan lewat whatsappLid", async () => {
    chatsPages([{ id: "777@lid", name: "Gita" }]);
    prismaMock.contact.findMany.mockResolvedValueOnce([
      { id: 9, phoneNumber: "777", whatsappLid: "777", customerName: "Gita" },
    ]);
    const res = await importWhatsAppChats("u1", "s1");
    expect(res).toMatchObject({ created: 0, skipped: 1 });
    expect(prismaMock.contact.createMany).not.toHaveBeenCalled();
  });

  it("membaca semua halaman sampai halaman tidak penuh, dibatasi maxChats", async () => {
    const page = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `62800${start + i}@c.us`, name: "" }));
    chatsPages(page(0, 100), page(100, 100), page(200, 100));
    const res = await importWhatsAppChats("u1", "s1", { maxChats: 250 });
    expect(res.scanned).toBe(250);
    expect(res.truncated).toBe(true);
    expect(wahaMock.getWahaChats).toHaveBeenCalledTimes(3);
    expect(wahaMock.getWahaChats).toHaveBeenNthCalledWith(3, "s1", { limit: 100, offset: 200 });
  });

  it("halaman terakhir tidak penuh -> berhenti, tidak terpotong", async () => {
    chatsPages([{ id: "62812000900@c.us", name: "" }]);
    const res = await importWhatsAppChats("u1", "s1");
    expect(res.truncated).toBe(false);
    expect(wahaMock.getWahaChats).toHaveBeenCalledTimes(1);
  });

  it("store NOWEB mati -> WhatsAppImportError dengan petunjuk", async () => {
    wahaMock.getWahaChats.mockResolvedValue({ ok: false, status: 400, error: "store disabled" });
    await expect(importWhatsAppChats("u1", "s1")).rejects.toBeInstanceOf(WhatsAppImportError);
    await expect(importWhatsAppChats("u1", "s1")).rejects.toThrow(/store/i);
  });
});
