import { describe, expect, it } from "vitest";
import { buildPromoteUpdate, decideAdminAction, parseArgs, promoteSessionWarning } from "./create-admin";

const LC = "2dddb6d7-eb94-4056-9fe3-e13dca2f4e71";

describe("parseArgs", () => {
  it("reads --email and --password", () => {
    expect(parseArgs(["--email", "a@b.com", "--password", "secret123"])).toEqual({
      email: "a@b.com",
      password: "secret123",
    });
  });
  it("returns undefined for missing values", () => {
    expect(parseArgs(["--email"])).toEqual({ email: undefined, password: undefined });
  });
});

describe("decideAdminAction", () => {
  it("creates when the email does not exist", () => {
    expect(decideAdminAction({ existing: null, password: "longenough" })).toEqual({ action: "create" });
  });
  it("requires a password of 8+ chars when creating", () => {
    expect(decideAdminAction({ existing: null, password: undefined }).action).toBe("reject");
    expect(decideAdminAction({ existing: null, password: "short" }).action).toBe("reject");
  });
  it("promotes an existing non-admin user", () => {
    expect(
      decideAdminAction({ existing: { id: "u2", app_metadata: {} }, password: undefined }),
    ).toEqual({ action: "promote", userId: "u2" });
  });
  it("is a no-op for an existing admin", () => {
    expect(
      decideAdminAction({ existing: { id: "a1", app_metadata: { role: "admin" } }, password: undefined }),
    ).toEqual({ action: "already-admin" });
  });
  it("rejects promoting the Lampung Cerdas account", () => {
    const d = decideAdminAction({ existing: { id: LC, app_metadata: {} }, password: "longenough" });
    expect(d.action).toBe("reject");
  });
});

describe("buildPromoteUpdate", () => {
  it("sets admin role, keeps other metadata and clears any ban", () => {
    expect(buildPromoteUpdate({ id: "u2", app_metadata: { foo: 1 } })).toEqual({
      app_metadata: { foo: 1, role: "admin" },
      ban_duration: "none",
    });
  });
});

describe("promoteSessionWarning", () => {
  it("warns when the promoted user still has a WhatsApp session", () => {
    const w = promoteSessionWarning({ id: "usr_abc" });
    expect(w).toContain("usr_abc");
    expect(w).toMatch(/WAHA/);
    expect(w).toMatch(/hapus/i);
  });
  it("returns null without a session", () => {
    expect(promoteSessionWarning(null)).toBeNull();
  });
});
