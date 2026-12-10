import { openLightXlsx, type LightCell } from "@/modules/connect/light-xlsx";

import {
  COLUMN_KEYS,
  COLUMNS,
  isNotGiven,
  isSellInOrg,
  TEXT_COLUMNS,
  type ColumnKey,
  type TextColumn,
} from "./rules";

// Reads one month of Smart Up's «Конструктор отчётов по продажам» (one sheet, the header in row
// 1, a row per point × SKU × delivery date) into columns: each text column as codes into its own
// dictionary, the day of the month and the quantity. The file is read as a stream (the light
// reader of Connect): the biggest month, 175 000 rows, takes about three seconds.

export class LaunchError extends Error {
  constructor(
    public readonly code:
      "forbidden" | "empty" | "notXlsx" | "columns" | "noRows" | "tooBig" | "tooMany",
    // «columns»: the missing column names.
    public readonly details: string[] = [],
  ) {
    super(code);
    this.name = "LaunchError";
  }
}

export type MonthStats = {
  rows: number;
  qty: number;
  sellIn: number;
  negatives: number;
  // Rows left out: the date is not DD.MM.YYYY, the quantity is not a number, the date is in
  // another month than the file's.
  badDates: number;
  badQty: number;
  otherMonth: number;
  // Up to a few row numbers of each kind, for the message.
  badDateRows: number[];
  firstDay: string;
  lastDay: string;
  skus: number;
  stores: number;
  // Rows with «Другие» (or nothing) per text column.
  notGiven: Partial<Record<TextColumn, number>>;
};

export type ParsedMonth = {
  // "YYYY-MM": the month most rows are in.
  month: string;
  // The month in the file's name, when it has one (a warning when it differs).
  nameMonth: string | null;
  dims: Record<TextColumn, string[]>;
  codes: Record<TextColumn, Uint16Array>;
  // Day of the month, 1…31.
  day: Uint8Array;
  qty: Float64Array;
  stats: MonthStats;
};

const MAX_DICTIONARY = 65_535;
const EXAMPLES = 5;

// «07.03.2026» → [2026, 3, 7]; anything else (another format, a day that does not exist) → null.
export function parseDay(value: LightCell): [number, number, number] | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null;
  if (date.getUTCDate() !== day) return null;
  return [year, month, day];
}

const MONTH_WORDS: [RegExp, number][] = [
  [/^(jan|янв)/, 1],
  [/^(feb|фев)/, 2],
  [/^(mar|мар)/, 3],
  [/^(apr|апр)/, 4],
  [/^(may|мая|май)/, 5],
  [/^(jun|июн)/, 6],
  [/^(jul|июл)/, 7],
  [/^(aug|авг)/, 8],
  [/^(sep|сен)/, 9],
  [/^(oct|окт)/, 10],
  [/^(nov|ноя)/, 11],
  [/^(dec|дек)/, 12],
];

// The month a file's name says: «December 2025.xlsx», «Декабрь_2025», «2025-12», «12.2025».
export function monthFromName(name: string): string | null {
  const base = name.replace(/\.[^.]+$/, "").toLowerCase();
  const pad = (m: number) => String(m).padStart(2, "0");
  const iso = /(20\d\d)[-_.](0[1-9]|1[0-2])(?!\d)/.exec(base);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const dotted = /(?<!\d)(0[1-9]|1[0-2])[-_.](20\d\d)/.exec(base);
  if (dotted) return `${dotted[2]}-${dotted[1]}`;
  const year = /(20\d\d)/.exec(base)?.[1];
  if (!year) return null;
  for (const word of base.split(/[^a-zа-яё]+/)) {
    const found = MONTH_WORDS.find(([rule]) => rule.test(word));
    if (found) return `${year}-${pad(found[1])}`;
  }
  return null;
}

const quantity = (value: LightCell) => {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value.trim().replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(number) ? number : null;
  }
  return null;
};

const text = (value: LightCell) =>
  value === null || value === undefined
    ? ""
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).trim();

export async function parseLaunchWorkbook(buffer: Buffer, fileName: string): Promise<ParsedMonth> {
  let sheets;
  try {
    sheets = await openLightXlsx(buffer);
  } catch {
    throw new LaunchError("notXlsx");
  }
  // One sheet by the spec; with several, the first whose header has the columns.
  let missing: string[] = Object.values(COLUMNS);
  for (const sheet of sheets) {
    const result = await readSheet(sheet, fileName);
    if ("month" in result) return result;
    if (result.missing.length < missing.length) missing = result.missing;
  }
  throw new LaunchError("columns", missing);
}

type Sheet = Awaited<ReturnType<typeof openLightXlsx>>[number];

