import { describe, it, expect } from "vitest";
import { normalizePhoneNumber } from "./phone";

describe("normalizePhoneNumber", () => {
  it("mengubah format lokal 08xx dengan pemisah menjadi 62xx", () => {
    expect(normalizePhoneNumber("0812-3456-7890")).toBe("6281234567890");
  });
  it("membersihkan +62 dan spasi", () => {
    expect(normalizePhoneNumber("+62 812 3456 7890")).toBe("6281234567890");
  });
  it("menambahkan 62 untuk nomor diawali 8", () => {
    expect(normalizePhoneNumber("81234567890")).toBe("6281234567890");
  });
  it("menolak nomor terlalu pendek atau kosong", () => {
    expect(normalizePhoneNumber("123")).toBeNull();
    expect(normalizePhoneNumber("")).toBeNull();
    expect(normalizePhoneNumber(null)).toBeNull();
  });
  it("menerima angka (sel Excel)", () => {
    expect(normalizePhoneNumber(81234567890)).toBe("6281234567890");
  });
});
