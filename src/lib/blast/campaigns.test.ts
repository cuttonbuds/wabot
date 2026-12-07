import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, tx, getWahaCapabilities } = vi.hoisted(() => {
  const tx = {
    contact: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
    blastCampaign: { create: vi.fn() },
    blastRecipient: { createMany: vi.fn() },
    $executeRaw: vi.fn(),
  };
  const prismaMock = {
    blastCampaign: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    blastRecipient: { count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    waSession: { findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { prismaMock, tx, getWahaCapabilities: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/blast/capabilities", () => ({ getWahaCapabilities }));

import {
  applyCampaignAction,
  buildCampaignCsv,
  createCampaign,
  deleteCampaign,
  validateCampaignInput,
  type CampaignInput,
} from "./campaigns";
import { BlastError } from "./types";

const baseInput = (over: Partial<CampaignInput> = {}): CampaignInput => ({
  title: "Promo Desember",
  message: "{Halo|Hai} {{nama}}, ada promo!",
  recipients: [{ phone: "081234567890", name: "Budi" }],
  delayMinSec: 300,
  delayMaxSec: 900,
  windowStart: "08:00",
  windowEnd: "20:00",
  dailyLimit: 50,
  image: null,
  ...over,
});

describe("validateCampaignInput", () => {
  it("menormalkan, menghapus duplikat, dan membuang nomor tidak valid", () => {
    const r = validateCampaignInput(
      baseInput({
        recipients: [
          { phone: "0812345678901", name: "A" },
          { phone: "+62812345678901", name: "B" },
          { phone: "abc" },
        ],
      })
    );
    expect(r).toEqual({ ok: true, recipients: [{ phone: "62812345678901", name: "A" }] });
  });
  it("menolak delay di bawah 1 menit", () => {
    expect(validateCampaignInput(baseInput({ delayMinSec: 30 }))).toMatchObject({ ok: false });
  });
  it("menolak delay min > max", () => {
    expect(validateCampaignInput(baseInput({ delayMinSec: 600, delayMaxSec: 300 }))).toMatchObject({
      ok: false,
    });
  });
  it("menolak jam kirim terbalik", () => {
    expect(
      validateCampaignInput(baseInput({ windowStart: "20:00", windowEnd: "08:00" }))
    ).toMatchObject({ ok: false });
  });
  it("menolak lebih dari 1.000 penerima", () => {
    const recipients = Array.from({ length: 1001 }, (_, i) => ({ phone: `0812${String(i).padStart(8, "0")}` }));
    expect(validateCampaignInput(baseInput({ recipients }))).toEqual({
      ok: false,
      error: expect.stringContaining("1.000"),
    });
  });
  it("menolak tanpa penerima valid", () => {
    expect(validateCampaignInput(baseInput({ recipients: [{ phone: "12" }] }))).toMatchObject({ ok: false });
  });
  it("menolak gambar > 5 MB dan MIME tidak diizinkan", () => {
    const big = { mimetype: "image/png", filename: "a.png", bytes: Buffer.alloc(5 * 1024 * 1024 + 1) };
    expect(validateCampaignInput(baseInput({ image: big }))).toMatchObject({ ok: false });
    const gif = { mimetype: "image/gif", filename: "a.gif", bytes: Buffer.alloc(10) };
    expect(validateCampaignInput(baseInput({ image: gif }))).toMatchObject({ ok: false });
  });
  it("menolak template tidak valid", () => {
    expect(validateCampaignInput(baseInput({ message: "{Halo" }))).toMatchObject({ ok: false });
  });
  it("menolak batas harian di luar 1–500", () => {
    expect(validateCampaignInput(baseInput({ dailyLimit: 0 }))).toMatchObject({ ok: false });
    expect(validateCampaignInput(baseInput({ dailyLimit: 501 }))).toMatchObject({ ok: false });
  });
});

describe("createCampaign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.blastCampaign.count.mockResolvedValue(0);
    prismaMock.waSession.findUnique.mockResolvedValue({ id: "usr_u1" });
    getWahaCapabilities.mockResolvedValue({ imageSupported: true, tier: "PLUS", engine: "WEBJS", reason: null });
    tx.contact.findMany.mockResolvedValue([]);
    tx.blastCampaign.create.mockResolvedValue({ id: 42 });
  });

  it("tanpa kontak lama bernama kosong: tidak ada UPDATE", async () => {
    await createCampaign("u1", baseInput());
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("menolak bila masih ada kampanye aktif (409) tanpa transaksi", async () => {
    prismaMock.blastCampaign.count.mockResolvedValue(1);
    const err = await createCampaign("u1", baseInput()).catch((e) => e);
    expect(err).toBeInstanceOf(BlastError);
    expect(err.status).toBe(409);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("menolak gambar bila WAHA bukan Plus (400)", async () => {
    getWahaCapabilities.mockResolvedValue({ imageSupported: false, tier: "CORE", engine: "NOWEB", reason: "Kirim gambar butuh WAHA Plus" });
    const image = { mimetype: "image/png", filename: "a.png", bytes: Buffer.from("x") };
    await expect(createCampaign("u1", baseInput({ image }))).rejects.toMatchObject({
      status: 400,
      message: "Kirim gambar butuh WAHA Plus",
    });
  });

  it("menolak bila sesi WhatsApp belum ada (400)", async () => {
    prismaMock.waSession.findUnique.mockResolvedValue(null);
    await expect(createCampaign("u1", baseInput())).rejects.toMatchObject({ status: 400 });
  });

  it("kontak lama: nama hanya diisi bila kosong, handlingStatus tidak disentuh", async () => {
    tx.contact.findMany
      .mockResolvedValueOnce([
        { id: 1, phoneNumber: "6281111111111", customerName: "Andi" },
        { id: 2, phoneNumber: "6282222222222", customerName: null },
      ])
      .mockResolvedValueOnce([
        { id: 1, phoneNumber: "6281111111111" },
        { id: 2, phoneNumber: "6282222222222" },
        { id: 3, phoneNumber: "6283333333333" },
      ]);
    const res = await createCampaign(
      "u1",
      baseInput({
        recipients: [
          { phone: "6281111111111", name: "Budi" },
          { phone: "6282222222222", name: "Budi" },
          { phone: "6283333333333", name: "Citra" },
        ],
      })
    );
    expect(res).toEqual({ id: 42 });
    // One batched statement (1000 per-row updates would blow the 30s transaction timeout).
    expect(tx.contact.update).not.toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...params] = tx.$executeRaw.mock.calls[0];
    const sql = (strings as TemplateStringsArray).join("?");
    expect(sql).toContain("SET customer_name = v.name");
    expect(sql).toContain("customer_name IS NULL OR c.customer_name = ''");
    expect(sql).not.toContain("handling_status");
    expect(params).toEqual(expect.arrayContaining([[2], ["Budi"], "u1"]));
    expect(tx.contact.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: "u1",
          phoneNumber: "6283333333333",
          customerName: "Citra",
          handlingStatus: "AI_HANDLED",
          leadStage: "NEW_LEAD",
        }),
      ],
      skipDuplicates: true,
    });
    expect(tx.blastRecipient.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ campaignId: 42, phone: "6281111111111", contactId: 1, position: 0 }),
        expect.objectContaining({ campaignId: 42, phone: "6282222222222", contactId: 2, position: 1 }),
        expect.objectContaining({ campaignId: 42, phone: "6283333333333", contactId: 3, position: 2 }),
      ],
    });
    expect(tx.blastCampaign.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: "u1", status: "RUNNING", totalCount: 3 }),
      select: { id: true },
    });
  });
});

