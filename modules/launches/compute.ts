import type { Dataset } from "./dataset";
import { POINT_FILTERS, rowsKey, type LaunchFilters } from "./filters";
import {
  CHANNEL_GROUPS,
  CHURN_DAYS,
  COVERAGE_STORES,
  EQUIPMENT_CLASSES,
  FAMILIES,
  GRADES,
  LEVELS,
  LISTING_AT,
  MECHANICS,
  MONTH_DAYS,
  RAPID_DAYS,
  RETENTION_MONTHS,
  RUN_RATE_DAYS,
  TT_LEVELS,
  type Family,
} from "./rules";

// The numbers of the section, counted from the dataset for the filters of a request. Day 0 of a
// launch is its first delivery (any level, or the first sell-out by the switch); a window D+N is
// its first N days, day_index 0…N−1. Listing — points with a sale of the SKU with a positive
// quantity in the window (a return lists nobody); the active base — points with a sale of any
// SKU in the same calendar days. Only the final shelf counts: sell-through rows (the sub-dealer
// and the distributor's own operations too with «Суб-дилеры в рознице»), narrowed by the filters
// of the points. Sell-in is never narrowed by them: it is KT&G's shipment, not a point's sale.

// What a row is for the request: left out by the filters, the final shelf, a sub-dealer's or
// technical sale not counted as the shelf, or KT&G's sell-in.
export const ROW = { out: 0, retail: 1, sub: 2, tech: 3, sellIn: 4 } as const;

export type Context = {
  ds: Dataset;
  f: LaunchFilters;
  key: string;
  rowClass: Uint8Array;
  // Days with a sell-through sale of each point, ascending (CSR: the point's days are
  // days[start[s]] … days[start[s + 1] − 1]).
  active: { start: Uint32Array; days: Uint16Array };
  // Sell-through volume of all SKUs per day, and per brand family (FAMILIES, then «other»).
  dayRetail: Float64Array;
  dayFamily: Float64Array[];
  // The promo mechanic the launch's own rows are narrowed to (MECHANICS index), −1 for none.
  promo: number;
  bases: Map<number, Int32Array>;
  series: Map<string, LaunchSeries | null>;
};

// ---- Launches ----

export type LaunchKind = "sku" | "cohort";

export type Launch = {
  // "s:<SKU>", "c:<YYYY-MM-DD of the wave>".
  id: string;
  kind: LaunchKind;
  name: string;
  skus: number[];
  // Day offsets (−1: none): the first delivery at any level, at sell-in, at sell-out.
  d0All: number;
  d0In: number;
  d0Out: number;
  censored: boolean;
  families: Family[];
  // The wave a SKU belongs to (its id), or null.
  wave: string | null;
};

