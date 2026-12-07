import { describe, it, expect } from "vitest";
import { mergeRecipients, parseCsvText, parseManualInput, parseRecipientRows } from "./recipients-parse";

describe("parseRecipientRows", () => {
  it("mengenali header, mengabaikan baris kosong, memisahkan yang tidak valid", () => {
    const r = parseRecipientRows([["Nama", "No HP"], ["Budi", "0812-3456-7890"], ["", ""], ["Siti", "abc"]]);
    expect(r.valid).toEqual([
      { phone: "6281234567890", name: "Budi", contactId: null, source: "file" },
    ]);
    expect(r.invalid).toEqual([{ row: 4, raw: "abc", reason: expect.any(String) }]);
  });
  it("kolom nomor urut 'No' tidak dianggap kolom telepon", () => {
    const r = parseRecipientRows([
      ["No", "Nama", "No HP"],
      [1, "Budi", "081234567890"],
      [2, "Siti", "+62 812 3456 7891"],
    ]);
    expect(r.valid.map((v) => [v.phone, v.name])).toEqual([
      ["6281234567890", "Budi"],
      ["6281234567891", "Siti"],
    ]);
    expect(r.invalid).toEqual([]);
  });
  it("tanpa header: kolom tunggal dianggap nomor", () => {
    const r = parseRecipientRows([["08123456789"], ["628987654321"]]);
    expect(r.valid.map((v) => v.phone)).toEqual(["628123456789", "628987654321"]);
    expect(r.valid.every((v) => v.name === null)).toBe(true);
  });
  it("tanpa header: nama, nomor", () => {
    const r = parseRecipientRows([["Budi", "08123456789"]]);
    expect(r.valid).toEqual([{ phone: "628123456789", name: "Budi", contactId: null, source: "file" }]);
  });
  it("sel angka dari Excel diterima", () => {
    const r = parseRecipientRows([["nama", "nomor"], ["Budi", 81234567890]]);
    expect(r.valid[0].phone).toBe("6281234567890");
  });
});

describe("parseCsvText", () => {
  it("mendukung koma, titik koma, dan kutip ganda", () => {
    expect(parseCsvText('nama,nomor_hp\n"Budi, S.Pd",0812\n')).toEqual([
      ["nama", "nomor_hp"],
      ["Budi, S.Pd", "0812"],
    ]);
    expect(parseCsvText("nama;nomor\nSiti;0813")).toEqual([
      ["nama", "nomor"],
      ["Siti", "0813"],
    ]);
  });
});

describe("parseManualInput + mergeRecipients", () => {
  it("dedupe nomor dari format berbeda", () => {
    const m = parseManualInput("Budi, 0812345678901\n0812345678901\n+62 856 1234 5678");
    expect(mergeRecipients(m.valid)).toHaveLength(2);
    expect(m.valid[0]).toEqual({ phone: "62812345678901", name: "Budi", contactId: null, source: "manual" });
  });
  it("data CRM menang atas file/manual", () => {
    const merged = mergeRecipients(
      [{ phone: "628111111111", name: "Dari File", contactId: null, source: "file" }],
      [{ phone: "628111111111", name: "Dari CRM", contactId: 9, source: "crm" }]
    );
    expect(merged).toEqual([{ phone: "628111111111", name: "Dari CRM", contactId: 9, source: "crm" }]);
  });
});
