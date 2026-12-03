import { describe, it, expect } from "vitest";
import { getRouteRedirect } from "./route-access";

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
