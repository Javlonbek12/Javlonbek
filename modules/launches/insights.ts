import {
  cuts,
  cutValue,
  launchSeries,
  listedCurveAt,
  listLaunches,
  windowStats,
  type Context,
  type Launch,
  type WindowStats,
} from "./compute";
import { POINT_FILTERS } from "./filters";
import { average, launchRows, metricValue, type Average } from "./views";

// «Главное»: a few plain questions about one launch, each answered by one number, a comparison and
// a verdict. Every number is the section's own (windowStats, cuts, average); this module only
// picks them, puts them side by side and applies the rules below. The page words them.

// The windows the page offers as chips.
export const INSIGHT_WINDOWS = [14, 30, 60, 90] as const;
// Within ±10 % (relative) of the comparison base the verdict is «как обычно».
export const USUAL_BAND = 0.1;
// A region takes part in «лучше / хуже всего» with at least this many active points in the window
// (a region of 20 points reaches 100 % by chance).
export const MIN_REGION_BASE = 30;
// «Застряли»: less than half of what KT&G shipped reached the shelf in the window, and not
// «как обычно» or better against the other launches (half is normal for some launches).
export const STUCK_SHARE = 0.5;
// The backwall rule of «Что сделать дальше»: points with a backwall list the launch this many
// times as often as those without.
export const BACKWALL_GAP = 1.2;
// At most this many suggestions.
export const MAX_SUGGESTIONS = 4;

export type Verdict = "good" | "usual" | "weak";

// A value against its base: within USUAL_BAND (relative) — «как обычно»; else better or worse by
// the direction of the metric. No base (or a zero one) — no verdict.
export function verdictOf(
  value: number | null,
  base: number | null,
  lowerIsBetter = false,
): Verdict | null {
  if (value === null || base === null || !(base > 0)) return null;
  const diff = (value - base) / base;
  if (Math.abs(diff) <= USUAL_BAND + 1e-9) return "usual";
  return (lowerIsBetter ? -diff : diff) > 0 ? "good" : "weak";
}

// A share as «N из 100».
export const per100 = (share: number | null) => (share === null ? null : Math.round(share * 100));

// The launch the page opens with: the latest wave whose window is complete, else the latest wave,
// else the latest SKU whose window is complete, else the latest SKU.
export function defaultInsightLaunch(ctx: Context): Launch | null {
  const { skus, cohorts } = listLaunches(ctx.ds);
  const done = (list: Launch[]) =>
    [...list].reverse().find((l) => (launchSeries(ctx, l)?.available ?? 0) >= ctx.f.window);
  return done(cohorts) ?? cohorts.at(-1) ?? done(skus) ?? skus.at(-1) ?? null;
}

// ---- The blocks ----

export type RaceLane = {
  launch: Launch;
  // Listing on the race's day: points, the active base, the share.
  listed: number;
  base: number;
  pct: number;
  // Days of data the wave has; the newest wave is the one the race is about.
  available: number;
  newest: boolean;
};
export type Race = {
  newest: Launch;
  // The day of life all the waves are compared on: the newest wave's days, at most the window.
  day: number;
  lanes: RaceLane[];
  // The mean of the earlier waves on that day.
  average: number;
  verdict: Verdict | null;
};

