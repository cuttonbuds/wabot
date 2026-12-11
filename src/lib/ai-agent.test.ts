import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findConfig = vi.fn();
const findDocs = vi.fn();
const findProfile = vi.fn();
const getSettings = vi.fn();

vi.mock("./prisma", () => ({
  prisma: {
    aiConfiguration: { findUnique: (...a: unknown[]) => findConfig(...a) },
    knowledgeDocument: { findMany: (...a: unknown[]) => findDocs(...a) },
    userProfile: { findUnique: (...a: unknown[]) => findProfile(...a) },
  },
}));
vi.mock("./platform-settings", () => ({ getPlatformSettings: () => getSettings() }));

import {
  generateHeuristicStructuredFallback,
  processCustomerMessageWithAi,
  resolveProgramInfo,
} from "./ai-agent";

const OLD_PROGRAM = /KTT|kuliah tanpa tes|kuliah-tanpa-tes/i;
const OLD_BRAND = /Lampung Cerdas|Kak Cerdas|Sobat Cerdas|lampungcerdas\.com/i;

const SNBT_DOC = {
  title: "Program SNBT Plus Lampung Cerdas",
  category: "Paket_Bimbel",
  content: "Pendampingan UTBK 6 bulan.",
};
const SYSTEM_PROMPT = "Kamu Kak Cerdas. Daftar di https://lampungcerdas.com/program/snbt-plus.";

const contact = { id: 1, phoneNumber: "628123", userId: "u1" };

describe("resolveProgramInfo", () => {
  it("takes the package document title and the program link from the system prompt", () => {
    expect(resolveProgramInfo(SYSTEM_PROMPT, [SNBT_DOC], "Lampung Cerdas")).toEqual({
      name: "Program SNBT Plus Lampung Cerdas",
      link: "https://lampungcerdas.com/program/snbt-plus",
      business: "Lampung Cerdas",
    });
  });

  it("finds a link inside a knowledge document", () => {
    const doc = { ...SNBT_DOC, content: "Link: https://lampungcerdas.com/program/snbt-plus?ref=x, ok" };
    expect(resolveProgramInfo("", [doc]).link).toBe("https://lampungcerdas.com/program/snbt-plus?ref=x");
  });

  it("falls back to the tenant's business name and no link", () => {
    expect(resolveProgramInfo(null, [], "Toko Maju Jaya")).toEqual({
      name: "program Toko Maju Jaya",
      link: null,
      business: "Toko Maju Jaya",
    });
  });

  it("falls back to neutral wording without a business name", () => {
    expect(resolveProgramInfo(null, [], "  ")).toEqual({ name: "program kami", link: null, business: null });
  });

  it("prefers a registration link over other links", () => {
    const prompt = "Web https://toko.example/ dan daftar di https://toko.example/daftar/kelas-a.";
    expect(resolveProgramInfo(prompt, []).link).toBe("https://toko.example/daftar/kelas-a");
  });
});

