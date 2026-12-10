// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";

import { decodeMonth, encodeMonth } from "./codec";
import {
  cuts,
  curve,
  findLaunch,
  launchSeries,
  listLaunches,
  makeContext,
  windowStats,
} from "./compute";
import { buildDataset, type Dataset } from "./dataset";
import { DEFAULT_FILTERS, readFilters, type LaunchFilters } from "./filters";
import { gridValue } from "./grid";
import { parseLaunchWorkbook } from "./parse";
import { rowsOfMonth, SAMPLE_MONTHS, SAMPLE_ROWS, sampleWorkbook } from "./samples";
import { compareView, launchRows, promoStats } from "./views";

// The numbers of the synthetic scenario (samples.ts), worked out by hand. «ESSE Test New»: day 0
// is 10.02.2026, the window D+30 is 10.02–11.03 (day_index 0…29), the data ends 20.03 (39 days
// of the launch).
//   Listed: 900001 (12.02, 20.02, 05.03) and 900002 (15.02, two rows) = 2; 900003 only returned,
//   900004 is a sub-dealer, 900007 buys after the window.
//   Active base: 900001, 900002, 900003 (a return is a sale row), 900005 (the mature SKU) = 4.
//   Repeat ≥ 2 days: 900001 → 1 of 2; ≥ 3 days: 900001.
//   Volume: 10 + 5 + 5 + 20 + 5 − 3 = 42; sell-in 1 000.

let ds: Dataset;
const ctxOf = (f: Partial<LaunchFilters> = {}) => makeContext(ds, { ...DEFAULT_FILTERS, ...f });
const series = (f: Partial<LaunchFilters>, id = "s:ESSE Test New") => {
  const ctx = ctxOf(f);
  return { ctx, s: launchSeries(ctx, findLaunch(ds, id)!)! };
};

beforeAll(async () => {
  const months = new Map<string, Buffer>();
  for (const month of SAMPLE_MONTHS) {
    const parsed = await parseLaunchWorkbook(
      await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, month)),
      `${month}.xlsx`,
    );
    months.set(month, encodeMonth(parsed));
  }
  ds = (await buildDataset(
    "test",
    SAMPLE_MONTHS.map((month) => ({ month, rows: rowsOfMonth(SAMPLE_ROWS, month).length })),
    async (month) => decodeMonth(months.get(month)!),
  ))!;
});

describe("the dataset", () => {
  it("has every row in day order, the first and last days", () => {
    expect(ds.rows).toBe(SAMPLE_ROWS.length);
    expect(ds.firstDay).toBe("2026-01-01");
    expect(ds.lastDay).toBe("2026-03-20");
    for (let i = 1; i < ds.rows; i++)
      expect(ds.cols.day[i]!).toBeGreaterThanOrEqual(ds.cols.day[i - 1]!);
  });

  it("finds the launches, the wave (±3 days) and the SKU cut on the left", () => {
    const { skus, cohorts, censored } = listLaunches(ds);
    expect(skus.map((l) => l.name)).toEqual(["ESSE Test New", "Pine Test A"]);
    expect(censored.map((l) => l.name)).toEqual(["ESSE Test Mature"]);
    expect(cohorts).toHaveLength(1);
    expect(cohorts[0]).toMatchObject({ id: "c:2026-02-10", families: ["ESSE", "Pine"] });
    const launch = findLaunch(ds, "s:ESSE Test New")!;
    // Day 0 at any level is the sell-in; the first sell-out (the sub-dealer's included) two days
    // later.
    expect(launch.d0Out - launch.d0In).toBe(2);
  });
});

