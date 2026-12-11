import { describe, it, expect } from "vitest";
import { parseContactParam } from "./inbox-deep-link";

describe("parseContactParam", () => {
  it("membaca id kontak dari query string", () => {
    expect(parseContactParam("?contact=42")).toBe(42);
    expect(parseContactParam("?foo=1&contact=7")).toBe(7);
  });

  it("id tidak valid diabaikan", () => {
    expect(parseContactParam("")).toBeNull();
    expect(parseContactParam("?contact=abc")).toBeNull();
    expect(parseContactParam("?contact=0")).toBeNull();
    expect(parseContactParam("?contact=-3")).toBeNull();
    expect(parseContactParam("?contact=4.5")).toBeNull();
    expect(parseContactParam("?contact=12abc")).toBeNull();
  });
});
