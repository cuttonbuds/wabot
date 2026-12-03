import { describe, it, expect } from "vitest";
import { isMissingTableError } from "./db-errors";

describe("isMissingTableError", () => {
  it("Prisma P2021 -> true", () => {
    expect(isMissingTableError({ code: "P2021", message: "The table does not exist" })).toBe(true);
  });
  it("pesan Postgres 'relation ... does not exist' -> true", () => {
    expect(isMissingTableError(new Error('relation "platform_settings" does not exist'))).toBe(true);
    expect(isMissingTableError(new Error('ERROR: relation "public.user_profiles" does not exist'))).toBe(true);
  });
  it("error lain -> false", () => {
    expect(isMissingTableError({ code: "P2002" })).toBe(false);
    expect(isMissingTableError(new Error("connection refused"))).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
    expect(isMissingTableError("x")).toBe(false);
  });
});
