// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";

import { decodeMonth, encodeMonth } from "./codec";
import { findLaunch, makeContext } from "./compute";
import { buildDataset, type Dataset } from "./dataset";
import { DEFAULT_FILTERS, type LaunchFilters } from "./filters";
import {
  defaultInsightLaunch,
  insightsOf,
  per100,
  placeRegions,
  raceOf,
  suggestionsOf,
  verdictOf,
} from "./insights";
import { parseLaunchWorkbook } from "./parse";
import { rowsOfMonth, sampleWorkbook, type SampleRow } from "./samples";

// Three synthetic waves, worked out by hand. Ten test points buy the mature SKU on each wave's day
// 0, so every window's active base is 10.
//   Alpha (day 0 05.01): points 1–6 on 06.01, point 1 again on 20.01, point 7 on 25.01.
//   Beta (day 0 05.02): points 1–2 on 07.02, points 3–8 on 25.02 (day_index 20), point 1 again
//   on 01.03.
//   Gamma (day 0 10.03, the data ends 20.03: 11 days, in flight): points 1–5 on 11.03.
// On day 11 of life: Alpha 6 of 10, Beta 2 of 10, Gamma 5 of 10 (earlier waves' mean 4).

const store = (n: number) => `9001${String(n).padStart(2, "0")}`;
const KTG = { org: "KT&G Global Tas", channel: "Дистрибьютор /Distributor", store: "900000" };
const buy = (sku: string, date: string, points: number[]): SampleRow[] =>
  points.map((n) => ({ store: store(n), sku, date, qty: 10 }));
const all = Array.from({ length: 10 }, (_, i) => i + 1);

const ROWS: SampleRow[] = [
  { store: store(1), sku: "ESSE Test Mature", date: "01.01.2026", qty: 10 },
  ...buy("ESSE Test Mature", "05.01.2026", all),
  { ...KTG, sku: "ESSE Test Alpha", date: "05.01.2026", qty: 1000 },
  ...buy("ESSE Test Alpha", "06.01.2026", [1, 2, 3, 4, 5, 6]),
  ...buy("ESSE Test Alpha", "20.01.2026", [1]),
  ...buy("ESSE Test Alpha", "25.01.2026", [7]),
  ...buy("ESSE Test Mature", "05.02.2026", all),
  { ...KTG, sku: "Pine Test Beta", date: "05.02.2026", qty: 1000 },
  ...buy("Pine Test Beta", "07.02.2026", [1, 2]),
  ...buy("Pine Test Beta", "25.02.2026", [3, 4, 5, 6, 7, 8]),
  ...buy("Pine Test Beta", "01.03.2026", [1]),
  ...buy("ESSE Test Mature", "10.03.2026", all),
  { ...KTG, sku: "Bohem Test Gamma", date: "10.03.2026", qty: 1000 },
  ...buy("Bohem Test Gamma", "11.03.2026", [1, 2, 3, 4, 5]),
  ...buy("ESSE Test Mature", "20.03.2026", [9]),
];
const MONTHS = ["2026-01", "2026-02", "2026-03"];

let ds: Dataset;
const ctxOf = (f: Partial<LaunchFilters> = {}) => makeContext(ds, { ...DEFAULT_FILTERS, ...f });

beforeAll(async () => {
  const months = new Map<string, Buffer>();
  for (const month of MONTHS) {
    const parsed = await parseLaunchWorkbook(
      await sampleWorkbook(rowsOfMonth(ROWS, month)),
      `${month}.xlsx`,
    );
    months.set(month, encodeMonth(parsed));
  }
  ds = (await buildDataset(
    "insights",
    MONTHS.map((month) => ({ month, rows: rowsOfMonth(ROWS, month).length })),
    async (month) => decodeMonth(months.get(month)!),
  ))!;
});

