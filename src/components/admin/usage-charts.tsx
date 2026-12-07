"use client";

import { useState } from "react";

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface ColumnDatum {
  day: string; // YYYY-MM-DD
  values: Record<string, number>;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const NUM = new Intl.NumberFormat("id-ID");

function shortDay(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** Rounds the axis top up to 1/2/5 × 10ⁿ so ticks land on clean numbers. */
function niceMax(value: number) {
  if (value <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= value / 4)! * pow;
  return step * 4;
}

function compact(n: number) {
  return n >= 10_000 ? `${Math.round(n / 1000)}K` : NUM.format(n);
}

/**
 * Stacked (or single-series) column chart over days. Every column is a hover /
 * focus target that shows all series for that day; the same numbers are in
 * the per-user table below, so the tooltip never gates a value.
 */
export function DailyColumnChart({
  data,
  series,
  height = 180,
  ariaLabel,
}: {
  data: ColumnDatum[];
  series: ChartSeries[];
  height?: number;
  ariaLabel: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const totals = data.map((d) => series.reduce((n, s) => n + (d.values[s.key] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const labelEvery = data.length <= 7 ? 1 : data.length <= 31 ? 5 : 15;
  const activeDatum = active === null ? null : data[active];

  return (
    <div className="w-full" role="img" aria-label={ariaLabel}>
      {series.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-[11.5px] text-[#666666]">
              <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        {/* Y axis */}
        <div className="relative w-8 shrink-0 text-right" style={{ height }}>
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-0 -translate-y-1/2 text-[10.5px] text-[#666666] tabular-nums leading-none"
              style={{ top: `${100 - (t / max) * 100}%` }}
            >
              {compact(t)}
            </span>
          ))}
        </div>

        <div className="relative flex-1 min-w-0">
          {/* Gridlines */}
          <div className="absolute inset-x-0 top-0 pointer-events-none" style={{ height }}>
            {ticks.map((t) => (
              <div
                key={t}
                className={`absolute inset-x-0 h-px ${t === 0 ? "bg-[#c2c2c2]" : "bg-[#eeeeee]"}`}
                style={{ top: `${100 - (t / max) * 100}%` }}
              />
            ))}
          </div>

          {/* Columns */}
          <div className="relative flex items-end" style={{ height }} onMouseLeave={() => setActive(null)}>
            {data.map((d, i) => {
              const total = totals[i];
              const visible = series.filter((s) => (d.values[s.key] ?? 0) > 0);
              return (
                <div
                  key={d.day}
                  tabIndex={0}
                  aria-label={`${shortDay(d.day)}: ${series
                    .map((s) => `${s.label} ${NUM.format(d.values[s.key] ?? 0)}`)
                    .join(", ")}`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className={`flex-1 h-full flex items-end justify-center outline-none rounded-[4px] ${
                    active === i ? "bg-[#f3f6fb]" : ""
                  }`}
                >
                  {total > 0 && (
                    <div
                      className="flex flex-col-reverse gap-[2px] w-[70%] max-w-[24px] min-w-[2px]"
                      style={{ height: `${(total / max) * 100}%` }}
                    >
                      {visible.map((s, idx) => (
                        <div
                          key={s.key}
                          className={idx === visible.length - 1 ? "rounded-t-[4px]" : ""}
                          style={{
                            background: s.color,
                            flexGrow: d.values[s.key],
                            flexBasis: 0,
                            minHeight: 1,
                            opacity: active === null || active === i ? 1 : 0.55,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Tooltip */}
          {activeDatum && active !== null && (
            <div
              className="absolute z-10 pointer-events-none bg-white border border-[#e8e8eb] shadow-lg rounded-[10px] px-3 py-2 min-w-[140px]"
              style={{
                top: 4,
                left: `${((active + 0.5) / data.length) * 100}%`,
                transform: `translateX(${active / data.length > 0.6 ? "calc(-100% - 12px)" : "12px"})`,
              }}
            >
              <div className="text-[11px] text-[#666666] mb-1">{shortDay(activeDatum.day)}</div>
              {series.map((s) => (
                <div key={s.key} className="flex items-center gap-2 text-[12px] leading-5">
                  <span className="w-2.5 h-[2px] rounded-full shrink-0" style={{ background: s.color }} />
                  <span className="font-semibold text-[#1b1b20] tabular-nums">
                    {NUM.format(activeDatum.values[s.key] ?? 0)}
                  </span>
                  <span className="text-[#666666]">{s.label}</span>
                </div>
              ))}
            </div>
          )}

          {/* X axis */}
          <div className="relative h-5 mt-1.5">
            {data.map((d, i) => {
              const lastIndex = data.length - 1;
              if (i !== lastIndex && (i % labelEvery !== 0 || (labelEvery > 1 && lastIndex - i < labelEvery))) {
                return null; // off-step, or too close to the "Hari ini" label
              }
              // With narrow columns (30/90 days) the edge labels hug the plot
              // edges so they never spill past the card; wide columns stay centered.
              const isLast = i === data.length - 1 && data.length > 1;
              const hugEdges = data.length > 7;
              const style = hugEdges && i === 0
                ? { left: 0 }
                : hugEdges && isLast
                  ? { right: 0 }
                  : { left: `${((i + 0.5) / data.length) * 100}%`, transform: "translateX(-50%)" };
              return (
                <span
                  key={d.day}
                  className="absolute text-[10.5px] text-[#666666] whitespace-nowrap"
                  style={style}
                >
                  {isLast ? "Hari ini" : shortDay(d.day)}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
