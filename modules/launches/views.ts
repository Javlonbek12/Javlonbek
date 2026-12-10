import {
  cuts,
  cutValue,
  curve,
  dayIso,
  findLaunch,
  launchD0,
  launchSeries,
  listLaunches,
  ROW,
  rowsOf,
  windowStats,
  type Context,
  type CurveMetric,
  type CutDim,
  type Launch,
  type LaunchSeries,
  type WindowStats,
} from "./compute";
import {
  CHANNEL_GROUPS,
  FAMILIES,
  GRADES,
  MAX_COMPARE,
  MAX_CURVE_DAYS,
  MECHANICS,
  REGION_COVERAGE_PCT,
  SELL_IN_KINDS,
  type Mechanic,
} from "./rules";

// What each page shows, counted from the context of the request.

export type Status = "censored" | "inFlight" | "complete";

export type LaunchRow = {
  launch: Launch;
  series: LaunchSeries | null;
  status: Status;
  d0: string | null;
  d0In: string | null;
  d0Out: string | null;
  leadTime: number | null;
  stats: WindowStats | null;
  // Listing, % of the active base, D+1 … D+min(available, 90): the row's sparkline.
  spark: (number | null)[];
};

const SPARK_DAYS = 90;

export function statusOf(launch: Launch, series: LaunchSeries | null, window: number): Status {
  if (launch.censored) return "censored";
  return !series || series.available < window ? "inFlight" : "complete";
}

export function launchRow(ctx: Context, launch: Launch): LaunchRow {
  const { ds, f } = ctx;
  const series = launchSeries(ctx, launch);
  const d0 = launchD0(launch, f.d0);
  return {
    launch,
    series,
    status: statusOf(launch, series, f.window),
    d0: d0 >= 0 ? dayIso(ds, d0) : null,
    d0In: launch.d0In >= 0 ? dayIso(ds, launch.d0In) : null,
    d0Out: launch.d0Out >= 0 ? dayIso(ds, launch.d0Out) : null,
    leadTime: launch.d0In >= 0 && launch.d0Out >= 0 ? launch.d0Out - launch.d0In : null,
    stats: series ? windowStats(ctx, series, f.window) : null,
    spark: series ? curve(series, "listingPct", Math.min(SPARK_DAYS, series.available)) : [],
  };
}

// The launches of the grid: SKUs or waves, the family filter applied; with «зрелый портфель» the
// SKUs cut on the left too.
export function launchRows(ctx: Context, view: "sku" | "cohort"): LaunchRow[] {
  const { skus, cohorts, censored } = listLaunches(ctx.ds);
  const family = ctx.f.family;
  const list = [
    ...(view === "cohort" ? cohorts : skus),
    ...(ctx.f.cens && view === "sku" ? censored : []),
  ].filter((l) => !family || l.families.includes(family));
  return list.map((l) => launchRow(ctx, l));
}

// The mean of the launches finished on the window (the comparison base of the tiles and the
// card): each number averaged over the launches that have it.
export type Average = {
  count: number;
  listingPct: number | null;
  tt50: number | null;
  repeatPct: number | null;
  rapid14: number | null;
  volumePerStore: number | null;
  passThrough: number | null;
  listed: number | null;
  volume: number | null;
};
const mean = (values: (number | null | undefined)[]) => {
  const valid = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
};
export function average(rows: LaunchRow[]): Average {
  const done = rows.filter((r) => r.status === "complete" && r.stats);
  const s = done.map((r) => r.stats!);
  return {
    count: done.length,
    listingPct: mean(s.map((x) => x.listingPct)),
    tt50: mean(s.map((x) => x.tt.find((t) => t.level === 50)?.day)),
    repeatPct: mean(s.map((x) => x.repeatPct)),
    rapid14: mean(s.map((x) => x.rapid[0]?.pct)),
    volumePerStore: mean(s.map((x) => x.volumePerStore)),
    passThrough: mean(s.map((x) => x.passThrough)),
    listed: mean(s.map((x) => x.listed)),
    volume: mean(s.map((x) => x.volume)),
  };
}

// «Средняя зрелая SKU»: the SKUs cut on the left, averaged.
export function matureAverage(ctx: Context): Average & { skus: number } {
  const { censored } = listLaunches(ctx.ds);
  const rows = censored
    .map((l) => launchRow(ctx, l))
    .map((r) => ({ ...r, status: "complete" as const }));
  return { ...average(rows), skus: censored.length };
}

// ---- «Сравнение» ----

