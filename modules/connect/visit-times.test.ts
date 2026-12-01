// @vitest-environment node
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

import {
  collectVisitTimes,
  detectKind,
  parseRow,
  parseWorkbook,
  visitSpans,
  type Cell,
  type VisitTimeDayRecord,
} from "./parse";

// Smart Up's «Конструктор отчётов» with the start and the end of every made visit. Synthetic
// data only: TSM_TST_* / DR_TST_* people, stores 9000xx, visit IDs 62000x.

const HEADERS = [
  "Организация",
  "Рабочая зона",
  "Штат",
  "ИД клиента",
  "Клиент",
  "Визит (ИД)",
  "Дата визита",
  "Начало визита",
  "Конец визита",
  "ХЮ:Тип оборудования 1 |Backwall / POG",
  "Реализовано",
];
const visit = (
  staff: string | null,
  store: number | null,
  id: number,
  day: string,
  start: string,
  end: string,
  extra: { zone?: string; name?: string; sold?: number } = {},
): Cell[] => [
  "Тестоград",
  extra.zone ?? staff,
  staff,
  store,
  extra.name ?? `Тест магазин ${store}`,
  id,
  day,
  // A time alone is of the visit's day; a date before it is written as it is.
  start.includes(" ") ? start : `${day} ${start}`,
  end.includes(" ") ? end : `${day} ${end}`,
  "Display M (TEST-0001)",
  extra.sold ?? null,
];
const TOTALS: Cell[] = [...Array.from({ length: 10 }, () => "ИТОГО"), 450000];

const book = async (sheets: { name: string; rows: (Cell | Date)[][] }[]) => {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name);
    for (const row of sheet.rows) ws.addRow(row);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const report = (rows: (Cell | Date)[][], above: Cell[][] = []) =>
  book([{ name: "Конструктор отчётов", rows: [...above, HEADERS, ...rows, TOTALS] }]);
const days = (sheet: { rows: { record: unknown }[] }) =>
  sheet.rows.map((row) => row.record as VisitTimeDayRecord);

const ROWS = [
  visit("TSM_TST_1", 900001, 620001, "02.11.2026", "10:15:42", "10:21:05"),
  // The same store again in the afternoon, and another one.
  visit("TSM_TST_1", 900001, 620002, "02.11.2026", "16:02:10", "16:10:59"),
  visit("TSM_TST_1", 900002, 620003, "02.11.2026", "11:00:00", "11:08:30", { zone: "DR_TST_1" }),
  visit("TSM_TST_1", 900001, 620004, "03.11.2026", "09:30:00", "09:41:00"),
  visit("DR_TST_1", 900003, 620005, "02.11.2026", "12:05:10", "12:11:45", { sold: 450000 }),
];

