import { describe, expect, it, vi } from "vitest";

vi.mock("./prisma", () => ({ prisma: {} }));
vi.mock("./platform-settings", () => ({ getPlatformSettings: vi.fn() }));

import { buildFollowUpMessage, cleanBusinessName } from "./followup-message";

const OLD_BRAND = /Lampung Cerdas|Kak Cerdas|Sobat Cerdas/i;
const EDUCATION = /\b(siswa|kampus|jurusan|bimbingan|bimbel|PTN|lolos|sekolah|persiapan)\b/i;

const rules = [
  { ruleName: "custom", targetLeadStatus: "Cold", aiPromptInstruction: "Ada info jadwal terbaru." },
  { ruleName: "hot", targetLeadStatus: "Hot", aiPromptInstruction: "" },
  { ruleName: "payment", targetLeadStatus: "Pending_Payment", aiPromptInstruction: null },
  { ruleName: "default", targetLeadStatus: "Cold", aiPromptInstruction: "" },
];

const target = { customerName: "Budi", targetCampusMajor: "paket katering 100 porsi", schoolOrigin: "SMAN 1" };

describe("buildFollowUpMessage", () => {
  it.each(rules)("names the tenant's business ($ruleName)", (rule) => {
    const text = buildFollowUpMessage(rule, target, "Toko Maju Jaya");
    expect(text).toContain("Toko Maju Jaya");
    expect(text).toContain("Halo Kak Budi!");
    expect(text).not.toMatch(OLD_BRAND);
  });

  it.each(rules)("uses neutral wording without a business name ($ruleName)", (rule) => {
    for (const name of [null, undefined, "", "   "]) {
      const text = buildFollowUpMessage(rule, target, name);
      expect(text).not.toMatch(OLD_BRAND);
      expect(text).not.toMatch(/ di \s*[.,!?]/);
      expect(text).toContain("kami");
    }
  });

  it.each(rules)("uses no education wording ($ruleName)", (rule) => {
    for (const t of [target, { customerName: null }]) {
      expect(buildFollowUpMessage(rule, t, "Toko Maju Jaya")).not.toMatch(EDUCATION);
      expect(buildFollowUpMessage(rule, t, null)).not.toMatch(EDUCATION);
    }
  });

  it("mentions the contact's saved need", () => {
    expect(buildFollowUpMessage(rules[3], target, "Toko Maju Jaya")).toContain("paket katering 100 porsi");
  });

  it("keeps the custom instruction", () => {
    const text = buildFollowUpMessage(rules[0], target, "Toko Maju Jaya");
    expect(text).toContain("Ada info jadwal terbaru.");
  });

  it("greets without a name when the contact has none", () => {
    const text = buildFollowUpMessage(rules[3], { customerName: null }, "Toko Maju Jaya");
    expect(text.startsWith("Halo Kak! ✨")).toBe(true);
  });

  it("never names Lampung Cerdas for another tenant", () => {
    for (const rule of rules) {
      for (const leadStage of [null, "HOT_LEAD", "OFFER", "PAYMENT_PENDING"]) {
        const text = buildFollowUpMessage(rule, { ...target, leadStage }, "Klinik Sehat");
        expect(text).not.toMatch(OLD_BRAND);
        expect(text).toContain("Klinik Sehat");
      }
    }
  });
});

describe("cleanBusinessName", () => {
  it("trims and treats blank as missing", () => {
    expect(cleanBusinessName("  Toko A ")).toBe("Toko A");
    expect(cleanBusinessName("  ")).toBeNull();
    expect(cleanBusinessName(null)).toBeNull();
  });
});
