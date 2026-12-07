// Send-window, daily-quota and delay math for blasts. Asia/Jakarta is a fixed
// UTC+7 offset (no DST), so plain arithmetic is exact.

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MS = 60 * 1000;

export function parseHHMM(s: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function startOfWibDay(now: Date): Date {
  const wib = now.getTime() + WIB_OFFSET_MS;
  return new Date(Math.floor(wib / DAY_MS) * DAY_MS - WIB_OFFSET_MS);
}

function minutesIntoWibDay(now: Date): number {
  return (now.getTime() - startOfWibDay(now).getTime()) / MIN_MS;
}

function windowBounds(start: string, end: string): [number, number] {
  const s = parseHHMM(start);
  const e = parseHHMM(end);
  if (s === null || e === null || s >= e) {
    throw new Error(`Jam kirim tidak valid: ${start}–${end}`);
  }
  return [s, e];
}

export function isWithinWindow(now: Date, start: string, end: string): boolean {
  const [s, e] = windowBounds(start, end);
  const m = minutesIntoWibDay(now);
  return m >= s && m < e;
}

export function nextWindowStart(now: Date, start: string, end: string): Date {
  const [s, e] = windowBounds(start, end);
  const m = minutesIntoWibDay(now);
  if (m >= s && m < e) return now;
  const dayStart = startOfWibDay(now).getTime();
  const target = m < s ? dayStart + s * MIN_MS : dayStart + DAY_MS + s * MIN_MS;
  return new Date(target);
}

export function randomDelaySec(min: number, max: number, random: () => number = Math.random): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.min(hi - lo, Math.floor(random() * (hi - lo + 1)));
}

export function estimateFinish(p: {
  remaining: number;
  delayMinSec: number;
  delayMaxSec: number;
  windowStart: string;
  windowEnd: string;
  dailyLimit: number;
  sentToday: number;
  now: Date;
}): Date | null {
  if (p.remaining <= 0) return null;
  const [s, e] = windowBounds(p.windowStart, p.windowEnd);
  const avgMs = ((p.delayMinSec + p.delayMaxSec) / 2) * 1000;
  const limit = Math.max(1, p.dailyLimit);

  let remaining = p.remaining;
  let cursor = nextWindowStart(p.now, p.windowStart, p.windowEnd);
  let sentThisDay = startOfWibDay(cursor).getTime() === startOfWibDay(p.now).getTime() ? p.sentToday : 0;

  // Bounded loop: at least one message per day is always possible.
  for (let day = 0; day < 3650; day++) {
    const dayStart = startOfWibDay(cursor).getTime();
    const windowEndMs = dayStart + e * MIN_MS;
    const byTime = Math.floor((windowEndMs - cursor.getTime()) / avgMs) + 1;
    const capacity = Math.max(0, Math.min(limit - sentThisDay, byTime));

    if (remaining <= capacity) {
      return new Date(cursor.getTime() + (remaining - 1) * avgMs);
    }
    remaining -= capacity;
    cursor = new Date(dayStart + DAY_MS + s * MIN_MS);
    sentThisDay = 0;
  }
  return null;
}
