import { describe, it, expect } from "vitest";
import { isAdmin, checkUserAccess } from "./roles";

describe("isAdmin", () => {
  it("true hanya bila app_metadata.role === 'admin'", () => {
    expect(isAdmin({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isAdmin({ app_metadata: {} })).toBe(false);
    expect(isAdmin({ app_metadata: { role: "Admin" } })).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });
});

describe("checkUserAccess", () => {
  it("admin menang atas profil", () =>
    expect(checkUserAccess({ app_metadata: { role: "admin" } }, null)).toBe("admin"));
  it("profil nonaktif -> inactive", () =>
    expect(checkUserAccess({ app_metadata: {} }, { isActive: false })).toBe("inactive"));
  it("profil belum ada -> inactive (bukan tenant; mis. sign-up terbuka)", () =>
    expect(checkUserAccess({ app_metadata: {} }, null)).toBe("inactive"));
  it("profil aktif -> ok", () =>
    expect(checkUserAccess({ app_metadata: {} }, { isActive: true })).toBe("ok"));
});