describe("a launch's window", () => {
  it("listing, the active base, repeat and volume on D+30", () => {
    const { ctx, s } = series({});
    const w = windowStats(ctx, s, 30);
    expect(w).toMatchObject({
      complete: true,
      days: 30,
      listed: 2,
      base: 4,
      repeat2: 1,
      repeat3: 1,
    });
    expect(w.listingPct).toBe(0.5);
    expect(w.repeatPct).toBe(0.5);
    expect(w.volume).toBe(42);
    expect(w.sellIn).toBe(1000);
    expect(w.subDealer).toBe(50);
    expect(w.passThrough).toBeCloseTo(0.042);
    expect(w.stockInTrade).toBe(958);
  });

  it("time to 25/50/75 %, rapid order, days to the second order, frequency, depth", () => {
    const { ctx, s } = series({});
    const w = windowStats(ctx, s, 30);
    // D+3: base 900005, 900001 — listed 900001 = 50 %. 75 % is never reached.
    expect(w.tt).toEqual([
      { level: 25, day: 3 },
      { level: 50, day: 3 },
      { level: 75, day: null },
    ]);
    // Of the points with 14 days after their first purchase in the window (900001 on day 2,
    // 900002 on day 5), 900001 came back on day 10.
    expect(w.rapid[0]).toEqual({ days: 14, count: 1, of: 2, pct: 0.5 });
    // No point had 30 days after its first purchase inside D+30.
    expect(w.rapid[1]).toMatchObject({ days: 30, of: 0, pct: null });
    expect(w.medianToSecond).toBe(8);
    expect(w.orderFrequency).toBe(2);
    expect(w.firstOrderMean).toBe(17.5);
    expect(w.peak).toEqual({ pct: 2 / 3, day: 6 });
  });

  it("the sub-dealers in retail: every sell-out row counts", () => {
    const { ctx, s } = series({ sub: true });
    const w = windowStats(ctx, s, 30);
    expect(w).toMatchObject({ listed: 3, base: 5, volume: 92, subDealer: 0 });
    expect(w.listingPct).toBe(0.6);
  });

  it("a window longer than the data: no data after the last day, never a zero", () => {
    const { ctx, s } = series({});
    expect(s.available).toBe(39);
    const w = windowStats(ctx, s, 60);
    expect(w.complete).toBe(false);
    expect(w.days).toBe(39);
    const values = curve(s, "listingPct", 60);
    expect(values.slice(39).every((v) => v === null)).toBe(true);
    expect(values[38]).not.toBeNull();
    // In the grid the window's columns are empty for a launch in flight.
    const row = launchRows(ctxOf({ window: 60 }), "sku").find(
      (r) => r.launch.name === "ESSE Test New",
    )!;
    expect(row.status).toBe("inFlight");
    expect(gridValue(row, "repeat")).toBeNull();
    expect(gridValue(row, "l30")).toBe(0.5);
    expect(gridValue(row, "l60")).toBeNull();
  });

  it("the SKU cut on the left is censored, hidden unless asked", () => {
    expect(launchRows(ctxOf(), "sku").map((r) => r.launch.name)).not.toContain("ESSE Test Mature");
    const all = launchRows(ctxOf({ cens: true }), "sku");
    expect(all.find((r) => r.launch.name === "ESSE Test Mature")?.status).toBe("censored");
  });

  it("day 0 from the first sell-out", () => {
    const { ctx, s } = series({ d0: "out" });
    // Day 0 is 12.02: the sell-in shipped before it counts on day 0.
    expect(s.sellIn[0]).toBe(1000);
    expect(windowStats(ctx, s, 30).listed).toBe(2);
  });

  it("point filters narrow the shelf and the base, not the sell-in", () => {
    const { ctx, s } = series(readFilters({ gr: "XL" }));
    const w = windowStats(ctx, s, 30);
    expect(w).toMatchObject({ listed: 1, base: 1, sellIn: 1000, volume: 25 });
  });

  it("cuts by a point's attribute", () => {
    const { ctx, s } = series({});
    const grades = cuts(ctx, s, 30, "grade");
    // Grades: L (index 3) and XL (index 2): 900002 is XL.
    const xl = grades.find((g) => g.code === 2)!;
    expect(xl).toMatchObject({ listed: 1, base: 1, volume: 25 });
  });

  it("the promo block: who entered through Penetration and came back", () => {
    const { ctx, s } = series({});
    const promo = promoStats(ctx, s, 30);
    expect(promo.via).toEqual({ stores: 1, repeat: 1, bw: 1 });
    expect(promo.other).toEqual({ stores: 1, repeat: 0, bw: 1 });
    expect(promo.promoShare).toBeCloseTo(10 / 42);
  });
});

describe("the comparison", () => {
  it("cuts the window to the shortest launch and keeps the baseline", () => {
    const ctx = ctxOf();
    const view = compareView(ctx, {
      ids: ["s:ESSE Test New", "s:Pine Test A"],
      baseline: "s:Pine Test A",
      window: null,
      metric: "listingPct",
    });
    // Pine Test A: 12.02 … 20.03 = 37 days.
    expect(view.window).toBe(37);
    expect(view.truncated?.launch.name).toBe("Pine Test A");
    expect(view.baseline?.launch.name).toBe("Pine Test A");
    expect(view.selected.map((s) => s.slot)).toEqual([0, 1]);
  });
});