describe("generateHeuristicStructuredFallback", () => {
  const program = resolveProgramInfo(SYSTEM_PROMPT, [SNBT_DOC]);
  const messages = [
    "halo kak",
    "sudah transfer kak",
    "minta link daftar",
    "berapa biayanya?",
    "ada beasiswa?",
    "mau tanya snbp dan nilai rapor",
    "kuliah tanpa tes masih ada?",
    "nama saya Budi dari SMAN 2",
    "mau ngomong sama cs",
  ];

  it.each(messages)("never offers the old program (%s)", (text) => {
    const r = generateHeuristicStructuredFallback(text, contact, [SNBT_DOC], [], program);
    expect(r.replyMessage).not.toMatch(OLD_PROGRAM);
    expect(r.structuredOutput.primary_problem ?? "").not.toMatch(OLD_PROGRAM);
  });

  it.each(messages)("names the tenant's business, never Lampung Cerdas (%s)", (text) => {
    const own = resolveProgramInfo(null, [], "Toko Maju Jaya");
    const r = generateHeuristicStructuredFallback(text, contact, [], [], own);
    expect(r.replyMessage).not.toMatch(OLD_BRAND);
    expect(r.replyMessage).not.toMatch(/https?:\/\//);
  });

  it.each(messages)("uses neutral wording without a business name (%s)", (text) => {
    const r = generateHeuristicStructuredFallback(text, contact, [], []);
    expect(r.replyMessage).not.toMatch(OLD_BRAND);
    expect(r.replyMessage).not.toMatch(/\bdi\s*[.,!?]|\bbersama\s*[.,!?]|Kak undefined|Kak null/);
  });

  it.each(messages)("uses no education wording (%s)", (text) => {
    const own = resolveProgramInfo(null, [], "Toko Maju Jaya");
    const r = generateHeuristicStructuredFallback(text, contact, [], [], own);
    expect(r.replyMessage).not.toMatch(/\b(siswa|kampus|jurusan|bimbingan|PTN|lolos|sekolah|pembinaan|batch)\b/i);
  });

  it("welcomes the customer to the tenant's business", () => {
    const own = resolveProgramInfo(null, [], "Toko Maju Jaya");
    const r = generateHeuristicStructuredFallback("halo kak", contact, [], [], own);
    expect(r.replyMessage).toContain("Selamat datang di Toko Maju Jaya");
  });

  it("names the configured program and its link", () => {
    const r = generateHeuristicStructuredFallback("berapa biayanya?", contact, [SNBT_DOC], [], program);
    expect(r.replyMessage).toContain("Program SNBT Plus Lampung Cerdas");
    expect(r.replyMessage).toContain("https://lampungcerdas.com/program/snbt-plus");
  });
});

describe("processCustomerMessageWithAi prompt", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    findConfig.mockResolvedValue({ systemPrompt: SYSTEM_PROMPT });
    findDocs.mockResolvedValue([SNBT_DOC]);
    findProfile.mockResolvedValue({ businessName: "Lampung Cerdas" });
    getSettings.mockResolvedValue({
      aiApiKey: "test-key-123456",
      aiProviderBaseUrl: "https://llm.test/v1",
      aiModelName: "m",
      aiTemperature: 0.5,
      aiMaxTokens: 100,
      defaultSystemPrompt: "",
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("sends only the user's program and knowledge, with no hardcoded old program", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ customer_message: "ok" }) } }] }),
        { status: 200 }
      )
    );

    const r = await processCustomerMessageWithAi("info program dong", contact, []);
    expect(r.replyMessage).toBe("ok");

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const systemContent: string = body.messages[0].content;
    expect(systemContent).not.toMatch(OLD_PROGRAM);
    expect(systemContent).toContain("Program SNBT Plus Lampung Cerdas");
    expect(systemContent).toContain("https://lampungcerdas.com/program/snbt-plus");
  });

  it("tells the model which business it speaks for, from the tenant's profile", async () => {
    findConfig.mockResolvedValue({ systemPrompt: "Kamu CS yang ramah." });
    findDocs.mockResolvedValue([]);
    findProfile.mockResolvedValue({ businessName: "Toko Maju Jaya" });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ customer_message: "ok" }) } }] }),
        { status: 200 }
      )
    );

    await processCustomerMessageWithAi("halo", contact, [{ senderType: "ai", messageBody: "hai" }]);
    const systemContent: string = JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content;
    expect(systemContent).toContain("Toko Maju Jaya");
    expect(systemContent).not.toMatch(OLD_BRAND);
    expect(findProfile).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1" } }));
  });

  it("uses the program-aware fallback when the LLM answers with an error", async () => {
    fetchMock.mockResolvedValue(new Response("quota exceeded", { status: 429 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const r = await processCustomerMessageWithAi("halo", contact, []);
    expect(r.replyMessage).toContain("Program SNBT Plus Lampung Cerdas");
    expect(r.replyMessage).not.toMatch(OLD_PROGRAM);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("LLM HTTP 429"));
    warn.mockRestore();
  });
});