export type CompareSeries = {
  launch: Launch;
  row: LaunchRow;
  // Index in the fixed palette (the order of the selection).
  slot: number;
  baseline: boolean;
  values: (number | null)[];
  stats: WindowStats | null;
};

export type CompareView = {
  selected: CompareSeries[];
  baseline: CompareSeries | null;
  window: number;
  // The window was cut to the shortest launch: its name and days.
  truncated: { launch: Launch; days: number } | null;
  // Launches chosen with a window longer than their data (their lines break).
  short: { launch: Launch; days: number }[];
  options: LaunchRow[];
  metric: CurveMetric;
};

export function defaultSelection(ctx: Context): string[] {
  const { cohorts } = listLaunches(ctx.ds);
  const done = cohorts.filter((c) => {
    const s = launchSeries(ctx, c);
    return s && s.available >= ctx.f.window;
  });
  return (done.length >= 2 ? done : cohorts).slice(0, MAX_COMPARE).map((c) => c.id);
}

export function compareView(
  ctx: Context,
  input: { ids: string[]; baseline: string | null; window: number | null; metric: CurveMetric },
): CompareView {
  const ids = [...new Set(input.ids)].slice(0, MAX_COMPARE);
  const launches = ids.map((id) => findLaunch(ctx.ds, id)).filter((l): l is Launch => Boolean(l));
  const rows = launches.map((l) => launchRow(ctx, l));
  const withData = rows.filter((r) => r.series);
  const shortest = withData.reduce<LaunchRow | null>(
    (min, r) => (!min || r.series!.available < min.series!.available ? r : min),
    null,
  );
  const auto = Math.min(MAX_CURVE_DAYS, shortest?.series?.available ?? MAX_CURVE_DAYS);
  const window = input.window ? Math.min(MAX_CURVE_DAYS, input.window) : auto;
  const baselineId = launches.some((l) => l.id === input.baseline)
    ? input.baseline
    : (launches[0]?.id ?? null);
  const selected: CompareSeries[] = rows.map((row, slot) => ({
    launch: row.launch,
    row,
    slot,
    baseline: row.launch.id === baselineId,
    values: row.series ? curve(row.series, input.metric, window) : [],
    stats: row.series ? windowStats(ctx, row.series, window) : null,
  }));
  const { skus, cohorts, censored } = listLaunches(ctx.ds);
  const options = [...cohorts, ...skus, ...(ctx.f.cens ? censored : [])].map((l) =>
    launchRow(ctx, l),
  );
  return {
    selected,
    baseline: selected.find((s) => s.baseline) ?? null,
    window,
    truncated:
      !input.window && shortest && shortest.series!.available < MAX_CURVE_DAYS
        ? { launch: shortest.launch, days: shortest.series!.available }
        : null,
    short: withData
      .filter((r) => r.series!.available < window)
      .map((r) => ({ launch: r.launch, days: r.series!.available })),
    options,
    metric: input.metric,
  };
}

// The rows of the delta table: each metric of every launch against the baseline.
export const DELTA_METRICS = [
  "listingPct",
  "listed",
  "tt50",
  "repeatPct",
  "rapid14",
  "orderFrequency",
  "volume",
  "volumePerStore",
  "passThrough",
] as const;
export type DeltaMetric = (typeof DELTA_METRICS)[number];
// Lower is better for the time to 50 %.
export const LOWER_IS_BETTER: DeltaMetric[] = ["tt50"];
// Shares: their difference is in percentage points.
export const SHARE_METRICS: DeltaMetric[] = ["listingPct", "repeatPct", "rapid14", "passThrough"];

export function metricValue(stats: WindowStats | null, metric: DeltaMetric): number | null {
  if (!stats) return null;
  switch (metric) {
    case "listingPct":
      return stats.listingPct;
    case "listed":
      return stats.listed;
    case "tt50":
      return stats.tt.find((t) => t.level === 50)?.day ?? null;
    case "repeatPct":
      return stats.repeatPct;
    case "rapid14":
      return stats.rapid[0]?.pct ?? null;
    case "orderFrequency":
      return stats.orderFrequency;
    case "volume":
      return stats.volume;
    case "volumePerStore":
      return stats.volumePerStore;
    case "passThrough":
      return stats.passThrough;
  }
}