const iso = (ds: Dataset, offset: number) =>
  new Date(Date.parse(`${ds.firstDay}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
export const dayIso = iso;

const minOf = (values: number[]) => {
  const valid = values.filter((v) => v >= 0);
  return valid.length ? Math.min(...valid) : -1;
};

export function listLaunches(ds: Dataset): {
  skus: Launch[];
  cohorts: Launch[];
  censored: Launch[];
} {
  const waveOf = new Map<number, string>();
  const cohorts: Launch[] = ds.waves.map((wave) => {
    const id = `c:${iso(ds, wave.d0)}`;
    for (const s of wave.skus) waveOf.set(s, id);
    const infos = wave.skus.map((s) => ds.skus[s]!);
    return {
      id,
      kind: "cohort" as const,
      name: infos.map((i) => i.name).join(", "),
      skus: wave.skus,
      d0All: wave.d0,
      d0In: minOf(infos.map((i) => i.d0In)),
      d0Out: minOf(infos.map((i) => i.d0Out)),
      censored: false,
      families: [...new Set(infos.map((i) => i.family))],
      wave: id,
    };
  });
  const all: Launch[] = ds.skus
    .filter((s) => s.d0 >= 0)
    .sort((a, b) => a.d0 - b.d0 || a.name.localeCompare(b.name, "ru"))
    .map((s) => ({
      id: `s:${s.name}`,
      kind: "sku" as const,
      name: s.name,
      skus: [s.code],
      d0All: s.d0,
      d0In: s.d0In,
      d0Out: s.d0Out,
      censored: s.censored,
      families: [s.family],
      wave: waveOf.get(s.code) ?? null,
    }));
  return {
    skus: all.filter((l) => !l.censored),
    cohorts,
    censored: all.filter((l) => l.censored),
  };
}

export function findLaunch(ds: Dataset, id: string): Launch | null {
  const { skus, cohorts, censored } = listLaunches(ds);
  return [...skus, ...cohorts, ...censored].find((l) => l.id === id) ?? null;
}

export const launchD0 = (launch: Launch, mode: LaunchFilters["d0"]) =>
  mode === "out" ? launch.d0Out : launch.d0All;

// ---- The request's context ----

export function makeContext(ds: Dataset, f: LaunchFilters): Context {
  const { cols } = ds;
  const nChannel = ds.dims.channel.length;
  const ok = (size: number, test: (code: number) => boolean) => {
    const table = new Uint8Array(size);
    for (let c = 0; c < size; c++) table[c] = test(c) ? 1 : 0;
    return table;
  };
  const regionOk = ok(ds.dims.org.length, (o) => !f.region || ds.dims.org[o] === f.region);
  const channelOk = ok(
    nChannel,
    (c) => !f.channel || CHANNEL_GROUPS[ds.channelGroup[c]!] === f.channel,
  );
  const gradeOk = ok(ds.dims.grade.length, (g) =>
    !f.grade ? true : f.grade === "na" ? ds.grade[g] === -1 : GRADES[ds.grade[g]!] === f.grade,
  );
  const eqOk = ok(
    ds.dims.eq1.length,
    (e) =>
      (!f.bw || (f.bw === "yes") === (ds.backwall[e] === 1)) &&
      (!f.eq || EQUIPMENT_CLASSES[ds.eqClass[e]!] === f.eq),
  );
  const tsmOk = ok(ds.dims.tsm.length, (t) => !f.tsm || ds.dims.tsm[t] === f.tsm);
  const drOk = ok(ds.dims.dr.length, (d) => !f.dr || ds.dims.dr[d] === f.dr);
  const sellIn = LEVELS.indexOf("sellIn");
  const sub = LEVELS.indexOf("subDealer");
  const tech = LEVELS.indexOf("technical");
  const levelClass = Uint8Array.from(ds.level, (l) =>
    l === sellIn
      ? ROW.sellIn
      : l === sub
        ? f.sub
          ? ROW.retail
          : ROW.sub
        : l === tech
          ? f.sub
            ? ROW.retail
            : ROW.tech
          : ROW.retail,
  );
  const narrowed = POINT_FILTERS.some((k) => f[k] !== null);

  const rows = ds.rows;
  const rowClass = new Uint8Array(rows);
  const nStores = ds.dims.store.length;
  const count = new Uint32Array(nStores + 1);
  const last = new Int32Array(nStores).fill(-1);
  const dayRetail = new Float64Array(ds.days);
  const dayFamily = Array.from({ length: FAMILIES.length + 1 }, () => new Float64Array(ds.days));
  for (let i = 0; i < rows; i++) {
    const lc = levelClass[cols.org[i]! * nChannel + cols.channel[i]!]!;
    let cls: number = lc;
    if (
      lc !== ROW.sellIn &&
      narrowed &&
      !(
        regionOk[cols.org[i]!] &&
        channelOk[cols.channel[i]!] &&
        gradeOk[cols.grade[i]!] &&
        eqOk[cols.eq1[i]!] &&
        tsmOk[cols.tsm[i]!] &&
        drOk[cols.dr[i]!]
      )
    )
      cls = ROW.out;
    rowClass[i] = cls;
    if (cls === ROW.retail) {
      const s = cols.store[i]!;
      const d = cols.day[i]!;
      if (last[s] !== d) {
        last[s] = d;
        count[s + 1]!++;
      }
      const q = cols.qty[i]!;
      dayRetail[d]! += q;
      dayFamily[ds.family[cols.sku[i]!]!]![d]! += q;
    }
  }
  for (let s = 1; s <= nStores; s++) count[s]! += count[s - 1]!;
  const days = new Uint16Array(count[nStores]!);
  const fill = count.slice(0, nStores);
  last.fill(-1);
  for (let i = 0; i < rows; i++) {
    if (rowClass[i] !== ROW.retail) continue;
    const s = cols.store[i]!;
    const d = cols.day[i]!;
    if (last[s] !== d) {
      last[s] = d;
      days[fill[s]!++] = d;
    }
  }
  return {
    ds,
    f,
    key: rowsKey(f),
    rowClass,
    active: { start: count, days },
    dayRetail,
    dayFamily,
    promo: f.promo ? MECHANICS.indexOf(f.promo) : -1,
    bases: new Map(),
    series: new Map(),
  };
}

// The active base of the windows that start on day `d0`: entry n − 1 is the number of points
// with a sell-through sale of any SKU in days d0 … d0 + n − 1.
export function baseCurve(ctx: Context, d0: number): Int32Array {
  const cached = ctx.bases.get(d0);
  if (cached) return cached;
  const length = Math.max(0, ctx.ds.days - d0);
  const curve = new Int32Array(length);
  const { start, days } = ctx.active;
  const nStores = start.length - 1;
  for (let s = 0; s < nStores; s++) {
    let lo = start[s]!;
    let hi = start[s + 1]!;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (days[mid]! < d0) lo = mid + 1;
      else hi = mid;
    }
    if (lo < start[s + 1]!) curve[days[lo]! - d0]!++;
  }
  for (let k = 1; k < length; k++) curve[k]! += curve[k - 1]!;
  ctx.bases.set(d0, curve);
  return curve;
}

// ---- A launch's life, day by day ----

export type LaunchSeries = {
  launch: Launch;
  d0: number;
  // Days from day 0 to the last day of the data, inclusive.
  available: number;
  // Per day_index: points with their first purchase, their second and third distinct day of
  // purchase; points buying that day; sell-through volume (returns included); sell-in (shipments
  // before day 0 on day 0); sub-dealer and technical sales not counted as the shelf.
  newListed: Int32Array;
  second: Int32Array;
  third: Int32Array;
  buyers: Int32Array;
  volume: Float64Array;
  sellIn: Float64Array;
  subDealer: Float64Array;
  technical: Float64Array;
  // Every listed point: its code, day_index of its first, second, third purchase (−1 none), the
  // quantity of its first day, and the months after it it bought again (bit m−1 for M+m).
  stores: {
    store: Uint32Array;
    first: Int16Array;
    second: Int16Array;
    third: Int16Array;
    firstQty: Float64Array;
    retention: Uint8Array;
  };
  base: Int32Array;
};

const merged = new WeakMap<Dataset, Map<string, Uint32Array>>();
export function rowsOf(ds: Dataset, skus: number[]): Uint32Array {
  if (skus.length === 1) return ds.skuRows[skus[0]!]!;
  let cache = merged.get(ds);
  if (!cache) merged.set(ds, (cache = new Map()));
  const key = [...skus].sort((a, b) => a - b).join(",");
  let rows = cache.get(key);
  if (!rows) {
    const total = skus.reduce((sum, s) => sum + ds.skuRows[s]!.length, 0);
    rows = new Uint32Array(total);
    let at = 0;
    for (const s of skus) {
      rows.set(ds.skuRows[s]!, at);
      at += ds.skuRows[s]!.length;
    }
    // Row order is day order.
    rows.sort();
    cache.set(key, rows);
  }
  return rows;
}

export function launchSeries(ctx: Context, launch: Launch): LaunchSeries | null {
  if (ctx.series.has(launch.id)) return ctx.series.get(launch.id)!;
  const d0 = launchD0(launch, ctx.f.d0);
  const result = d0 < 0 ? null : countSeries(ctx, launch, d0);
  ctx.series.set(launch.id, result);
  return result;
}

function countSeries(ctx: Context, launch: Launch, d0: number): LaunchSeries {
  const { ds, rowClass, promo } = ctx;
  const { cols } = ds;
  const L = ds.days - d0;
  const newListed = new Int32Array(L);
  const second = new Int32Array(L);
  const third = new Int32Array(L);
  const buyers = new Int32Array(L);
  const volume = new Float64Array(L);
  const sellIn = new Float64Array(L);
  const subDealer = new Float64Array(L);
  const technical = new Float64Array(L);
  const nStores = ds.dims.store.length;
  const first = new Int16Array(nStores).fill(-1);
  const sec = new Int16Array(nStores).fill(-1);
  const thr = new Int16Array(nStores).fill(-1);
  const lastDay = new Int16Array(nStores).fill(-1);
  const firstQty = new Float64Array(nStores);
  const listed: number[] = [];
  // Retention: a purchase in month m after the point's own first (days 30m … 30m + 29 after
  // it). Rows come in day order, so the first purchase is known by then.
  const retention = new Uint8Array(nStores);
  const months = RETENTION_MONTHS.length;
  const rows = rowsOf(ds, launch.skus);
  const { day, qty, store, promo: promoCol } = cols;
  const mechanic = ds.mechanic;
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const k = day[i]! - d0;
    const cls = rowClass[i]!;
    const q = qty[i]!;
    if (cls === ROW.sellIn) {
      sellIn[k < 0 ? 0 : k]! += q;
      continue;
    }
    if (k < 0 || cls === ROW.out) continue;
    if (promo >= 0 && mechanic[promoCol[i]!] !== promo) continue;
    if (cls === ROW.sub) {
      subDealer[k]! += q;
      continue;
    }
    if (cls === ROW.tech) {
      technical[k]! += q;
      continue;
    }
    volume[k]! += q;
    if (q <= 0) continue;
    const s = store[i]!;
    if (first[s] === -1) {
      first[s] = k;
      lastDay[s] = k;
      firstQty[s] = q;
      newListed[k]!++;
      buyers[k]!++;
      listed.push(s);
    } else if (lastDay[s] !== k) {
      lastDay[s] = k;
      buyers[k]!++;
      const m = Math.floor((k - first[s]!) / MONTH_DAYS);
      if (m >= 1 && m <= months) retention[s]! |= 1 << (m - 1);
      if (sec[s] === -1) {
        sec[s] = k;
        second[k]!++;
      } else if (thr[s] === -1) {
        thr[s] = k;
        third[k]!++;
      }
    } else if (first[s] === k) firstQty[s]! += q;
  }
  const stores = {
    store: Uint32Array.from(listed),
    first: Int16Array.from(listed, (s) => first[s]!),
    second: Int16Array.from(listed, (s) => sec[s]!),
    third: Int16Array.from(listed, (s) => thr[s]!),
    firstQty: Float64Array.from(listed, (s) => firstQty[s]!),
    retention: Uint8Array.from(listed, (s) => retention[s]!),
  };
  return {
    launch,
    d0,
    available: L,
    newListed,
    second,
    third,
    buyers,
    volume,
    sellIn,
    subDealer,
    technical,
    stores,
    base: baseCurve(ctx, d0),
  };
}

// ---- Numbers of a window ----

export type WindowStats = {
  window: number;
  // The window is inside the data (else the numbers are of the days there are: `days`).
  complete: boolean;
  days: number;
  listed: number;
  base: number;
  listingPct: number | null;
  repeat2: number;
  repeat3: number;
  repeatPct: number | null;
  volume: number;
  sellIn: number;
  subDealer: number;
  technical: number;
  passThrough: number | null;
  stockInTrade: number;
  volumePerStore: number | null;
  orderFrequency: number | null;
  firstOrderMean: number | null;
  firstOrderMedian: number | null;
  // Rapid order within RAPID_DAYS: of the points that had that many days after their first
  // purchase inside the window.
  rapid: { days: number; count: number; of: number; pct: number | null }[];
  medianToSecond: number | null;
  // Days to 25/50/75 % of the active base; null: not reached in the window.
  tt: { level: number; day: number | null }[];
  daysToStores: { stores: number; day: number | null }[];
  listingAt: { day: number; pct: number | null; stores: number | null; base: number | null }[];
  peak: { pct: number; day: number } | null;
  runRate: { days: number; volume: number; month: number } | null;
  market: number;
  familyVolume: number;
  portfolioShare: number | null;
  familyShare: number | null;
  retention: { month: number; count: number; of: number; pct: number | null }[];
  churn: { count: number; of: number; pct: number | null };
};

const sum = (array: ArrayLike<number>, from: number, to: number) => {
  let total = 0;
  for (let k = Math.max(0, from); k < Math.min(to, array.length); k++) total += array[k]!;
  return total;
};
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const share = (a: number, b: number) => (b > 0 ? a / b : null);

// Cumulative listed points of the windows D+1 … D+n.
export function cumulative(array: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(Math.min(n, array.length));
  let total = 0;
  for (let k = 0; k < out.length; k++) out[k] = total += array[k]!;
  return out;
}

export function windowStats(ctx: Context, series: LaunchSeries, window: number): WindowStats {
  const L = series.available;
  const n = Math.min(window, L);
  const listedCurve = cumulative(series.newListed, n);
  const listed = n ? listedCurve[n - 1]! : 0;
  const base = n ? series.base[n - 1]! : 0;
  const repeat2 = sum(series.second, 0, n);
  const repeat3 = sum(series.third, 0, n);
  const volume = sum(series.volume, 0, n);
  const sellIn = sum(series.sellIn, 0, n);
  const st = series.stores;
  const inWindow: number[] = [];
  for (let j = 0; j < st.first.length; j++) if (st.first[j]! < n) inWindow.push(j);
  const firstQty = inWindow.map((j) => st.firstQty[j]!);
  const toSecond = inWindow
    .filter((j) => st.second[j]! >= 0 && st.second[j]! < n)
    .map((j) => st.second[j]! - st.first[j]!);
  const pctAt = (m: number) =>
    series.base[m - 1]! ? listedCurveAt(series, m) / series.base[m - 1]! : 0;
  const tt = TT_LEVELS.map((level) => {
    for (let m = 1; m <= n; m++) if (pctAt(m) * 100 >= level) return { level, day: m };
    return { level, day: null };
  });
  const daysToStores = COVERAGE_STORES.map((stores) => {
    for (let m = 1; m <= n; m++) if (listedCurve[m - 1]! >= stores) return { stores, day: m };
    return { stores, day: null };
  });
  let peak: WindowStats["peak"] = null;
  for (let m = 1; m <= n; m++) {
    const pct = pctAt(m);
    if (!peak || pct > peak.pct) peak = { pct, day: m };
  }
  const runDays = Math.min(RUN_RATE_DAYS, n);
  const runVolume = sum(series.volume, n - runDays, n);
  const market = sum(ctx.dayRetail, series.d0, series.d0 + n);
  const families = series.launch.families.map((f) =>
    f === "other" ? FAMILIES.length : FAMILIES.indexOf(f),
  );
  const familyVolume = families.reduce(
    (t, f) => t + sum(ctx.dayFamily[f]!, series.d0, series.d0 + n),
    0,
  );
  return {
    window,
    complete: L >= window,
    days: n,
    listed,
    base,
    listingPct: share(listed, base),
    repeat2,
    repeat3,
    repeatPct: share(repeat2, listed),
    volume,
    sellIn,
    subDealer: sum(series.subDealer, 0, n),
    technical: sum(series.technical, 0, n),
    passThrough: share(volume, sellIn),
    stockInTrade: sellIn - volume,
    volumePerStore: share(volume, listed),
    orderFrequency: share(sum(series.buyers, 0, n), listed),
    firstOrderMean: firstQty.length ? firstQty.reduce((a, b) => a + b, 0) / firstQty.length : null,
    firstOrderMedian: median(firstQty),
    rapid: RAPID_DAYS.map((days) => {
      const eligible = inWindow.filter((j) => st.first[j]! <= n - 1 - days);
      const count = eligible.filter(
        (j) => st.second[j]! >= 0 && st.second[j]! - st.first[j]! <= days,
      ).length;
      return { days, count, of: eligible.length, pct: share(count, eligible.length) };
    }),
    medianToSecond: median(toSecond),
    tt,
    daysToStores,
    listingAt: LISTING_AT.map((day) =>
      day <= L
        ? {
            day,
            pct: share(listedCurveAt(series, day), series.base[day - 1]!),
            stores: listedCurveAt(series, day),
            base: series.base[day - 1]!,
          }
        : { day, pct: null, stores: null, base: null },
    ),
    peak,
    runRate: runDays
      ? { days: runDays, volume: runVolume, month: (runVolume / runDays) * MONTH_DAYS }
      : null,
    market,
    familyVolume,
    portfolioShare: share(volume, market),
    familyShare: share(volume, familyVolume),
    retention: RETENTION_MONTHS.map((month) => {
      const observed = inWindow.filter((j) => st.first[j]! + MONTH_DAYS * (month + 1) - 1 <= L - 1);
      const count = observed.filter((j) => st.retention[j]! & (1 << (month - 1))).length;
      return { month, count, of: observed.length, pct: share(count, observed.length) };
    }),
    churn: (() => {
      const observed = inWindow.filter((j) => st.first[j]! <= L - 1 - CHURN_DAYS);
      const count = observed.filter((j) => st.second[j]! < 0).length;
      return { count, of: observed.length, pct: share(count, observed.length) };
    })(),
  };
}

// Listed points of the window D+m (cumulative first purchases up to day_index m − 1).
const prefix = new WeakMap<Int32Array, Float64Array>();
export function listedCurveAt(series: LaunchSeries, m: number) {
  let curve = prefix.get(series.newListed);
  if (!curve)
    prefix.set(series.newListed, (curve = cumulative(series.newListed, series.available)));
  return m >= 1 && m <= curve.length ? curve[m - 1]! : 0;
}

// ---- Curves for the charts ----

export const CURVE_METRICS = [
  "listingPct",
  "listed",
  "volumeCum",
  "volumeDaily",
  "repeatPct",
  "passThrough",
] as const;
export type CurveMetric = (typeof CURVE_METRICS)[number];

// Values for D+1 … D+n; null where the launch has no data yet (never a zero for that).
export function curve(series: LaunchSeries, metric: CurveMetric, n: number): (number | null)[] {
  const out: (number | null)[] = [];
  let listed = 0;
  let second = 0;
  let volume = 0;
  let sellIn = 0;
  for (let m = 1; m <= n; m++) {
    const k = m - 1;
    if (k >= series.available) {
      out.push(null);
      continue;
    }
    listed += series.newListed[k]!;
    second += series.second[k]!;
    volume += series.volume[k]!;
    sellIn += series.sellIn[k]!;
    const base = series.base[k]!;
    switch (metric) {
      case "listingPct":
        out.push(base ? (100 * listed) / base : null);
        break;
      case "listed":
        out.push(listed);
        break;
      case "volumeCum":
        out.push(volume);
        break;
      case "volumeDaily":
        out.push(series.volume[k]!);
        break;
      case "repeatPct":
        out.push(listed ? (100 * second) / listed : null);
        break;
      case "passThrough":
        out.push(sellIn ? (100 * volume) / sellIn : null);
        break;
    }
  }
  return out;
}

// ---- Cuts: listing, repeat and volume by a dimension of the point ----

export const CUT_DIMS = ["region", "channel", "grade", "bw", "eq", "tsm", "dr"] as const;
export type CutDim = (typeof CUT_DIMS)[number];

export type CutRow = {
  // The group's code for its label (see cutLabel).
  code: number;
  listed: number;
  base: number;
  listingPct: number | null;
  repeat2: number;
  repeatPct: number | null;
  volume: number;
};

// The group of a row in a dimension, and how many groups there are.
function grouping(ds: Dataset, dim: CutDim): { size: number; of: (row: number) => number } {
  const { cols } = ds;
  switch (dim) {
    case "region":
      return { size: ds.dims.org.length, of: (i) => cols.org[i]! };
    case "channel":
      return { size: CHANNEL_GROUPS.length, of: (i) => ds.channelGroup[cols.channel[i]!]! };
    case "grade":
      return { size: GRADES.length + 1, of: (i) => ds.grade[cols.grade[i]!]! + 1 };
    case "bw":
      return { size: 2, of: (i) => ds.backwall[cols.eq1[i]!]! };
    case "eq":
      return { size: EQUIPMENT_CLASSES.length, of: (i) => ds.eqClass[cols.eq1[i]!]! };
    case "tsm":
      return { size: ds.dims.tsm.length, of: (i) => cols.tsm[i]! };
    case "dr":
      return { size: ds.dims.dr.length, of: (i) => cols.dr[i]! };
  }
}

// A point is in a group by the attribute of its row (attributes may change between months: a
// point may be counted in two groups).
export function cuts(ctx: Context, series: LaunchSeries, window: number, dim: CutDim): CutRow[] {
  const { ds, rowClass, promo } = ctx;
  const { cols } = ds;
  const { size, of } = grouping(ds, dim);
  const nStores = ds.dims.store.length;
  const n = Math.min(window, series.available);
  const seen = new Uint8Array(size * nStores);
  const base = new Int32Array(size);
  const from = ds.dayStart[series.d0]!;
  const to = ds.dayStart[series.d0 + n]!;
  for (let i = from; i < to; i++) {
    if (rowClass[i] !== ROW.retail) continue;
    const at = of(i) * nStores + cols.store[i]!;
    if (!seen[at]) {
      seen[at] = 1;
      base[of(i)]!++;
    }
  }
  const last = new Int16Array(size * nStores).fill(-1);
  const repeated = new Uint8Array(size * nStores);
  const listed = new Int32Array(size);
  const repeat2 = new Int32Array(size);
  const volume = new Float64Array(size);
  const rows = rowsOf(ds, series.launch.skus);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const k = cols.day[i]! - series.d0;
    if (k < 0 || k >= n || rowClass[i] !== ROW.retail) continue;
    if (promo >= 0 && ds.mechanic[cols.promo[i]!] !== promo) continue;
    const g = of(i);
    volume[g]! += cols.qty[i]!;
    if (cols.qty[i]! <= 0) continue;
    const at = g * nStores + cols.store[i]!;
    if (last[at] === -1) {
      last[at] = k;
      listed[g]!++;
    } else if (last[at] !== k) {
      last[at] = k;
      if (!repeated[at]) {
        repeated[at] = 1;
        repeat2[g]!++;
      }
    }
  }
  const out: CutRow[] = [];
  for (let g = 0; g < size; g++) {
    if (!base[g] && !listed[g] && !volume[g]) continue;
    out.push({
      code: g,
      listed: listed[g]!,
      base: base[g]!,
      listingPct: share(listed[g]!, base[g]!),
      repeat2: repeat2[g]!,
      repeatPct: share(repeat2[g]!, listed[g]!),
      volume: volume[g]!,
    });
  }
  return out.sort((a, b) => b.base - a.base);
}

// The raw label of a group (a dictionary value, a code of the rules); the page translates the
// rules' codes.
export function cutValue(ds: Dataset, dim: CutDim, code: number): string {
  switch (dim) {
    case "region":
      return ds.dims.org[code] ?? "";
    case "channel":
      return CHANNEL_GROUPS[code] ?? "";
    case "grade":
      return code === 0 ? "na" : GRADES[code - 1]!;
    case "bw":
      return code ? "yes" : "no";
    case "eq":
      return EQUIPMENT_CLASSES[code] ?? "";
    case "tsm":
      return ds.dims.tsm[code] ?? "";
    case "dr":
      return ds.dims.dr[code] ?? "";
  }
}
