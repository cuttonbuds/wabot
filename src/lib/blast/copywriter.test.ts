import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { prismaMock, getPlatformSettings } = vi.hoisted(() => ({
  prismaMock: { knowledgeDocument: { findMany: vi.fn() } },
  getPlatformSettings: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings }));

import { generateBlastCopy } from "./copywriter";
import { BlastError } from "./types";

const req = { product: "Bimbel KTT diskon 20%", goal: "daftar", tone: "santai" as const, includeSpin: true };
const aiReply = (content: string) =>
  Response.json({ choices: [{ message: { content } }] });

describe("generateBlastCopy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getPlatformSettings.mockResolvedValue({
      aiProviderBaseUrl: "https://ai.example/v1/",
      aiApiKey: "sk-123456",
      aiModelName: "m",
      aiTemperature: 0.6,
    });
    prismaMock.knowledgeDocument.findMany.mockResolvedValue([
      { title: "Paket KTT", category: "Paket_Bimbel", content: "Harga 1 juta" },
    ]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tanpa API key → BlastError 400", async () => {
    getPlatformSettings.mockResolvedValue({ aiProviderBaseUrl: "x", aiApiKey: "", aiModelName: "m" });
    const err = await generateBlastCopy("u1", req).catch((e) => e);
    expect(err).toBeInstanceOf(BlastError);
    expect(err.status).toBe(400);
  });

  it("membuang pembungkus ``` dan memakai Knowledge Base di prompt", async () => {
    const fetchMock = vi.fn<(u: string, i?: RequestInit) => Promise<Response>>(async () =>
      aiReply("```\n{Halo|Hai} {{nama}}, promo!\n```")
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await generateBlastCopy("u1", req)).toEqual({ message: "{Halo|Hai} {{nama}}, promo!" });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://ai.example/v1/chat/completions");
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
    expect(JSON.stringify(body.messages)).toContain("Paket KTT");
    expect(prismaMock.knowledgeDocument.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" } })
    );
  });

  it("spin tidak valid dua kali → BlastError 502, fetch dipanggil 2×", async () => {
    const fetchMock = vi.fn(async () => aiReply("{Halo"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateBlastCopy("u1", req)).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("respons non-OK → BlastError 502", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 401 })));
    await expect(generateBlastCopy("u1", req)).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("401"),
    });
  });

  it("produk kosong → 400", async () => {
    await expect(generateBlastCopy("u1", { ...req, product: "  " })).rejects.toMatchObject({ status: 400 });
  });
});
