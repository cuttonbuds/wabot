import { describe, it, expect } from "vitest";
import { previewVariants, renderTemplate, validateTemplate } from "./spintax";

const first = () => 0; // selalu pilih opsi pertama
const last = () => 0.9999;

describe("renderTemplate", () => {
  it("mengisi {{nama}} dan memilih opsi spin", () => {
    expect(renderTemplate("{Halo|Hai} {{nama}}!", { nama: "Budi" }, first)).toBe("Halo Budi!");
    expect(renderTemplate("{Halo|Hai} {{nama}}!", { nama: "Budi" }, last)).toBe("Hai Budi!");
  });
  it("memakai fallback Kak bila nama kosong", () => {
    expect(renderTemplate("{Halo|Hai} {{nama}}", { nama: null }, first)).toBe("Halo Kak");
    expect(renderTemplate("Hai {{nama}}", { nama: "   " }, first)).toBe("Hai Kak");
  });
  it("mendukung spin bersarang", () => {
    expect(renderTemplate("{a {x|y}|b}", {}, first)).toBe("a x");
    expect(renderTemplate("{a {x|y}|b}", {}, last)).toBe("b");
  });
  it("name with braces: kurung dan | dibuang dari nilai variabel", () => {
    expect(renderTemplate("Hi {{nama}}", { nama: "A{b|c}" }, first)).toBe("Hi Abc");
  });
  it("opsi kosong diperbolehkan", () => {
    expect(renderTemplate("{Promo|}", {}, last)).toBe("");
  });
});

describe("validateTemplate", () => {
  it("menolak kurung tidak seimbang", () => {
    expect(validateTemplate("{Halo|Hai")).toEqual({ ok: false, error: expect.stringContaining("kurung") });
    expect(validateTemplate("Halo }")).toMatchObject({ ok: false });
  });
  it("menolak variabel tidak dikenal", () => {
    expect(validateTemplate("Halo {{alamat}}")).toEqual({
      ok: false,
      error: expect.stringContaining("{{alamat}}"),
    });
  });
  it("menolak pesan kosong", () => {
    expect(validateTemplate("   ")).toMatchObject({ ok: false });
  });
  it("menerima template valid", () => {
    expect(validateTemplate("{Halo|Hai} {{nama}}")).toEqual({ ok: true });
  });
});

describe("previewVariants", () => {
  it("menghasilkan sejumlah varian dengan nama contoh", () => {
    expect(previewVariants("{a|b}", 3, first)).toEqual(["a", "a", "a"]);
    expect(previewVariants("Hai {{nama}}", 1, first)).toEqual(["Hai Budi"]);
  });
});