export type Insights = {
  launch: Launch;
  window: number;
  // The chosen launch has the whole window in the data (else blocks 2–7 wait).
  complete: boolean;
  available: number;
  // Launches of the same kind (waves or SKUs) with the window complete, the chosen one left out:
  // the comparison base.
  peers: Average;
  stats: WindowStats | null;
  race: Race | null;
  listing: {
    listed: number;
    base: number;
    pct: number;
    average: number | null;
    verdict: Verdict | null;
  } | null;
  repeat: {
    base: number;
    listed: number;
    repeat2: number;
    repeat3: number;
    pct: number;
    average: number | null;
    verdict: Verdict | null;
  } | null;
  speed: {
    rows: { launch: Launch; days: number | null; chosen: boolean }[];
    days: number | null;
    average: number | null;
    verdict: Verdict | null;
  } | null;
  regions: {
    rows: { name: string; listed: number; base: number; pct: number }[];
    country: number;
    best: { name: string; pct: number }[];
    worst: { name: string; pct: number }[];
    // Ranked regions more than USUAL_BAND below the country, weakest first.
    lagging: { name: string; pct: number }[];
    verdict: Verdict;
  } | null;
  backwall: {
    yes: { listed: number; base: number; pct: number; repeat2: number; repeatPct: number | null };
    no: { listed: number; base: number; pct: number; repeat2: number; repeatPct: number | null };
    ratio: number;
    verdict: Verdict | null;
  } | null;
  pipe: {
    sellIn: number;
    volume: number;
    share: number;
    average: number | null;
    verdict: Verdict | null;
    // Point filters are set: they narrow the shelf, not KT&G's shipments.
    narrowed: boolean;
  } | null;
  suggestions: Suggestion[];
};

export type Suggestion =
  | { kind: "regions"; regions: { name: string; pct: number }[]; country: number }
  | { kind: "repeat"; pct: number; average: number }
  | { kind: "stuck"; share: number }
  | { kind: "slow"; days: number | null; average: number }
  | { kind: "backwall"; yes: number; no: number };

// «Как идёт новый запуск?»: the newest wave against the earlier ones on the same day of life.
export function raceOf(ctx: Context): Race | null {
  const family = ctx.f.family;
  const waves = listLaunches(ctx.ds).cohorts.filter((l) => !family || l.families.includes(family));
  const withSeries = waves
    .map((launch) => ({ launch, series: launchSeries(ctx, launch) }))
    .filter((w) => w.series);
  const newest = withSeries.at(-1);
  if (!newest) return null;
  const day = Math.min(newest.series!.available, ctx.f.window);
  if (day < 1) return null;
  const lanes: RaceLane[] = [];
  for (const { launch, series } of withSeries) {
    if (series!.available < day) continue;
    const base = series!.base[day - 1]!;
    if (!base) continue;
    const listed = listedCurveAt(series!, day);
    lanes.push({
      launch,
      listed,
      base,
      pct: listed / base,
      available: series!.available,
      newest: launch.id === newest.launch.id,
    });
  }
  const others = lanes.filter((l) => !l.newest);
  const mine = lanes.find((l) => l.newest);
  if (!mine || !others.length) return null;
  const mean = others.reduce((t, l) => t + l.pct, 0) / others.length;
  return {
    newest: newest.launch,
    day,
    lanes,
    average: mean,
    verdict: verdictOf(mine.pct, mean),
  };
}

// Region names as the data has them, placed on the tile map of Uzbekistan (column, row). A name
// no pattern knows goes to the list under the map; C&C has a tile of its own beside the map.
export const REGION_TILES: {
  key: string;
  test: RegExp;
  col: number;
  row: number;
  // Karakalpakstan, the biggest, takes two tiles.
  span?: number;
}[] = [
  { key: "tashkent", test: /t[ao]shkent|ташкент|тошкент/, col: 6, row: 1 },
  {
    key: "karakalpakstan",
    test: /karakalpak|qoraqalpo|каракалпак|қорақалпо/,
    col: 1,
    row: 2,
    span: 2,
  },
  { key: "navoi", test: /nav[oa]i|навои|наваи/, col: 3, row: 2 },
  { key: "jizzakh", test: /ji[sz]+a(x|kh|k)|джизак|жиззах/, col: 4, row: 2 },
  { key: "syrdarya", test: /s[iy]rdar|сырдар|сирдар/, col: 5, row: 2 },
  { key: "namangan", test: /namangan|наманган/, col: 7, row: 2 },
  { key: "andijan", test: /andij|андижан/, col: 8, row: 2 },
  { key: "khorezm", test: /khorezm|khorazm|xorazm|хорезм|хоразм/, col: 2, row: 3 },
  { key: "bukhara", test: /bu(kh|x)[ao]r|бухар/, col: 3, row: 3 },
  { key: "samarkand", test: /samar[kq]and|самарканд|самарқанд/, col: 4, row: 3 },
  { key: "kokand", test: /kokand|q[ou]q[ou]n|коканд|қўқон/, col: 6, row: 3 },
  { key: "fergana", test: /f[ae]rg(a|o)na|фергана|фарғона/, col: 7, row: 3 },
  { key: "kashkadarya", test: /[kq]ash[kq]adar|кашкадар|қашқадар/, col: 4, row: 4 },
  { key: "surkhandarya", test: /sur(kh|x)[ao]ndar|сурхандар|сурхондар/, col: 5, row: 5 },
];
const CC = /^c&c/;
const tileKey = (name: string) => name.toLowerCase().replace(/[^\p{L}&]/gu, "");

