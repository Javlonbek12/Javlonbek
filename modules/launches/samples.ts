import ExcelJS from "exceljs";

import { COLUMNS, type ColumnKey } from "./rules";

// Synthetic data for the tests (unit, integration and the browser smoke test): obviously fake
// points («Тест точка …», codes 9000xx), regions, people and SKUs whose names only carry what
// the rules read (the brand family). The numbers of the scenario are worked out by hand in
// compute.test.ts.

export type SampleRow = Partial<Record<ColumnKey, string | number>> & {
  store: string;
  sku: string;
  date: string;
  qty: number;
};

const DEFAULTS: Record<Exclude<ColumnKey, "store" | "sku" | "date" | "qty">, string> = {
  client: "",
  org: "Тест регион 1",
  channel: "Розница (Retail)",
  grade: "L",
  budget: "Другие",
  start: "Другие",
  eq1: "Display L (10*9) POSI",
  eq2: "Другие",
  eq3: "Другие",
  tsm: "Тест TSM 1",
  dr: "Тест DR 1",
  promo: "Другие",
};

const KTG = { org: "KT&G Global Tas", channel: "Дистрибьютор /Distributor", store: "900000" };

// The scenario: day 0 of «ESSE Test New» is 10.02.2026 (KT&G ships 1 000), «Pine Test A» joins
// its wave two days later, the mature «ESSE Test Mature» is sold from the first day of the data.
export const SAMPLE_ROWS: SampleRow[] = [
  // January: the mature SKU from the first day (cut on the left), and a point active only then.
  { store: "900005", sku: "ESSE Test Mature", date: "01.01.2026", qty: 10 },
  { store: "900006", sku: "ESSE Test Mature", date: "05.01.2026", qty: 10 },
  // KT&G's sell-in of the launches.
  { ...KTG, sku: "ESSE Test New", date: "10.02.2026", qty: 1000 },
  { ...KTG, sku: "Pine Test A", date: "12.02.2026", qty: 500 },
  // A point that buys only the mature SKU inside the window: in the active base.
  { store: "900005", sku: "ESSE Test Mature", date: "11.02.2026", qty: 10 },
  // 900001: three days of purchases, the first under a Penetration offer.
  {
    store: "900001",
    sku: "ESSE Test New",
    date: "12.02.2026",
    qty: 10,
    promo: "Penetration 50+5 BWD",
  },
  { store: "900001", sku: "ESSE Test New", date: "20.02.2026", qty: 5 },
  { store: "900001", sku: "ESSE Test New", date: "05.03.2026", qty: 5 },
  // 900002: two rows on one day — one day of purchase, 25 on the first day.
  { store: "900002", sku: "ESSE Test New", date: "15.02.2026", qty: 20, grade: "XL" },
  { store: "900002", sku: "ESSE Test New", date: "15.02.2026", qty: 5, grade: "XL" },
  { store: "900002", sku: "Pine Test A", date: "13.02.2026", qty: 4, grade: "XL" },
  // 900003: a return only — in the volume and the base, not listed.
  { store: "900003", sku: "ESSE Test New", date: "16.02.2026", qty: -3 },
  // 900004: a sub-dealer (not the shelf unless «Суб-дилеры в рознице»).
  {
    store: "900004",
    sku: "ESSE Test New",
    date: "14.02.2026",
    qty: 50,
    channel: "Суб - Дилер / Sub-dealer",
    org: "Тест регион 2",
  },
  // 900007: buys after the 30-day window; the last day of the data.
  { store: "900007", sku: "ESSE Test New", date: "20.03.2026", qty: 10, org: "Тест регион 2" },
];

// The rows of a month, by the delivery date's month ("2026-02").
export const rowsOfMonth = (rows: SampleRow[], month: string) =>
  rows.filter((r) => `${r.date.slice(6, 10)}-${r.date.slice(3, 5)}` === month);

// A workbook as Smart Up exports it: one sheet, the header in row 1, dates as DD.MM.YYYY text.
export async function sampleWorkbook(
  rows: SampleRow[],
  options: { leave?: ColumnKey[]; extra?: (string | number | null)[][] } = {},
): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Конструктор отчётов по продажам");
  const keys = (Object.keys(COLUMNS) as ColumnKey[]).filter((k) => !options.leave?.includes(k));
  sheet.addRow(keys.map((k) => COLUMNS[k]));
  for (const row of rows) {
    const full = { ...DEFAULTS, client: `Тест точка ${row.store}`, ...row };
    sheet.addRow(keys.map((k) => full[k] ?? ""));
  }
  for (const line of options.extra ?? []) sheet.addRow(line);
  return Buffer.from(await book.xlsx.writeBuffer());
}

export const SAMPLE_MONTHS = ["2026-01", "2026-02", "2026-03"];
