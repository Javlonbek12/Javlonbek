"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { useLocale } from "@/components/locale-provider";
import { intlLocale } from "@/lib/i18n";

// Curves of several launches by day of life (D+1 … D+n), drawn from the numbers the server
// counted. A missing day is a gap in the line, never a zero. Each line is named at its end;
// the baseline is grey and dashed. Hovering (or the arrow keys) puts a cursor on a day and one
// tooltip lists every launch on it, the highest first. Under the chart the same numbers are a
// table.

export type ChartSeries = {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: (number | null)[];
  // A day to mark with a dot (the time to 50 % listing).
  marker?: number | null;
};

export type ChartTexts = {
  title: string;
  xLabel: string;
  yLabel: string;
  // «D+» before a day's number.
  dayPrefix: string;
  // «нет данных после D+{days}» with {days} in it.
  noDataAfter: string;
  showTable: string;
  dayColumn: string;
};

const WIDTH = 720;
const COMPACT = { width: 240, height: 120 };

function niceMax(max: number) {
  if (max <= 0) return { top: 1, step: 0.25 };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  return { top: Math.ceil(max / step) * step, step };
}

export function LineChart({
  series,
  texts,
  format = "int",
  yMax,
  height = 280,
  compact = false,
}: {
  series: ChartSeries[];
  texts: ChartTexts;
  // How the values read: a share in % (0–100), a count, a number with one decimal.
  format?: "pct" | "int" | "dec";
  // A fixed top of the axis (100 for the panels of small multiples: one scale for all).
  yMax?: number;
  height?: number;
  compact?: boolean;
}) {
  const locale = intlLocale(useLocale());
  const [cursor, setCursor] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const n = Math.max(1, ...series.map((s) => s.values.length));
  const width = compact ? COMPACT.width : WIDTH;
  const h = compact ? COMPACT.height : height;
  const margin = compact
    ? { left: 4, right: 4, top: 6, bottom: 4 }
    : { left: 48, right: 132, top: 18, bottom: 34 };
  const plotW = width - margin.left - margin.right;
  const plotH = h - margin.top - margin.bottom;

  const fmt = useMemo(() => {
    const one = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    return (v: number) =>
      format === "pct" ? `${one.format(v)} %` : format === "dec" ? one.format(v) : whole.format(v);
  }, [locale, format]);
  // Axis ticks: whole numbers for shares, one decimal only where the step needs it.
  const tick = useMemo(() => {
    const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    return (v: number) => (format === "pct" ? `${whole.format(v)} %` : whole.format(v));
  }, [locale, format]);

  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const dataMax = Math.max(0, ...values);
  const scale = yMax !== undefined ? { top: yMax, step: yMax / 4 } : niceMax(dataMax);
  const { top, step } = scale;
  const x = (m: number) => margin.left + (n === 1 ? plotW / 2 : ((m - 1) / (n - 1)) * plotW);
  const y = (v: number) => margin.top + plotH - (Math.max(0, v) / top) * plotH;

  // Paths, broken where a day has no value.
  const paths = series.map((s) => {
    let d = "";
    let open = false;
    s.values.forEach((v, i) => {
      if (v === null) {
        open = false;
        return;
      }
      d += `${open ? "L" : "M"}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return d;
  });

  // Line-end labels: at the last day with a value, pushed apart where they would overlap.
  const ends = series
    .map((s, index) => {
      let last = -1;
      s.values.forEach((v, i) => {
        if (v !== null) last = i;
      });
      return last < 0
        ? null
        : { index, day: last + 1, value: s.values[last]!, ly: y(s.values[last]!) };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null)
    .sort((a, b) => a.ly - b.ly);
  const GAP = 13;
  for (let i = 1; i < ends.length; i++)
    if (ends[i]!.ly - ends[i - 1]!.ly < GAP) ends[i]!.ly = ends[i - 1]!.ly + GAP;
  const overflow = ends.length ? ends.at(-1)!.ly - (margin.top + plotH) : 0;
  if (overflow > 0) for (const e of ends) e.ly -= overflow;

  const ticksX = (() => {
    const stepX = [1, 2, 5, 7, 14, 30, 60].find((s) => n / s <= 8) ?? 90;
    const list = [1];
    for (let m = stepX; m <= n; m += stepX) if (m !== 1) list.push(m);
    if (list.at(-1) !== n && n - list.at(-1)! > stepX / 3) list.push(n);
    return list;
  })();
  const ticksY: number[] = [];
  for (let v = 0; v <= top + step * 0.001; v += step) ticksY.push(v);

  const move = (event: PointerEvent<SVGRectElement>) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const m = Math.round(((px - margin.left) / plotW) * (n - 1)) + 1;
    setCursor(Math.min(n, Math.max(1, m)));
  };
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key === "ArrowRight") setCursor((c) => Math.min(n, (c ?? 0) + 1));
    else if (event.key === "ArrowLeft") setCursor((c) => Math.max(1, (c ?? 2) - 1));
    else if (event.key === "Escape") setCursor(null);
    else return;
    event.preventDefault();
  };

  const at = cursor
    ? series
        .map((s) => ({ s, v: s.values[cursor - 1] ?? null }))
        .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity))
    : [];
  const left = cursor ? (x(cursor) / width) * 100 : 0;

  return (
    <figure className="relative flex min-w-0 flex-col gap-2">
      {/* On a phone the chart keeps a readable size and scrolls sideways inside its card. */}
      <div
        className={
          compact
            ? "relative"
            : "relative -mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0"
        }
      >
        <div className={compact ? "relative" : "relative min-w-[560px]"}>
          <svg
            ref={svg}
            viewBox={`0 0 ${width} ${h}`}
            role="img"
            aria-label={texts.title}
            tabIndex={compact ? -1 : 0}
            onKeyDown={compact ? undefined : key}
            className="text-muted-foreground focus-visible:ring-ring h-auto w-full rounded focus-visible:ring-2 focus-visible:outline-none"
          >
            {!compact &&
              ticksY.map((v) => (
                <g key={v}>
                  <line
                    x1={margin.left}
                    x2={margin.left + plotW}
                    y1={y(v)}
                    y2={y(v)}
                    stroke="currentColor"
                    strokeOpacity={v === 0 ? 0.4 : 0.12}
                  />
                  <text
                    x={margin.left - 6}
                    y={y(v) + 3}
                    textAnchor="end"
                    fontSize={10}
                    fill="currentColor"
                    className="tabular-nums"
                  >
                    {tick(v)}
                  </text>
                </g>
              ))}
            {compact && (
              <line
                x1={margin.left}
                x2={margin.left + plotW}
                y1={y(0)}
                y2={y(0)}
                stroke="currentColor"
                strokeOpacity={0.4}
              />
            )}
            {!compact &&
              ticksX.map((m) => (
                <text
                  key={m}
                  x={x(m)}
                  y={h - margin.bottom + 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill="currentColor"
                  className="tabular-nums"
                >
                  {`${texts.dayPrefix}${m}`}
                </text>
              ))}
            {!compact && (
              <>
                <text
                  x={margin.left + plotW / 2}
                  y={h - 4}
                  textAnchor="middle"
                  fontSize={10}
                  fill="currentColor"
                >
                  {texts.xLabel}
                </text>
                <text x={margin.left + 4} y={9} fontSize={10} fill="currentColor">
                  {texts.yLabel}
                </text>
              </>
            )}
            {paths.map((d, i) => (
              <path
                key={series[i]!.key}
                d={d}
                fill="none"
                stroke={series[i]!.color}
                strokeWidth={compact ? 1.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={series[i]!.dashed ? "6 4" : undefined}
              />
            ))}
            {!compact &&
              series.map((s) =>
                s.marker &&
                s.values[s.marker - 1] !== null &&
                s.values[s.marker - 1] !== undefined ? (
                  <circle
                    key={`m-${s.key}`}
                    cx={x(s.marker)}
                    cy={y(s.values[s.marker - 1]!)}
                    r={4}
                    fill={s.color}
                    stroke="var(--card)"
                    strokeWidth={2}
                  />
                ) : null,
              )}
            {!compact &&
              ends.map((e) => {
                const s = series[e.index]!;
                const ex = x(e.day);
                const lx = Math.min(ex + 8, margin.left + plotW + 8);
                const short = e.day < n;
                return (
                  <g key={`l-${s.key}`}>
                    <line
                      x1={ex}
                      y1={y(e.value)}
                      x2={lx - 2}
                      y2={e.ly}
                      stroke="currentColor"
                      strokeOpacity={0.35}
                    />
                    <text x={lx} y={e.ly + 3} fontSize={11} fill="var(--foreground)">
                      {s.label.length > 20 ? `${s.label.slice(0, 19)}…` : s.label}
                    </text>
                    {short && (
                      <text x={lx} y={e.ly + 13} fontSize={9} fill="currentColor">
                        {texts.noDataAfter.replace("{days}", String(e.day - 1))}
                      </text>
                    )}
                  </g>
                );
              })}
            {cursor && (
              <g pointerEvents="none">
                <line
                  x1={x(cursor)}
                  x2={x(cursor)}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  stroke="currentColor"
                  strokeOpacity={0.5}
                />
                {at.map(({ s, v }) =>
                  v === null ? null : (
                    <circle
                      key={s.key}
                      cx={x(cursor)}
                      cy={y(v)}
                      r={4}
                      fill={s.color}
                      stroke="var(--card)"
                      strokeWidth={2}
                    />
                  ),
                )}
              </g>
            )}
            {!compact && (
              <rect
                x={margin.left}
                y={margin.top}
                width={plotW}
                height={plotH}
                fill="transparent"
                onPointerMove={move}
                onPointerDown={move}
                onPointerLeave={() => setCursor(null)}
              />
            )}
          </svg>
          {cursor && !compact && (
            <div
              role="status"
              className="bg-popover text-popover-foreground pointer-events-none absolute top-2 z-10 min-w-40 rounded-lg border p-2 text-xs shadow-md"
              style={left > 55 ? { right: `${100 - left + 2}%` } : { left: `${left + 2}%` }}
            >
              <div className="mb-1 font-medium">{`${texts.dayPrefix}${cursor}`}</div>
              {at.map(({ s, v }) => (
                <div key={s.key} className="flex items-center gap-2 whitespace-nowrap">
                  <span
                    className="inline-block h-0.5 w-3"
                    style={{
                      background: s.color,
                      borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate">{s.label}</span>
                  <span className="tabular-nums">{v === null ? "—" : fmt(v)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {!compact && (
        <details className="text-xs">
          <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer underline underline-offset-2">
            {texts.showTable}
          </summary>
          <div className="mt-2 max-h-72 overflow-auto">
            <table className="border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="bg-card text-muted-foreground sticky top-0 px-2 py-1 text-left font-normal">
                    {texts.dayColumn}
                  </th>
                  {series.map((s) => (
                    <th
                      key={s.key}
                      className="bg-card text-muted-foreground sticky top-0 px-2 py-1 text-right font-normal whitespace-nowrap"
                    >
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: n }, (_, i) => (
                  <tr key={i} className="border-t">
                    <td className="px-2 py-0.5 tabular-nums">{`${texts.dayPrefix}${i + 1}`}</td>
                    {series.map((s) => {
                      const v = s.values[i] ?? null;
                      return (
                        <td key={s.key} className="px-2 py-0.5 text-right tabular-nums">
                          {v === null ? "—" : fmt(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