describe("verdicts", () => {
  it("is «как обычно» within ±10 % of the base, inclusive", () => {
    expect(verdictOf(0.44, 0.4)).toBe("usual");
    expect(verdictOf(0.36, 0.4)).toBe("usual");
    expect(verdictOf(0.441, 0.4)).toBe("good");
    expect(verdictOf(0.359, 0.4)).toBe("weak");
  });

  it("turns round for a metric where less is better, and needs a base", () => {
    expect(verdictOf(12, 16, true)).toBe("good");
    expect(verdictOf(22, 16, true)).toBe("weak");
    expect(verdictOf(17, 16, true)).toBe("usual");
    expect(verdictOf(0.5, null)).toBeNull();
    expect(verdictOf(0.5, 0)).toBeNull();
    expect(verdictOf(null, 0.5)).toBeNull();
  });

  it("counts a share as «N из 100», whole", () => {
    expect(per100(0.798)).toBe(80);
    expect(per100(0.064)).toBe(6);
    expect(per100(null)).toBeNull();
  });
});

describe("the race of the newest wave", () => {
  it("compares the wave in flight with the earlier ones on its own day of life", () => {
    const race = raceOf(ctxOf())!;
    expect(race.newest.id).toBe("c:2026-03-10");
    expect(race.day).toBe(11);
    expect(race.lanes.map((l) => [l.launch.id, l.listed, l.base, l.newest])).toEqual([
      ["c:2026-01-05", 6, 10, false],
      ["c:2026-02-05", 2, 10, false],
      ["c:2026-03-10", 5, 10, true],
    ]);
    expect(race.average).toBeCloseTo(0.4);
    // 0.5 against 0.4: a quarter better.
    expect(race.verdict).toBe("good");
  });

  it("is on the window when the newest wave has more days than it", () => {
    const race = raceOf(ctxOf({ window: 7 }))!;
    expect(race.day).toBe(7);
  });

  it("has nothing to compare with a single wave", () => {
    expect(raceOf(ctxOf({ family: "Bohem" }))).toBeNull();
  });
});

describe("the blocks of one launch", () => {
  it("opens on the latest wave whose window is complete", () => {
    expect(defaultInsightLaunch(ctxOf())!.id).toBe("c:2026-02-05");
    expect(defaultInsightLaunch(ctxOf({ window: 60 }))!.id).toBe("c:2026-01-05");
  });

  it("answers every question from the section's numbers, against the other waves", () => {
    const ctx = ctxOf();
    const i = insightsOf(ctx, findLaunch(ds, "c:2026-02-05")!);
    expect(i.complete).toBe(true);
    // The other complete wave only: Alpha.
    expect(i.peers.count).toBe(1);
    expect(i.listing).toMatchObject({ listed: 8, base: 10, verdict: "good" });
    expect(i.listing!.average).toBeCloseTo(0.7);
    // Beta 1 of 8 bought again, Alpha 1 of 7.
    expect(i.repeat).toMatchObject({ listed: 8, repeat2: 1, verdict: "weak" });
    // Half of the points on day 21 against Alpha's day 2.
    expect(i.speed!.days).toBe(21);
    expect(i.speed!.average).toBe(2);
    expect(i.speed!.verdict).toBe("weak");
    expect(i.speed!.rows.map((r) => [r.launch.id, r.days, r.chosen])).toEqual([
      ["c:2026-01-05", 2, false],
      ["c:2026-02-05", 21, true],
    ]);
    // 90 packs on the shelf of 1 000 shipped.
    expect(i.pipe).toMatchObject({ sellIn: 1000, volume: 90, narrowed: false });
    // Under half on the shelf, but not worse than Alpha: no «stuck» tip next to that verdict.
    expect(i.pipe!.verdict).not.toBe("weak");
    // One region of 10 points: too small to rank; every point has a backwall.
    expect(i.regions).toBeNull();
    expect(i.backwall).toBeNull();
    expect(i.suggestions.map((s) => s.kind)).toEqual(["repeat", "slow"]);
  });

  it("waits with every block of a launch in flight before the window ends", () => {
    const i = insightsOf(ctxOf({ window: 14 }), findLaunch(ds, "c:2026-03-10")!);
    expect(i.complete).toBe(false);
    expect(i.available).toBe(11);
    expect([i.listing, i.repeat, i.speed, i.regions, i.backwall, i.pipe]).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(i.suggestions).toEqual([]);
    // The race is still there: it is about the newest wave on its own days.
    expect(i.race?.day).toBe(11);
  });
});

