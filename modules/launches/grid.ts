import { t } from "@/lib/i18n";

import type { LaunchFilters } from "./filters";
import { int, launchName, pct, shortDate, vol, NO_DATA } from "./texts";
import type { LaunchRow } from "./views";

// The launch grid of «Все запуски» and its download: the columns, their values and the order.

export const GRID_COLUMNS = [
  "launch",
  "d0",
  "days",
  "l30",
  "l60",
  "l90",
  "tt50",
  "repeat",
  "rapid",
  "sellIn",
  "volume",
  "pass",
  "perStore",
  "status",
] as const;
export type GridColumn = (typeof GRID_COLUMNS)[number];

// Columns where a smaller number is better.
const LOWER_BETTER: GridColumn[] = ["tt50"];
// Columns of the window: only a launch whose window is complete has them.
const WINDOW_COLUMNS: GridColumn[] = ["repeat", "rapid", "sellIn", "volume", "pass", "perStore"];
export const HEAT_COLUMNS: GridColumn[] = ["l30", "l60", "l90", "tt50", ...WINDOW_COLUMNS];

const listingAt = (row: LaunchRow, day: number) =>
  row.series && row.series.available >= day
    ? (row.stats?.listingAt.find((l) => l.day === day) ?? null)
    : null;

// The value of a cell (null: no data on this window).
export function gridValue(row: LaunchRow, column: GridColumn): number | string | null {
  const s = row.stats;
  const full = row.status !== "inFlight" && s;
  switch (column) {
    case "launch":
      return launchName(row.launch);
    case "d0":
      return row.d0;
    case "days":
      return row.series?.available ?? null;
    case "l30":
      return listingAt(row, 30)?.pct ?? null;
    case "l60":
      return listingAt(row, 60)?.pct ?? null;
    case "l90":
      return listingAt(row, 90)?.pct ?? null;
    case "tt50":
      return s?.tt.find((x) => x.level === 50)?.day ?? null;
    case "repeat":
      return full ? s.repeatPct : null;
    case "rapid":
      return full ? (s.rapid[0]?.pct ?? null) : null;
    case "sellIn":
      return full ? s.sellIn : null;
    case "volume":
      return full ? s.volume : null;
    case "pass":
      return full ? s.passThrough : null;
    case "perStore":
      return full ? s.volumePerStore : null;
    case "status":
      return row.status;
  }
}

export function gridTitle(column: GridColumn, f: LaunchFilters) {
  if (column === "l30" || column === "l60" || column === "l90")
    return t("launches.overview.columns.listing", { n: column.slice(1) });
  return t(`launches.overview.columns.${column}`, { window: f.window });
}

export function sortGrid(rows: LaunchRow[], column: GridColumn | null, dir: "asc" | "desc") {
  if (!column) return rows;
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = gridValue(a, column);
    const y = gridValue(b, column);
    // No data goes last whatever the direction.
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * sign;
    return String(x).localeCompare(String(y), "ru") * sign;
  });
}

// Where each value sits in its column (0 worst … 1 best) among the launches that have it, and
// which rows are the best and the worst of the column (with three values or more).
export function gridHeat(rows: LaunchRow[]) {
  const place = new Map<string, number>();
  const marks = new Map<string, "best" | "worst">();
  for (const column of HEAT_COLUMNS) {
    const values = rows
      .filter((r) => r.status !== "censored")
      .map((r) => ({ id: r.launch.id, v: gridValue(r, column) }))
      .filter((x): x is { id: string; v: number } => typeof x.v === "number");
    if (!values.length) continue;
    const min = Math.min(...values.map((x) => x.v));
    const max = Math.max(...values.map((x) => x.v));
    const lower = LOWER_BETTER.includes(column);
    for (const { id, v } of values) {
      const p = max === min ? 0.5 : (v - min) / (max - min);
      place.set(`${id}|${column}`, lower ? 1 - p : p);
    }
    if (values.length >= 3 && max !== min) {
      const best = values.find((x) => x.v === (lower ? min : max))!;
      const worst = values.find((x) => x.v === (lower ? max : min))!;
      marks.set(`${best.id}|${column}`, "best");
      marks.set(`${worst.id}|${column}`, "worst");
    }
  }
  return { place, marks };
}

// A cell as text (the page and the CSV).
export function gridText(row: LaunchRow, column: GridColumn, f: LaunchFilters): string {
  const v = gridValue(row, column);
  if (column === "status")
    return row.status === "inFlight"
      ? t("launches.status.inFlight", { days: row.series?.available ?? 0 })
      : t(`launches.status.${row.status}`);
  if (v === null)
    return column === "tt50" && row.series ? t("launches.overview.notReached") : NO_DATA;
  switch (column) {
    case "launch":
      return String(v);
    case "d0":
      return shortDate(String(v));
    case "l30":
    case "l60":
    case "l90":
    case "repeat":
    case "rapid":
    case "pass":
      return pct(v as number);
    case "sellIn":
    case "volume":
    case "perStore":
      return vol(v as number, f.unit);
    default:
      return int(v as number);
  }
}