describe("applyCampaignAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("resume dari AUTO_PAUSED mereset kegagalan dan alasan", async () => {
    prismaMock.blastCampaign.updateMany.mockResolvedValue({ count: 1 });
    await applyCampaignAction("u1", 7, "resume");
    expect(prismaMock.blastCampaign.updateMany).toHaveBeenCalledWith({
      where: { id: 7, userId: "u1", status: { in: ["PAUSED", "AUTO_PAUSED"] } },
      data: expect.objectContaining({
        status: "RUNNING",
        consecutiveFailures: 0,
        pauseReason: null,
        nextSendAt: expect.any(Date),
      }),
    });
  });
  it("pause hanya dari RUNNING", async () => {
    prismaMock.blastCampaign.updateMany.mockResolvedValue({ count: 1 });
    await applyCampaignAction("u1", 7, "pause");
    expect(prismaMock.blastCampaign.updateMany).toHaveBeenCalledWith({
      where: { id: 7, userId: "u1", status: { in: ["RUNNING"] } },
      data: { status: "PAUSED" },
    });
  });
  it("transisi tidak valid → 409", async () => {
    prismaMock.blastCampaign.updateMany.mockResolvedValue({ count: 0 });
    await expect(applyCampaignAction("u1", 7, "cancel")).rejects.toMatchObject({ status: 409 });
  });
});

describe("deleteCampaign", () => {
  const NOW = new Date("2026-12-07T05:00:00Z");

  it("only deletes finished campaigns whose finishedAt is more than 3 days old", async () => {
    prismaMock.blastCampaign.deleteMany.mockResolvedValue({ count: 1 });
    await deleteCampaign("u1", 7, NOW);
    expect(prismaMock.blastCampaign.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 7,
        userId: "u1",
        status: { in: ["COMPLETED", "CANCELLED"] },
        finishedAt: { lt: new Date("2026-12-04T05:00:00Z") },
      },
    });
  });

  it("refuses a campaign finished within 3 days with a message explaining why", async () => {
    prismaMock.blastCampaign.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.blastCampaign.findFirst.mockResolvedValue({
      status: "CANCELLED",
      finishedAt: new Date("2026-12-06T05:00:00Z"),
    });
    await expect(deleteCampaign("u1", 7, NOW)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("3 hari"),
    });
  });

  it("returns 404 for a campaign the user does not own", async () => {
    prismaMock.blastCampaign.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.blastCampaign.findFirst.mockResolvedValue(null);
    await expect(deleteCampaign("u1", 7, NOW)).rejects.toMatchObject({ status: 404 });
  });
});

describe("buildCampaignCsv", () => {
  it("meng-escape koma dan kutip, diawali BOM", () => {
    const csv = buildCampaignCsv([
      {
        phone: "628123",
        name: "Budi",
        status: "SENT",
        error: null,
        sentAt: new Date("2026-12-07T02:00:00Z"),
        renderedMessage: 'Halo, "promo"',
      },
    ]);
    expect(csv.startsWith("﻿nomor,nama,status,alasan,waktu,pesan\n")).toBe(true);
    expect(csv).toContain('"Halo, ""promo"""');
  });
});
