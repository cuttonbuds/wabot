import { describe, it, expect } from "vitest";
import {
  estimateFinish,
  isWithinWindow,
  nextWindowStart,
  parseHHMM,
  randomDelaySec,
  startOfWibDay,
} from "./schedule";

const at = (iso: string) => new Date(iso);

describe("parseHHMM", () => {
  it("parses valid and rejects invalid", () => {
    expect(parseHHMM("08:30")).toBe(510);
    expect(parseHHMM("24:00")).toBeNull();
    expect(parseHHMM("8:3")).toBeNull();
  });
});

describe("isWithinWindow (WIB = UTC+7)", () => {
  it("09:00 WIB di dalam 08–20", () => {
    expect(isWithinWindow(at("2026-12-07T02:00:00Z"), "08:00", "20:00")).toBe(true);
  });
  it("20:30 WIB di luar 08–20", () => {
    expect(isWithinWindow(at("2026-12-07T13:30:00Z"), "08:00", "20:00")).toBe(false);
  });
});

describe("nextWindowStart", () => {
  it("22:00 WIB → besok 08:00 WIB", () => {
    expect(nextWindowStart(at("2026-12-07T15:00:00Z"), "08:00", "20:00").toISOString()).toBe(
      "2026-12-08T01:00:00.000Z"
    );
  });
  it("01:00 WIB (lewat tengah malam) → 08:00 hari itu", () => {
    expect(nextWindowStart(at("2026-12-07T18:00:00Z"), "08:00", "20:00").toISOString()).toBe(
      "2026-12-08T01:00:00.000Z"
    );
  });
  it("06:00 WIB → 08:00 hari sama", () => {
    expect(nextWindowStart(at("2026-12-06T23:00:00Z"), "08:00", "20:00").toISOString()).toBe(
      "2026-12-07T01:00:00.000Z"
    );
  });
  it("di dalam jendela → sekarang", () => {
    const now = at("2026-12-07T02:00:00Z");
    expect(nextWindowStart(now, "08:00", "20:00").getTime()).toBe(now.getTime());
  });
});

describe("startOfWibDay", () => {
  it("01:00 WIB tgl 8 → 00:00 WIB tgl 8", () => {
    expect(startOfWibDay(at("2026-12-07T18:00:00Z")).toISOString()).toBe("2026-12-07T17:00:00.000Z");
  });
});

describe("randomDelaySec", () => {
  it("inklusif di kedua ujung", () => {
    expect(randomDelaySec(60, 120, () => 0)).toBe(60);
    expect(randomDelaySec(60, 120, () => 0.9999)).toBe(120);
  });
});

describe("estimateFinish", () => {
  const base = {
    delayMinSec: 60,
    delayMaxSec: 60,
    windowStart: "08:00",
    windowEnd: "20:00",
    dailyLimit: 50,
    now: at("2026-12-07T02:00:00Z"), // 09:00 WIB
  };
  it("null bila tidak ada sisa", () => {
    expect(estimateFinish({ ...base, remaining: 0, sentToday: 0 })).toBeNull();
  });
  it("kuota hari ini habis → selesai setelah 2 hari kerja berikutnya", () => {
    const r = estimateFinish({ ...base, remaining: 100, sentToday: 50 });
    expect(r!.getTime()).toBeGreaterThan(at("2026-12-09T01:00:00Z").getTime());
  });
  it("sisa sedikit selesai hari ini", () => {
    const r = estimateFinish({ ...base, remaining: 3, sentToday: 0 });
    expect(r!.toISOString()).toBe("2026-12-07T02:02:00.000Z");
  });
});