// The difference against the baseline: percentage points for shares, per cent for the rest
// (days for the time to 50 %).
export function delta(metric: DeltaMetric, value: number | null, base: number | null) {
  if (value === null || base === null) return null;
  if (SHARE_METRICS.includes(metric)) return { kind: "pp" as const, value: (value - base) * 100 };
  if (metric === "tt50") return { kind: "days" as const, value: value - base };
  if (base === 0) return null;
  return { kind: "pct" as const, value: ((value - base) / base) * 100 };
}
export const better = (metric: DeltaMetric, diff: number) =>
  diff === 0 ? 0 : (LOWER_IS_BETTER.includes(metric) ? -diff : diff) > 0 ? 1 : -1;

// ---- Small multiples: listing curves by a group of points ----

export type Panel = { key: string; kind: "region" | "channel" | "grade" | "bw"; value: string };

// Per context: the panels and, for every row, the panels it belongs to (a bit each).
const panelCache = new WeakMap<Context["rowClass"], { panels: Panel[]; mask: Uint8Array }>();
// Per context: the panels' new active points by day from a day 0 (d0|days → per panel).
const panelBases = new WeakMap<Context["rowClass"], Map<string, Int32Array[]>>();

// The panels: the four regions with most active points, C&C, the XL+ and XL grades, with and
// without a backwall — the same for every launch, so the panels can be compared.
function panelData(ctx: Context) {
  const cached = panelCache.get(ctx.rowClass);
  if (cached) return cached;
  const { ds, rowClass } = ctx;
  const { cols } = ds;
  const nStores = ds.dims.store.length;
  const nOrg = ds.dims.org.length;
  const seen = new Uint8Array(nOrg * nStores);
  const count = new Int32Array(nOrg);
  for (let i = 0; i < ds.rows; i++) {
    if (rowClass[i] !== ROW.retail) continue;
    const at = cols.org[i]! * nStores + cols.store[i]!;
    if (!seen[at]) {
      seen[at] = 1;
      count[cols.org[i]!]!++;
    }
  }
  const regions = [...count.keys()]
    .filter((o) => count[o]! > 0)
    .sort((a, b) => count[b]! - count[a]!)
    .slice(0, 4);
  const panels: Panel[] = [
    ...regions.map((o) => ({
      key: `region:${o}`,
      kind: "region" as const,
      value: ds.dims.org[o]!,
    })),
    { key: "channel:cc", kind: "channel", value: "cc" },
    { key: "grade:xl", kind: "grade", value: "XL" },
    { key: "bw:yes", kind: "bw", value: "yes" },
    { key: "bw:no", kind: "bw", value: "no" },
  ];
  // Bits by code: region bits 0–3, then C&C, the top grades, with and without a backwall.
  const orgBits = new Uint8Array(nOrg);
  regions.forEach((o, i) => (orgBits[o] = 1 << i));
  const cc = CHANNEL_GROUPS.indexOf("cc");
  const top = [GRADES.indexOf("XL+"), GRADES.indexOf("XL")];
  const at = regions.length;
  const channelBits = Uint8Array.from(ds.channelGroup, (g) => (g === cc ? 1 << at : 0));
  const gradeBits = Uint8Array.from(ds.grade, (g) => (top.includes(g) ? 1 << (at + 1) : 0));
  const eqBits = Uint8Array.from(ds.backwall, (b) => (b ? 1 << (at + 2) : 1 << (at + 3)));
  const mask = new Uint8Array(ds.rows);
  for (let i = 0; i < ds.rows; i++)
    if (rowClass[i] === ROW.retail)
      mask[i] =
        orgBits[cols.org[i]!]! |
        channelBits[cols.channel[i]!]! |
        gradeBits[cols.grade[i]!]! |
        eqBits[cols.eq1[i]!]!;
  const data = { panels, mask };
  panelCache.set(ctx.rowClass, data);
  return data;
}

export const panelsOf = (ctx: Context) => panelData(ctx).panels;

