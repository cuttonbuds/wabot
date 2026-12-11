import { describe, expect, it } from "vitest";
import { isPlaceholderContactName, placeholderContactName } from "./contact-placeholder";

describe("contact placeholder names", () => {
  it("names unknown contacts neutrally", () => {
    expect(placeholderContactName("62812000444")).toBe("Pelanggan (+62812000444)");
    expect(placeholderContactName(null, "1234567890")).toBe("Pelanggan (WA LID: 567890)");
  });

  it("recognizes new and legacy placeholders, not real names", () => {
    expect(isPlaceholderContactName("Pelanggan (+628)")).toBe(true);
    expect(isPlaceholderContactName("Pelanggan (WA LID: 123)")).toBe(true);
    expect(isPlaceholderContactName("Siswa (+628)")).toBe(true);
    expect(isPlaceholderContactName("Siswa (WA LID: 123)")).toBe(true);
    expect(isPlaceholderContactName(null)).toBe(true);
    expect(isPlaceholderContactName("Budi")).toBe(false);
  });
});