async function readSheet(
  sheet: Sheet,
  fileName: string,
): Promise<ParsedMonth | { missing: string[] }> {
  const at = {} as Record<ColumnKey, number>;
  let missing = null as string[] | null;
  const dictionaries = Object.fromEntries(
    TEXT_COLUMNS.map((k) => [k, new Map<string, number>()]),
  ) as Record<TextColumn, Map<string, number>>;
  // Growing columns: rows are appended to plain arrays and packed at the end.
  const codes = Object.fromEntries(TEXT_COLUMNS.map((k) => [k, [] as number[]])) as Record<
    TextColumn,
    number[]
  >;
  const years: number[] = [];
  const months: number[] = [];
  const days: number[] = [];
  const quantities: number[] = [];
  let badDates = 0;
  let badQty = 0;
  const badDateRows: number[] = [];
  let tooMany = false;

  await sheet.rows((cells, row) => {
    if (missing === null) {
      // Row 1: the header.
      const header = cells.map((c) => text(c));
      missing = [];
      for (const key of COLUMN_KEYS) {
        const index = header.findIndex((h) => h.toLowerCase() === COLUMNS[key].toLowerCase());
        if (index < 0) missing.push(COLUMNS[key]);
        at[key] = index;
      }
      return missing.length === 0 ? undefined : false;
    }
    if (cells.every((c) => c === null || c === "")) return;
    const date = parseDay(cells[at.date] ?? null);
    if (!date) {
      badDates++;
      if (badDateRows.length < EXAMPLES) badDateRows.push(row);
      return;
    }
    const qty = quantity(cells[at.qty] ?? null);
    if (qty === null) {
      badQty++;
      return;
    }
    for (const key of TEXT_COLUMNS) {
      const value = text(cells[at[key]] ?? null);
      const dictionary = dictionaries[key];
      let code = dictionary.get(value);
      if (code === undefined) {
        code = dictionary.size;
        if (code >= MAX_DICTIONARY) {
          tooMany = true;
          return false;
        }
        dictionary.set(value, code);
      }
      codes[key].push(code);
    }
    years.push(date[0]);
    months.push(date[1]);
    days.push(date[2]);
    quantities.push(qty);
  });
  if (missing === null) return { missing: Object.values(COLUMNS) };
  if (missing.length) return { missing };
  if (tooMany) throw new LaunchError("tooMany");
  if (quantities.length === 0) throw new LaunchError("noRows");

  // The file's month: the one most rows are in. Rows of other months are left out (re-uploading
  // that month would count them twice) and counted.
  const perMonth = new Map<string, number>();
  const monthOf = (i: number) => `${years[i]}-${String(months[i]).padStart(2, "0")}`;
  for (let i = 0; i < quantities.length; i++)
    perMonth.set(monthOf(i), (perMonth.get(monthOf(i)) ?? 0) + 1);
  const month = [...perMonth].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
  const keep: number[] = [];
  for (let i = 0; i < quantities.length; i++) if (monthOf(i) === month) keep.push(i);

  const n = keep.length;
  const day = new Uint8Array(n);
  const qty = new Float64Array(n);
  const packed = {} as Record<TextColumn, Uint16Array>;
  for (const key of TEXT_COLUMNS) packed[key] = new Uint16Array(n);
  const orgs = [...dictionaries.org.keys()];
  const sellInOrg = orgs.map((o) => isSellInOrg(o));
  const notGivenCode = Object.fromEntries(
    TEXT_COLUMNS.map((k) => [k, [...dictionaries[k].keys()].map((v) => isNotGiven(v))]),
  ) as Record<TextColumn, boolean[]>;
  const notGiven: Partial<Record<TextColumn, number>> = {};
  let qtySum = 0;
  let sellIn = 0;
  let negatives = 0;
  let first = 31;
  let last = 1;
  for (let j = 0; j < n; j++) {
    const i = keep[j]!;
    day[j] = days[i]!;
    qty[j] = quantities[i]!;
    qtySum += qty[j]!;
    if (qty[j]! < 0) negatives++;
    for (const key of TEXT_COLUMNS) {
      const code = codes[key][i]!;
      packed[key][j] = code;
      if (notGivenCode[key][code]) notGiven[key] = (notGiven[key] ?? 0) + 1;
    }
    if (sellInOrg[packed.org[j]!]) sellIn += qty[j]!;
    if (day[j]! < first) first = day[j]!;
    if (day[j]! > last) last = day[j]!;
  }
  const iso = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  return {
    month,
    nameMonth: monthFromName(fileName),
    dims: Object.fromEntries(TEXT_COLUMNS.map((k) => [k, [...dictionaries[k].keys()]])) as Record<
      TextColumn,
      string[]
    >,
    codes: packed,
    day,
    qty,
    stats: {
      rows: n,
      qty: qtySum,
      sellIn,
      negatives,
      badDates,
      badQty,
      otherMonth: quantities.length - n,
      badDateRows,
      firstDay: iso(first),
      lastDay: iso(last),
      skus: new Set(packed.sku).size,
      stores: new Set(packed.store).size,
      notGiven,
    },
  };
}