// Listing, % of each panel's active base, D+1 … D+n: one pass over the window's rows and one
// over the launch's.
export function panelCurves(ctx: Context, series: LaunchSeries, n: number): (number | null)[][] {
  const { ds, promo } = ctx;
  const { cols } = ds;
  const { panels, mask } = panelData(ctx);
  const P = panels.length;
  const nStores = ds.dims.store.length;
  const days = Math.min(n, series.available);
  let bases = panelBases.get(ctx.rowClass);
  if (!bases) panelBases.set(ctx.rowClass, (bases = new Map()));
  const baseKey = `${series.d0}|${days}`;
  let newBase = bases.get(baseKey);
  if (!newBase) {
    newBase = Array.from({ length: P }, () => new Int32Array(days));
    const seen = new Uint8Array(P * nStores);
    for (let i = ds.dayStart[series.d0]!; i < ds.dayStart[series.d0 + days]!; i++) {
      const bits = mask[i]!;
      if (!bits) continue;
      const s = cols.store[i]!;
      const k = cols.day[i]! - series.d0;
      for (let p = 0; p < P; p++)
        if (bits & (1 << p) && !seen[p * nStores + s]) {
          seen[p * nStores + s] = 1;
          newBase[p]![k]!++;
        }
    }
    bases.set(baseKey, newBase);
  }
  const newListed = Array.from({ length: P }, () => new Int32Array(days));
  const seen = new Uint8Array(P * nStores);
  const rows = rowsOf(ds, series.launch.skus);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const bits = mask[i]!;
    if (!bits || cols.qty[i]! <= 0) continue;
    const k = cols.day[i]! - series.d0;
    if (k < 0 || k >= days) continue;
    if (promo >= 0 && ds.mechanic[cols.promo[i]!] !== promo) continue;
    const s = cols.store[i]!;
    for (let p = 0; p < P; p++)
      if (bits & (1 << p) && !seen[p * nStores + s]) {
        seen[p * nStores + s] = 1;
        newListed[p]![k]!++;
      }
  }
  return panels.map((_, p) => {
    const out: (number | null)[] = [];
    let base = 0;
    let listed = 0;
    for (let m = 1; m <= n; m++) {
      if (m > days) {
        out.push(null);
        continue;
      }
      base += newBase![p]![m - 1]!;
      listed += newListed[p]![m - 1]!;
      out.push(base ? (100 * listed) / base : null);
    }
    return out;
  });
}

// ---- «Карточка запуска» ----

// Weekly buckets of the window: listing at the end of each week and the week's volume.
export function weekly(series: LaunchSeries, window: number) {
  const n = Math.min(window, series.available);
  const weeks: {
    week: number;
    days: number;
    listingPct: number | null;
    listed: number;
    volume: number;
    sellIn: number;
  }[] = [];
  let listed = 0;
  for (let start = 0; start < n; start += 7) {
    const end = Math.min(n, start + 7);
    let volume = 0;
    let sellIn = 0;
    for (let k = start; k < end; k++) {
      listed += series.newListed[k]!;
      volume += series.volume[k]!;
      sellIn += series.sellIn[k]!;
    }
    const base = series.base[end - 1]!;
    weeks.push({
      week: start / 7 + 1,
      days: end - start,
      listingPct: base ? listed / base : null,
      listed,
      volume,
      sellIn,
    });
  }
  return weeks;
}

// Weighted distribution (estimate): the volume of all SKUs of the listed points over the volume
// of all active points, in the window.
export function weightedDistribution(ctx: Context, series: LaunchSeries, window: number) {
  const { ds, rowClass } = ctx;
  const n = Math.min(window, series.available);
  const volume = new Float64Array(ds.dims.store.length);
  for (let i = ds.dayStart[series.d0]!; i < ds.dayStart[series.d0 + n]!; i++)
    if (rowClass[i] === ROW.retail) volume[ds.cols.store[i]!]! += ds.cols.qty[i]!;
  let total = 0;
  for (const v of volume) total += v;
  let listed = 0;
  const st = series.stores;
  for (let j = 0; j < st.store.length; j++) if (st.first[j]! < n) listed += volume[st.store[j]!]!;
  return { listed, total, pct: total > 0 ? listed / total : null };
}