export function placeRegions<T extends { name: string }>(rows: T[]) {
  const placed: (T & { col: number; row: number; span: number })[] = [];
  const taken = new Set<string>();
  const cc: T[] = [];
  const unplaced: T[] = [];
  for (const row of rows) {
    const key = tileKey(row.name);
    if (CC.test(key)) {
      cc.push(row);
      continue;
    }
    const tile = REGION_TILES.find((t) => t.test.test(key));
    if (!tile || taken.has(tile.key)) {
      unplaced.push(row);
      continue;
    }
    taken.add(tile.key);
    placed.push({ ...row, col: tile.col, row: tile.row, span: tile.span ?? 1 });
  }
  return { placed, cc, unplaced };
}

export function insightsOf(ctx: Context, launch: Launch): Insights {
  const { f } = ctx;
  const window = f.window;
  const series = launchSeries(ctx, launch);
  const stats = series ? windowStats(ctx, series, window) : null;
  const complete = Boolean(stats?.complete);
  const peerRows = launchRows(ctx, launch.kind === "cohort" ? "cohort" : "sku").filter(
    (r) => r.launch.id !== launch.id,
  );
  const peers = average(peerRows);
  const ready = complete && series && stats ? { series, stats } : null;

  const listing =
    ready && ready.stats.listingPct !== null
      ? {
          listed: ready.stats.listed,
          base: ready.stats.base,
          pct: ready.stats.listingPct,
          average: peers.listingPct,
          verdict: verdictOf(ready.stats.listingPct, peers.listingPct),
        }
      : null;

  const repeat =
    ready && ready.stats.repeatPct !== null && ready.stats.base > 0
      ? {
          base: ready.stats.base,
          listed: ready.stats.listed,
          repeat2: ready.stats.repeat2,
          repeat3: ready.stats.repeat3,
          pct: ready.stats.repeatPct,
          average: peers.repeatPct,
          verdict: verdictOf(ready.stats.repeatPct, peers.repeatPct),
        }
      : null;

  const speed = (() => {
    if (!ready) return null;
    const days = metricValue(ready.stats, "tt50");
    const rows = [
      ...peerRows
        .filter((r) => r.status === "complete" && r.stats)
        .map((r) => ({ launch: r.launch, days: metricValue(r.stats, "tt50"), chosen: false })),
      { launch, days, chosen: true },
    ].sort(
      (a, b) => (a.days ?? Infinity) - (b.days ?? Infinity) || a.launch.d0All - b.launch.d0All,
    );
    if (rows.length < 2) return null;
    const avg = peers.tt50;
    return {
      rows,
      days,
      average: avg,
      // Not reached in the window while the others reached it: slower than usual.
      verdict:
        days === null ? (avg !== null ? ("weak" as const) : null) : verdictOf(days, avg, true),
    };
  })();

  const regions = (() => {
    if (!ready || ready.stats.listingPct === null) return null;
    const rows = cuts(ctx, ready.series, window, "region")
      .filter((r) => r.base > 0 && r.listingPct !== null)
      .map((r) => ({
        name: cutValue(ctx.ds, "region", r.code),
        listed: r.listed,
        base: r.base,
        pct: r.listingPct!,
      }));
    const ranked = rows
      .filter((r) => r.base >= MIN_REGION_BASE)
      .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
    if (ranked.length < 2) return null;
    const country = ready.stats.listingPct;
    const lagging = ranked
      .filter((r) => r.pct < country * (1 - USUAL_BAND))
      .reverse()
      .map(({ name, pct }) => ({ name, pct }));
    const pairs = Math.min(2, Math.floor(ranked.length / 2));
    return {
      rows,
      country,
      best: ranked.slice(0, pairs).map(({ name, pct }) => ({ name, pct })),
      worst: ranked
        .slice(-pairs)
        .reverse()
        .map(({ name, pct }) => ({ name, pct })),
      lagging,
      verdict: (lagging.length === 0 ? "good" : lagging.length <= 2 ? "usual" : "weak") as Verdict,
    };
  })();

  const backwall = (() => {
    if (!ready) return null;
    const rows = cuts(ctx, ready.series, window, "bw");
    const pick = (code: number) => {
      const r = rows.find((x) => x.code === code);
      return r && r.base > 0 && r.listingPct !== null
        ? {
            listed: r.listed,
            base: r.base,
            pct: r.listingPct,
            repeat2: r.repeat2,
            repeatPct: r.repeatPct,
          }
        : null;
    };
    const yes = pick(1);
    const no = pick(0);
    if (!yes || !no || !(no.pct > 0)) return null;
    return { yes, no, ratio: yes.pct / no.pct, verdict: verdictOf(yes.pct, no.pct) };
  })();

  const pipe =
    ready && ready.stats.sellIn > 0 && ready.stats.passThrough !== null
      ? {
          sellIn: ready.stats.sellIn,
          volume: ready.stats.volume,
          share: ready.stats.passThrough,
          average: peers.passThrough,
          verdict: verdictOf(ready.stats.passThrough, peers.passThrough),
          narrowed: POINT_FILTERS.some((k) => f[k] !== null),
        }
      : null;

  const insights: Insights = {
    launch,
    window,
    complete,
    available: series?.available ?? 0,
    peers,
    stats,
    race: raceOf(ctx),
    listing,
    repeat,
    speed,
    regions,
    backwall,
    pipe,
    suggestions: [],
  };
  insights.suggestions = suggestionsOf(insights);
  return insights;
}