describe("the visit-time report: a row", () => {
  it("is known by the visit's ID, day and start — not by the report's own extra columns", () => {
    expect(detectKind(HEADERS)).toBe("SU_VISIT_TIME");
    // A custom field renamed, the sale of the visit taken out of the report.
    expect(
      detectKind(HEADERS.filter((h) => h !== "Реализовано").map((h) => h.replace("ХЮ:", "XY:"))),
    ).toBe("SU_VISIT_TIME");
    for (const needed of ["Визит (ИД)", "Дата визита", "Начало визита", "ИД клиента"])
      expect(detectKind(HEADERS.filter((h) => h !== needed))).toBeNull();
    // The sales report of the same «Конструктор отчётов» is another export.
    expect(detectKind(["ИД клиента", "ТМЦ", "Количество продажи", "Дата доставки"])).toBe("SALE");
  });

  it("reads who visited whom when: the day, and the times to the minute", () => {
    expect(parseRow("SU_VISIT_TIME", HEADERS, ROWS[2]!)?.record).toEqual({
      id: "620003",
      storeCode: "900002",
      storeName: "Тест магазин 900002",
      city: "Тестоград",
      channel: null,
      at: "2026-11-02T11:00",
      day: "2026-11-02",
      month: "2026-11",
      person: "TSM_TST_1",
      staff: "TSM_TST_1",
      zone: "DR_TST_1",
      start: "11:00",
      finish: "11:08",
      sum: 0,
    });
    expect(parseRow("SU_VISIT_TIME", HEADERS, ROWS[4]!)?.record).toMatchObject({ sum: 450000 });
  });

  it("keeps the times only when the start is written on the visit's own day", () => {
    const times = (start: string, end: string) => {
      const record = parseRow(
        "SU_VISIT_TIME",
        HEADERS,
        visit("TSM_TST_1", 900001, 620001, "12.11.2026", start, end),
      )!.record;
      return "start" in record ? [record.day, record.start, record.finish] : null;
    };
    // A start months earlier (a device's clock) or the evening before (a late sync): the visit
    // is of its day, the time is not known.
    expect(times("03.08.2026 10:15:00", "03.08.2026 10:20:00")).toEqual(["2026-11-12", null, null]);
    expect(times("11.11.2026 23:50:00", "12.11.2026 00:05:00")).toEqual(["2026-11-12", null, null]);
    // Closed after midnight: the visit lasted to the end of its day.
    expect(times("23:50:00", "13.11.2026 00:05:00")).toEqual(["2026-11-12", "23:50", "23:59"]);
    // A long visit is a long visit.
    expect(times("08:00:00", "17:30:00")).toEqual(["2026-11-12", "08:00", "17:30"]);
    // Without an end there is no window: neither time is kept.
    const open = visit("TSM_TST_1", 900001, 620001, "12.11.2026", "10:00:00", "10:05:00");
    open[8] = null;
    expect(parseRow("SU_VISIT_TIME", HEADERS, open)?.record).toMatchObject({
      start: null,
      finish: null,
    });
  });

  it("is not a visit without its ID, client, person or day", () => {
    const row = (change: (cells: Cell[]) => void) => {
      const cells = visit("TSM_TST_1", 900001, 620001, "02.11.2026", "10:00:00", "10:05:00");
      change(cells);
      return parseRow("SU_VISIT_TIME", HEADERS, cells);
    };
    expect(row(() => {})).not.toBeNull();
    for (const column of [2, 3, 5, 6]) expect(row((cells) => (cells[column] = null))).toBeNull();
    expect(parseRow("SU_VISIT_TIME", HEADERS, TOTALS)).toBeNull();
  });
});