// Cannibalisation (estimate, difference in differences): the volume of the mature SKUs of the
// same families in the P days before day 0 and the P days from it, at the points that listed the
// launch in the window and at the active points that did not. P = the window, shorter when the
// data does not go back that far.
export function cannibalisation(ctx: Context, series: LaunchSeries, window: number) {
  const { ds, rowClass } = ctx;
  const n = Math.min(window, series.available);
  const days = Math.min(n, series.d0);
  const families = new Set(series.launch.families);
  const related = new Set(
    ds.skus
      .filter((s) => s.censored && families.has(s.family) && !series.launch.skus.includes(s.code))
      .map((s) => s.code),
  );
  if (days < 7 || !related.size) return null;
  const listedSet = new Uint8Array(ds.dims.store.length);
  const st = series.stores;
  for (let j = 0; j < st.store.length; j++) if (st.first[j]! < n) listedSet[st.store[j]!] = 1;
  const activeAfter = new Uint8Array(ds.dims.store.length);
  const sums = { listedPre: 0, listedPost: 0, otherPre: 0, otherPost: 0 };
  const perStore = new Float64Array(ds.dims.store.length * 2);
  for (let i = ds.dayStart[series.d0 - days]!; i < ds.dayStart[series.d0 + days]!; i++) {
    if (rowClass[i] !== ROW.retail) continue;
    const s = ds.cols.store[i]!;
    const post = ds.cols.day[i]! >= series.d0;
    if (post) activeAfter[s] = 1;
    if (related.has(ds.cols.sku[i]!)) perStore[s * 2 + (post ? 1 : 0)]! += ds.cols.qty[i]!;
  }
  let listedStores = 0;
  let otherStores = 0;
  for (let s = 0; s < ds.dims.store.length; s++) {
    if (listedSet[s]) {
      listedStores++;
      sums.listedPre += perStore[s * 2]!;
      sums.listedPost += perStore[s * 2 + 1]!;
    } else if (activeAfter[s]) {
      otherStores++;
      sums.otherPre += perStore[s * 2]!;
      sums.otherPost += perStore[s * 2 + 1]!;
    }
  }
  const growth = (pre: number, post: number) => (pre > 0 ? post / pre - 1 : null);
  const listedGrowth = growth(sums.listedPre, sums.listedPost);
  const otherGrowth = growth(sums.otherPre, sums.otherPost);
  return {
    days,
    related: [...related].map((c) => ds.skus[c]!.name),
    listedStores,
    otherStores,
    ...sums,
    listedGrowth,
    otherGrowth,
    did: listedGrowth !== null && otherGrowth !== null ? listedGrowth - otherGrowth : null,
    // What the listed points would have bought of the related SKUs had they grown like the
    // others, minus what they bought.
    lost: otherGrowth !== null ? sums.listedPre * (1 + otherGrowth) - sums.listedPost : null,
  };
}

// The promo block: the window's volume by mechanic, and the points that entered through a
// Penetration offer (one on the day of their first purchase) against the others.
export function promoStats(ctx: Context, series: LaunchSeries, window: number) {
  const { ds, rowClass } = ctx;
  const { cols } = ds;
  const n = Math.min(window, series.available);
  const byMechanic = new Float64Array(MECHANICS.length);
  const nStores = ds.dims.store.length;
  const first = new Int16Array(nStores).fill(-1);
  const viaPenetration = new Uint8Array(nStores);
  const firstBw = new Uint8Array(nStores);
  const penetration = MECHANICS.indexOf("penetration");
  const rows = rowsOf(ds, series.launch.skus);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const k = cols.day[i]! - series.d0;
    if (k < 0 || k >= n || rowClass[i] !== ROW.retail) continue;
    const mechanic = ds.mechanic[cols.promo[i]!]!;
    byMechanic[mechanic]! += cols.qty[i]!;
    if (cols.qty[i]! <= 0) continue;
    const s = cols.store[i]!;
    if (first[s] === -1) {
      first[s] = k;
      firstBw[s] = ds.backwall[cols.eq1[i]!]!;
    }
    if (first[s] === k && mechanic === penetration) viaPenetration[s] = 1;
  }
  const st = series.stores;
  const group = { via: { stores: 0, repeat: 0, bw: 0 }, other: { stores: 0, repeat: 0, bw: 0 } };
  for (let j = 0; j < st.store.length; j++) {
    if (st.first[j]! >= n) continue;
    const s = st.store[j]!;
    const g = viaPenetration[s] ? group.via : group.other;
    g.stores++;
    if (st.second[j]! >= 0 && st.second[j]! < n) g.repeat++;
    if (firstBw[s]) g.bw++;
  }
  const total = byMechanic.reduce((a, b) => a + b, 0);
  return {
    total,
    mechanics: MECHANICS.map((m, i) => ({
      mechanic: m as Mechanic,
      volume: byMechanic[i]!,
    })).filter((m) => m.volume !== 0),
    promoShare: total ? (total - byMechanic[MECHANICS.indexOf("none")]!) / total : null,
    via: group.via,
    other: group.other,
  };
}