// «Что сделать дальше»: explicit rules on the numbers of the blocks, in this order, at most
// MAX_SUGGESTIONS.
export function suggestionsOf(
  i: Pick<Insights, "regions" | "repeat" | "pipe" | "speed" | "backwall">,
): Suggestion[] {
  const out: Suggestion[] = [];
  // Regions more than 10 % below the country: the two weakest.
  if (i.regions?.lagging.length)
    out.push({
      kind: "regions",
      regions: i.regions.lagging.slice(0, 2),
      country: i.regions.country,
    });
  // Repeat clearly below the other launches.
  if (i.repeat?.verdict === "weak" && i.repeat.average !== null)
    out.push({ kind: "repeat", pct: i.repeat.pct, average: i.repeat.average });
  // Less than half of KT&G's shipments on the shelf, and worse than usual (or nothing to compare
  // with): a «как обычно» block next to a «look where packs are held up» tip reads as a contradiction.
  if (
    i.pipe &&
    i.pipe.share < STUCK_SHARE &&
    i.pipe.verdict !== "usual" &&
    i.pipe.verdict !== "good"
  )
    out.push({ kind: "stuck", share: i.pipe.share });
  // Half of the points reached clearly later than usual (or not at all).
  if (i.speed?.verdict === "weak" && i.speed.average !== null)
    out.push({ kind: "slow", days: i.speed.days, average: i.speed.average });
  // Points without a backwall far behind those with one.
  if (i.backwall && i.backwall.ratio >= BACKWALL_GAP)
    out.push({ kind: "backwall", yes: i.backwall.yes.pct, no: i.backwall.no.pct });
  return out.slice(0, MAX_SUGGESTIONS);
}