describe("the visit-time report: a workbook", () => {
  it("is read without exceljs into people's days; the «ИТОГО» row is nothing", async () => {
    const buffer = await report(ROWS);
    const exceljs = vi.spyOn(ExcelJS, "Workbook");
    const sheets = await parseWorkbook(buffer);
    expect(exceljs).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({ kind: "SU_VISIT_TIME", skipped: 0 });
    expect(sheets[0]!.samples).toBeUndefined();
    expect(sheets[0]!.test).toBeUndefined();
    expect(days(sheets[0]!)).toEqual([
      {
        id: "tsm tst 1|2026-11-02",
        storeCode: "",
        storeName: "",
        city: "Тестоград",
        channel: null,
        at: "2026-11-02T00:00",
        day: "2026-11-02",
        month: "2026-11",
        person: "TSM_TST_1",
        staff: "TSM_TST_1",
        zones: ["TSM_TST_1", "DR_TST_1"],
        // Two visits to one store that day: both are kept.
        visits: { "900001": "10:15-10:21,16:02-16:10", "900002": "11:00-11:08" },
        count: 3,
        timed: 3,
        sum: 0,
      },
      expect.objectContaining({
        id: "tsm tst 1|2026-11-03",
        visits: { "900001": "09:30-09:41" },
        count: 1,
      }),
      expect.objectContaining({
        id: "dr tst 1|2026-11-02",
        person: "DR_TST_1",
        visits: { "900003": "12:05-12:11" },
        sum: 450000,
      }),
    ]);
  });

  it("counts what it leaves out: rows without a client, test stores, a visit written twice", async () => {
    const sheets = await parseWorkbook(
      await report([
        ...ROWS,
        // The same visit once more (the report pasted twice).
        ROWS[0]!,
        visit("TSM_TST_1", null, 620010, "02.11.2026", "13:00:00", "13:05:00"),
        visit("TSM_TST_2", 900009, 620011, "02.11.2026", "13:00:00", "13:05:00", {
          name: "[TEST] Тест магазин",
        }),
        // A start on another date: the visit counts, its time is not known.
        visit("TSM_TST_2", 900004, 620012, "04.11.2026", "01.11.2026 10:00:00", "01.11.2026 10:05"),
        // A line of text under the table: no day, so nothing at all.
        ["Сформировано тестом", ...Array.from({ length: 10 }, () => null)],
      ]),
    );
    expect(sheets[0]).toMatchObject({ kind: "SU_VISIT_TIME", skipped: 1, test: 1 });
    const records = days(sheets[0]!);
    expect(records.map((r) => [r.id, r.count, r.timed])).toEqual([
      ["tsm tst 1|2026-11-02", 3, 3],
      ["tsm tst 1|2026-11-03", 1, 1],
      ["dr tst 1|2026-11-02", 1, 1],
      ["tsm tst 2|2026-11-04", 1, 0],
    ]);
    expect(records.at(-1)!.visits).toEqual({ "900004": "?" });
  });

  it("reads the header under the report's filter lines too", async () => {
    const sheets = await parseWorkbook(
      await report(ROWS, [["Дата визита: 02.11.2026-30.11.2026"], ["Статус: Архив"]]),
    );
    expect(sheets.map((s) => [s.kind, s.rows.length, s.skipped])).toEqual([
      ["SU_VISIT_TIME", 3, 0],
    ]);
  });

  it("next to another export, or with real date cells, exceljs reads the same", async () => {
    const light = days((await parseWorkbook(await report(ROWS)))[0]!);
    // Another export in the workbook: the whole of it goes the usual way.
    const mixed = await parseWorkbook(
      await book([
        { name: "Конструктор отчётов", rows: [HEADERS, ...ROWS, TOTALS] },
        {
          name: "Сотрудники",
          rows: [
            ["ИД", "Название", "Пользователь", "Рабочие зоны", "Роли", "Руководитель"],
            [900101, "TSM_TST_1", "Тест Первый", "TSM_TST_1", "Мерчендайзер", null],
          ],
        },
      ]),
    );
    expect(mixed.map((s) => s.kind)).toEqual(["SU_VISIT_TIME", "SU_POSITION"]);
    expect(days(mixed[0]!)).toEqual(light);
    // Dates typed in as dates are numbers with a format: the light reader gives the file up.
    const typed = ROWS.map((row) => [
      ...row.slice(0, 6),
      ...row.slice(6, 9).map((cell) => {
        const [, d, m, y, h = "0", min = "0"] = /^(\d\d)\.(\d\d)\.(\d{4})(?: (\d\d):(\d\d))?/.exec(
          String(cell),
        )!;
        return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(min)));
      }),
      ...row.slice(9),
    ]);
    const withDates = await report(typed);
    const exceljs = vi.spyOn(ExcelJS, "Workbook");
    const dated = await parseWorkbook(withDates);
    expect(exceljs).toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(days(dated[0]!)).toEqual(light);
  });
});

describe("visit times gathered and read back", () => {
  it("gathers stored days as they are: a second upload of the same people adds up", () => {
    const first = collectVisitTimes();
    for (const row of ROWS) first.add(parseRow("SU_VISIT_TIME", HEADERS, row)!.record as never);
    expect(first.visits).toBe(5);
    const again = collectVisitTimes();
    for (const day of first.days()) again.add(day);
    expect(again.days()).toEqual(first.days());
    expect(again.visits).toBe(5);
    expect(again.test).toBe(0);
  });

  it("gives a client's visits of a day, the earliest first; an unknown time is no time", () => {
    expect(visitSpans("16:02-16:10,10:15-10:21")).toEqual({
      visits: 2,
      spans: [
        ["10:15", "10:21"],
        ["16:02", "16:10"],
      ],
    });
    expect(visitSpans("?,09:00-09:05")).toEqual({ visits: 2, spans: [["09:00", "09:05"]] });
    expect(visitSpans("?")).toEqual({ visits: 1, spans: [] });
    expect(visitSpans(undefined)).toEqual({ visits: 0, spans: [] });
  });
});
