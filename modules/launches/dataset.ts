import type { DecodedMonth } from "./codec";
import {
  CHANNEL_GROUPS,
  channelGroup,
  COHORT_GAP_DAYS,
  equipmentClass,
  EQUIPMENT_CLASSES,
  FAMILIES,
  familyOf,
  gradeOf,
  GRADES,
  hasBackwall,
  LEVELS,
  levelOf,
  MECHANICS,
  mechanicOf,
  sellInKind,
  SELL_IN_KINDS,
} from "./rules";

// All uploaded months in memory, ready to be counted: a row per point × SKU × delivery date in
// day order, each column a typed array of codes into its dictionary, and what every code means
// for the rules (the level of an organisation × channel, the brand family of a SKU…). Built once
// per version of the data (see load.ts) and then only read: every page counts its numbers from it
// with the filters of the request. 1,68 million rows take about 30 MB.

// Codes up to 255 take a byte, up to 65 535 two.
type Codes = Uint8Array | Uint16Array | Uint32Array;
const codes = (size: number, length: number): Codes =>
  size <= 0xff
    ? new Uint8Array(length)
    : size <= 0xffff
      ? new Uint16Array(length)
      : new Uint32Array(length);

export const DIMENSIONS = [
  "store",
  "sku",
  "org",
  "channel",
  "grade",
  "eq1",
  "tsm",
  "dr",
  "promo",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export type SkuInfo = {
  code: number;
  name: string;
  family: (typeof FAMILIES)[number] | "other";
  // Day offsets from the first day of the data (−1: never). d0: the first delivery at any level.
  d0: number;
  d0In: number;
  d0Out: number;
  // The first day of the data: the history is cut on the left, this is no launch.
  censored: boolean;
  sellIn: number;
  sellOut: number;
};

export type Wave = {
  // The first day 0 of the wave (any level).
  d0: number;
  skus: number[];
};

export type Dataset = {
  key: string;
  rows: number;
  // The first and the last day of the data (YYYY-MM-DD); `days` from the first to the last
  // inclusive. Row days are offsets from `firstDay`.
  firstDay: string;
  lastDay: string;
  days: number;
  dims: Record<Dimension, string[]>;
  // The latest name of each point (store code).
  storeName: string[];
  cols: Record<Dimension, Codes> & { day: Uint16Array; qty: Int32Array | Float64Array };
  // Row index where each day starts (days + 1 entries).
  dayStart: Uint32Array;
  // Rows of each SKU, in day order.
  skuRows: Uint32Array[];
  // What the codes mean.
  level: Uint8Array; // [org * channels + channel] → LEVELS index
  channelGroup: Uint8Array; // channel → CHANNEL_GROUPS index
  sellInKind: Uint8Array; // channel → SELL_IN_KINDS index
  backwall: Uint8Array; // eq1 → 1 when the point has a backwall
  eqClass: Uint8Array; // eq1 → EQUIPMENT_CLASSES index
  grade: Int8Array; // grade → GRADES index, −1 not given
  mechanic: Uint8Array; // promo → MECHANICS index
  family: Uint8Array; // sku → FAMILIES index, FAMILIES.length for other
  skus: SkuInfo[];
  waves: Wave[];
  // The last row of each point (its latest attributes).
  lastRow: Uint32Array;
  quality: {
    unknownChannels: { value: string; rows: number }[];
    // Points with more than one name, and names given to more than one point.
    storesWithNames: { store: string; names: string[] }[];
    namesWithStores: { name: string; stores: string[] }[];
  };
  bytes: number;
};

export const dayNumber = (iso: string) =>
  Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
export const isoOfNumber = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

const COLUMN_OF: Record<Dimension, keyof DecodedMonth["codes"]> = {
  store: "store",
  sku: "sku",
  org: "org",
  channel: "channel",
  grade: "grade",
  eq1: "eq1",
  tsm: "tsm",
  dr: "dr",
  promo: "promo",
};

// Builds the dataset from the months, given one at a time in month order (each month's rows are
// all inside its month, see parse.ts), so that only one decoded month is in memory besides it.
export async function buildDataset(
  key: string,
  months: { month: string; rows: number }[],
  decode: (month: string) => Promise<DecodedMonth>,
): Promise<Dataset | null> {
  const ordered = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const total = ordered.reduce((sum, m) => sum + m.rows, 0);
  if (!ordered.length || total === 0) return null;

  // Global dictionaries: a month's codes are mapped onto them.
  const global = Object.fromEntries(
    DIMENSIONS.map((d) => [d, new Map<string, number>()]),
  ) as Record<Dimension, Map<string, number>>;
  const names = new Map<string, number>();
  // Columns as 16-bit codes, narrowed to a byte at the end where the dictionary is small.
  const wide = Object.fromEntries(DIMENSIONS.map((d) => [d, new Uint16Array(total)])) as Record<
    Dimension,
    Uint16Array
  >;
  const day = new Uint16Array(total);
  const qtyAll = new Float64Array(total);
  const nameOfRow = new Uint16Array(total);
  const startDay = dayNumber(`${ordered[0]!.month}-01`);
  let at = 0;
  let firstOffset = Infinity;
  let lastOffset = -1;
  for (const meta of ordered) {
    const month = await decode(meta.month);
    const map = (d: Dimension) =>
      month.dims[COLUMN_OF[d]].map((value) => {
        let code = global[d].get(value);
        if (code === undefined) {
          code = global[d].size;
          if (code > 0xffff) throw new Error(`launches: too many values of ${d}`);
          global[d].set(value, code);
        }
        return code;
      });
    const maps = Object.fromEntries(DIMENSIONS.map((d) => [d, map(d)])) as Record<
      Dimension,
      number[]
    >;
    const nameMap = month.dims.client.map((value) => {
      let code = names.get(value);
      if (code === undefined) {
        code = names.size;
        if (code > 0xffff) throw new Error("launches: too many point names");
        names.set(value, code);
      }
      return code;
    });
    const offset = dayNumber(`${month.month}-01`) - startDay;
    // Counting sort of the month's rows by day.
    const counts = new Uint32Array(33);
    for (let i = 0; i < month.rows; i++) counts[month.day[i]! + 1]!++;
    for (let d = 1; d < 33; d++) counts[d]! += counts[d - 1]!;
    for (let i = 0; i < month.rows; i++) {
      const j = at + counts[month.day[i]!]!++;
      for (const d of DIMENSIONS) wide[d][j] = maps[d][month.codes[COLUMN_OF[d]][i]!]!;
      nameOfRow[j] = nameMap[month.codes.client[i]!]!;
      const off = offset + month.day[i]! - 1;
      day[j] = off;
      if (off < firstOffset) firstOffset = off;
      if (off > lastOffset) lastOffset = off;
      qtyAll[j] = month.qty[i]!;
    }
    at += month.rows;
  }
  const rows = at;
  // Day offsets from the first day of the data, not of its first month.
  if (firstOffset > 0) for (let i = 0; i < rows; i++) day[i]! -= firstOffset;
  const days = lastOffset - firstOffset + 1;
  const firstDay = isoOfNumber(startDay + firstOffset);
  const lastDay = isoOfNumber(startDay + lastOffset);

  const dims = Object.fromEntries(DIMENSIONS.map((d) => [d, [...global[d].keys()]])) as Record<
    Dimension,
    string[]
  >;
  const cols = {} as Dataset["cols"];
  for (const d of DIMENSIONS) {
    const narrow = codes(dims[d].length, rows);
    narrow.set(wide[d].subarray(0, rows));
    cols[d] = narrow;
  }
  cols.day = day.subarray(0, rows);
  const whole = qtyAll.every((q, i) => i >= rows || (Number.isInteger(q) && Math.abs(q) < 2 ** 31));
  cols.qty = whole ? Int32Array.from(qtyAll.subarray(0, rows)) : qtyAll.slice(0, rows);

  const dayStart = new Uint32Array(days + 1);
  for (let i = 0; i < rows; i++) dayStart[day[i]! + 1]!++;
  for (let d = 1; d <= days; d++) dayStart[d]! += dayStart[d - 1]!;

  const nSku = dims.sku.length;
  const skuCount = new Uint32Array(nSku);
  for (let i = 0; i < rows; i++) skuCount[cols.sku[i]!]!++;
  const skuRows = Array.from(skuCount, (n) => new Uint32Array(n));
  const fill = new Uint32Array(nSku);
  for (let i = 0; i < rows; i++) {
    const s = cols.sku[i]!;
    skuRows[s]![fill[s]!++] = i;
  }

  const nChannel = dims.channel.length;
  const level = new Uint8Array(dims.org.length * nChannel);
  dims.org.forEach((org, o) =>
    dims.channel.forEach((channel, c) => {
      level[o * nChannel + c] = LEVELS.indexOf(levelOf(org, channel));
    }),
  );
  const groups = dims.channel.map((c) => channelGroup(c));
  const channelGroupCode = Uint8Array.from(groups, (g) => CHANNEL_GROUPS.indexOf(g.group));
  const sellInKindCode = Uint8Array.from(groups, (g) => SELL_IN_KINDS.indexOf(sellInKind(g.group)));
  const backwall = Uint8Array.from(dims.eq1, (e) => (hasBackwall(e) ? 1 : 0));
  const eqClass = Uint8Array.from(dims.eq1, (e) => EQUIPMENT_CLASSES.indexOf(equipmentClass(e)));
  const grade = Int8Array.from(dims.grade, (g) => {
    const found = gradeOf(g);
    return found ? GRADES.indexOf(found) : -1;
  });
  const mechanic = Uint8Array.from(dims.promo, (p) => MECHANICS.indexOf(mechanicOf(p)));
  const familyCode = Uint8Array.from(dims.sku, (s) => {
    const f = familyOf(s);
    return f === "other" ? FAMILIES.length : FAMILIES.indexOf(f);
  });

  // Per SKU: its first days and its totals by level; per point: its last row and names.
  const skus: SkuInfo[] = dims.sku.map((name, code) => ({
    code,
    name,
    family: familyOf(name),
    d0: -1,
    d0In: -1,
    d0Out: -1,
    censored: false,
    sellIn: 0,
    sellOut: 0,
  }));
  const lastRow = new Uint32Array(dims.store.length);
  const unknown = new Map<number, number>();
  const sellInLevel = LEVELS.indexOf("sellIn");
  for (let i = 0; i < rows; i++) {
    const info = skus[cols.sku[i]!]!;
    const lvl = level[cols.org[i]! * nChannel + cols.channel[i]!]!;
    if (info.d0 < 0) info.d0 = day[i]!;
    if (lvl === sellInLevel) {
      if (info.d0In < 0) info.d0In = day[i]!;
      info.sellIn += cols.qty[i]!;
    } else {
      if (info.d0Out < 0) info.d0Out = day[i]!;
      info.sellOut += cols.qty[i]!;
    }
    lastRow[cols.store[i]!] = i;
    if (!groups[cols.channel[i]!]!.known)
      unknown.set(cols.channel[i]!, (unknown.get(cols.channel[i]!) ?? 0) + 1);
  }
  for (const info of skus) info.censored = info.d0 === 0;

  // Launch waves: SKUs (not cut on the left) whose day 0 is within COHORT_GAP_DAYS of the wave's
  // first one.
  const waves: Wave[] = [];
  for (const info of skus
    .filter((s) => !s.censored && s.d0 >= 0)
    .sort((a, b) => a.d0 - b.d0 || a.name.localeCompare(b.name))) {
    const last = waves.at(-1);
    if (last && info.d0 - last.d0 <= COHORT_GAP_DAYS) last.skus.push(info.code);
    else waves.push({ d0: info.d0, skus: [info.code] });
  }

  // Names: the latest of each point; points with several names and names with several points.
  const nameList = [...names.keys()];
  const storeName = Array.from(dims.store, (_, s) => nameList[nameOfRow[lastRow[s]!]!] ?? "");
  const namesOfStore = new Map<number, Set<number>>();
  const storesOfName = new Map<number, Set<number>>();
  for (let i = 0; i < rows; i++) {
    const s = cols.store[i]!;
    const n = nameOfRow[i]!;
    let a = namesOfStore.get(s);
    if (!a) namesOfStore.set(s, (a = new Set()));
    a.add(n);
    let b = storesOfName.get(n);
    if (!b) storesOfName.set(n, (b = new Set()));
    b.add(s);
  }
  const storesWithNames = [...namesOfStore]
    .filter(([, set]) => set.size > 1)
    .map(([s, set]) => ({ store: dims.store[s]!, names: [...set].map((n) => nameList[n]!) }));
  const namesWithStores = [...storesOfName]
    .filter(([, set]) => set.size > 1)
    .map(([n, set]) => ({ name: nameList[n]!, stores: [...set].map((s) => dims.store[s]!) }));

  const dataset: Dataset = {
    key,
    rows,
    firstDay,
    lastDay,
    days,
    dims,
    storeName,
    cols,
    dayStart,
    skuRows,
    level,
    channelGroup: channelGroupCode,
    sellInKind: sellInKindCode,
    backwall,
    eqClass,
    grade,
    mechanic,
    family: familyCode,
    skus,
    waves,
    lastRow,
    quality: {
      unknownChannels: [...unknown].map(([c, n]) => ({ value: dims.channel[c]!, rows: n })),
      storesWithNames,
      namesWithStores,
    },
    bytes: 0,
  };
  dataset.bytes =
    Object.values(cols).reduce((sum, a) => sum + a.byteLength, 0) +
    skuRows.reduce((sum, a) => sum + a.byteLength, 0) +
    dayStart.byteLength +
    lastRow.byteLength;
  return dataset;
}