// Every listed point of the window, for the download.
export function storeList(ctx: Context, series: LaunchSeries, window: number) {
  const { ds, rowClass } = ctx;
  const { cols } = ds;
  const n = Math.min(window, series.available);
  const nStores = ds.dims.store.length;
  const days = new Int32Array(nStores);
  const last = new Int16Array(nStores).fill(-1);
  const volume = new Float64Array(nStores);
  const firstPromo = new Int32Array(nStores).fill(-1);
  const rows = rowsOf(ds, series.launch.skus);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const k = cols.day[i]! - series.d0;
    if (k < 0 || k >= n || rowClass[i] !== ROW.retail) continue;
    if (ctx.promo >= 0 && ds.mechanic[cols.promo[i]!] !== ctx.promo) continue;
    const s = cols.store[i]!;
    volume[s]! += cols.qty[i]!;
    if (cols.qty[i]! <= 0) continue;
    if (last[s] !== k) {
      last[s] = k;
      days[s]!++;
    }
    if (firstPromo[s] === -1) firstPromo[s] = cols.promo[i]!;
  }
  const st = series.stores;
  const out = [];
  for (let j = 0; j < st.store.length; j++) {
    if (st.first[j]! >= n) continue;
    const s = st.store[j]!;
    const row = ds.lastRow[s]!;
    out.push({
      store: ds.dims.store[s]!,
      name: ds.storeName[s]!,
      region: ds.dims.org[cols.org[row]!]!,
      channel: CHANNEL_GROUPS[ds.channelGroup[cols.channel[row]!]!]!,
      grade: ds.dims.grade[cols.grade[row]!]!,
      tsm: ds.dims.tsm[cols.tsm[row]!]!,
      dr: ds.dims.dr[cols.dr[row]!]!,
      firstDay: dayIso(ds, series.d0 + st.first[j]!),
      orders: days[s]!,
      volume: volume[s]!,
      promo: firstPromo[s]! >= 0 ? ds.dims.promo[firstPromo[s]!]! : "",
    });
  }
  return out.sort((a, b) => a.firstDay.localeCompare(b.firstDay) || a.store.localeCompare(b.store));
}

// ---- «Каналы и уровни» ----

export function channelView(ctx: Context, series: LaunchSeries, window: number) {
  const { ds, rowClass } = ctx;
  const { cols } = ds;
  const n = Math.min(window, series.available);
  const sellInKinds = new Float64Array(SELL_IN_KINDS.length);
  const groups = new Float64Array(CHANNEL_GROUPS.length);
  const weeks = Math.ceil(n / 7);
  const groupWeeks = Array.from({ length: weeks }, () => new Float64Array(CHANNEL_GROUPS.length));
  const rows = rowsOf(ds, series.launch.skus);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const raw = cols.day[i]! - series.d0;
    const cls = rowClass[i]!;
    const k = cls === ROW.sellIn && raw < 0 ? 0 : raw;
    if (k < 0 || k >= n) continue;
    if (cls === ROW.sellIn) {
      sellInKinds[ds.sellInKind[cols.channel[i]!]!]! += cols.qty[i]!;
      continue;
    }
    if (cls !== ROW.retail) continue;
    if (ctx.promo >= 0 && ds.mechanic[cols.promo[i]!] !== ctx.promo) continue;
    const g = ds.channelGroup[cols.channel[i]!]!;
    groups[g]! += cols.qty[i]!;
    groupWeeks[Math.floor(k / 7)]![g]! += cols.qty[i]!;
  }
  const stats = windowStats(ctx, series, window);
  return {
    stats,
    passThrough: curve(series, "passThrough", n),
    sellIn: SELL_IN_KINDS.map((kind, i) => ({ kind, volume: sellInKinds[i]! })),
    channels: CHANNEL_GROUPS.map((group, i) => ({ group, volume: groups[i]! })).filter(
      (c) => c.volume !== 0,
    ),
    weeks: groupWeeks.map((w, index) => ({
      week: index + 1,
      channels: CHANNEL_GROUPS.map((group, i) => ({ group, volume: w[i]! })),
    })),
  };
}

// ---- «Исполнение» ----

export function executionView(ctx: Context, series: LaunchSeries, window: number) {
  const regions = cuts(ctx, series, window, "region").filter((r) => r.base > 0);
  const covered = regions.filter((r) => (r.listingPct ?? 0) * 100 >= REGION_COVERAGE_PCT);
  const ranked = [...regions]
    .filter((r) => r.listingPct !== null)
    .sort((a, b) => b.listingPct! - a.listingPct!);
  return {
    regions,
    covered: covered.length,
    best: ranked[0] ?? null,
    worst: ranked.at(-1) ?? null,
    tsm: cuts(ctx, series, window, "tsm").filter((r) => r.base > 0),
    dr: cuts(ctx, series, window, "dr").filter((r) => r.base > 0),
  };
}

export { cuts, cutValue, type CutDim, FAMILIES };