describe("what to do next", () => {
  const region = (name: string, pct: number) => ({ name, pct });
  const quiet = {
    regions: null,
    repeat: null,
    pipe: null,
    speed: null,
    backwall: null,
  };

  it("fires each rule on its own numbers, in order, at most four", () => {
    const s = suggestionsOf({
      regions: {
        rows: [],
        country: 0.8,
        best: [],
        worst: [],
        lagging: [region("Surkhandarya", 0.22), region("Kashkadarya", 0.52), region("X", 0.7)],
        verdict: "weak",
      },
      repeat: {
        base: 100,
        listed: 80,
        repeat2: 6,
        repeat3: 1,
        pct: 0.075,
        average: 0.1,
        verdict: "weak",
      },
      pipe: {
        sellIn: 100,
        volume: 40,
        share: 0.4,
        average: 0.4,
        verdict: "usual",
        narrowed: false,
      },
      speed: { rows: [], days: 22, average: 15, verdict: "weak" },
      backwall: {
        yes: { listed: 9, base: 10, pct: 0.9, repeat2: 1, repeatPct: 0.1 },
        no: { listed: 6, base: 10, pct: 0.6, repeat2: 1, repeatPct: 0.1 },
        ratio: 1.5,
        verdict: "good",
      },
    });
    // 4 of 10 on the shelf is under half, but as usual for the other launches: no «stuck» tip.
    expect(s.map((x) => x.kind)).toEqual(["regions", "repeat", "slow", "backwall"]);
    expect(s[0]).toMatchObject({
      regions: [region("Surkhandarya", 0.22), region("Kashkadarya", 0.52)],
    });
  });

  it("points at held-up packs only when the shelf share is under half and worse than usual", () => {
    const pipe = { sellIn: 100, volume: 30, share: 0.3, narrowed: false };
    const weak = { ...pipe, average: 0.5, verdict: "weak" as const };
    expect(suggestionsOf({ ...quiet, pipe: weak })).toEqual([{ kind: "stuck", share: 0.3 }]);
    // Nothing to compare with: the share alone decides.
    expect(suggestionsOf({ ...quiet, pipe: { ...pipe, average: null, verdict: null } })).toEqual([
      { kind: "stuck", share: 0.3 },
    ]);
    expect(suggestionsOf({ ...quiet, pipe: { ...pipe, average: 0.3, verdict: "usual" } })).toEqual(
      [],
    );
  });

  it("stays quiet when the numbers are fine", () => {
    expect(suggestionsOf(quiet)).toEqual([]);
    expect(
      suggestionsOf({
        ...quiet,
        pipe: {
          sellIn: 100,
          volume: 60,
          share: 0.6,
          average: 0.4,
          verdict: "good",
          narrowed: false,
        },
        backwall: {
          yes: { listed: 9, base: 10, pct: 0.66, repeat2: 1, repeatPct: 0.1 },
          no: { listed: 6, base: 10, pct: 0.6, repeat2: 1, repeatPct: 0.1 },
          ratio: 1.1,
          verdict: "usual",
        },
      }),
    ).toEqual([]);
  });

  it("asks to check the delivery when half of the points was never reached", () => {
    expect(
      suggestionsOf({ ...quiet, speed: { rows: [], days: null, average: 15, verdict: "weak" } }),
    ).toEqual([{ kind: "slow", days: null, average: 15 }]);
  });
});

describe("the tile map", () => {
  it("places the regions as the data names them, C&C apart, the rest in a list", () => {
    const { placed, cc, unplaced } = placeRegions(
      [
        "Tashkent",
        "Karakalpakistan",
        "Navai",
        "Jizzax",
        "Kokand",
        "C&C",
        "Тест регион 1",
        "Toshkent",
      ].map((name) => ({ name })),
    );
    expect(placed.map((r) => [r.name, r.col, r.row, r.span])).toEqual([
      ["Tashkent", 6, 1, 1],
      ["Karakalpakistan", 1, 2, 2],
      ["Navai", 3, 2, 1],
      ["Jizzax", 4, 2, 1],
      ["Kokand", 6, 3, 1],
    ]);
    expect(cc.map((r) => r.name)).toEqual(["C&C"]);
    // A name no tile knows, and a second name for a tile already taken.
    expect(unplaced.map((r) => r.name)).toEqual(["Тест регион 1", "Toshkent"]);
  });
});
