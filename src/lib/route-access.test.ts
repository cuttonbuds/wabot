import { describe, it, expect } from "vitest";
import { getRouteRedirect, buildLoginNext, safeNextPath } from "./route-access";

const r = (pathname: string, isAuthenticated: boolean, admin = false) =>
  getRouteRedirect({ pathname, isAuthenticated, isAdmin: admin });

describe("getRouteRedirect", () => {
  it("API tidak pernah di-redirect", () => {
    expect(r("/api/contacts", false)).toBeNull();
    expect(r("/api/admin/users", true)).toBeNull();
  });
  it("belum login ke halaman → /login", () => expect(r("/inbox", false)).toBe("/login"));
  it("belum login di /login dan /auth/callback dibiarkan", () => {
    expect(r("/login", false)).toBeNull();
    expect(r("/auth/callback", false)).toBeNull();
  });
  it("sudah login di /login → dashboard sesuai role", () => {
    expect(r("/login", true)).toBe("/");
    expect(r("/login", true, true)).toBe("/admin");
  });
  it("admin di halaman user → /admin", () => {
    expect(r("/", true, true)).toBe("/admin");
    expect(r("/inbox", true, true)).toBe("/admin");
  });
  it("user di /admin → /", () => {
    expect(r("/admin", true)).toBe("/");
    expect(r("/admin/users", true)).toBe("/");
  });
  it("akses yang sah tidak di-redirect", () => {
    expect(r("/admin/users", true, true)).toBeNull();
    expect(r("/inbox", true)).toBeNull();
  });
  it("/administrator bukan rute admin", () => expect(r("/administrator", true)).toBeNull());
});

describe("buildLoginNext", () => {
  it("menyimpan halaman tujuan beserta query", () => {
    expect(buildLoginNext("/inbox", "?contact=7")).toBe("/inbox?contact=7");
    expect(buildLoginNext("/contacts", "")).toBe("/contacts");
  });
  it("beranda tidak perlu next", () => expect(buildLoginNext("/", "")).toBeNull());
});

describe("safeNextPath", () => {
  it("path internal dipakai", () => expect(safeNextPath("/inbox?contact=7")).toBe("/inbox?contact=7"));
  it("kosong / eksternal / protocol-relative jatuh ke beranda", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath("https://evil.com")).toBe("/");
    expect(safeNextPath("//evil.com")).toBe("/");
    expect(safeNextPath("/\\evil.com")).toBe("/");
  });
});
