import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { findGaps } from "@/modules/connect/date-gaps";
import type { VisitTimeDayRecord } from "@/modules/connect/parse";
import { sampleGuide } from "@/modules/connect/sample-guide";
import { connectSampleWorkbook } from "@/modules/connect/samples";
import {
  ConnectError,
  connectDataDate,
  connectLoaded,
  importConnectFiles,
  loadVisitTimes,
} from "@/modules/connect/service";
import { connectSources } from "@/modules/connect/sources";
import { withAccess } from "@/modules/core/access/actor";
import { createTestUser, resetDb } from "@/tests/helpers/db";

// Smart Up's «Конструктор отчётов» with the visits' start and end, uploaded and stored a
// person's day per row; and an upload with a file nobody knows among good ones. Synthetic data
// only: TSM_TST_* / DR_TST_* people, stores 9000xx.

type Row = (string | number | null)[];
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
  staff: string,
  store: number,
  id: number,
  day: string,
  start: string,
  end: string,
  name = `Тест магазин ${store}`,
): Row => [
  "Тестоград",
  staff,
  staff,
  store,
  name,
  id,
  day,
  `${day} ${start}`,
  `${day} ${end}`,
  "Display M (TEST-0001)",
  null,
];
const book = async (name: string, rows: Row[]) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(name);
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const times = (rows: Row[]) =>
  book("Конструктор отчётов", [HEADERS, ...rows, HEADERS.map((_, i) => (i < 10 ? "ИТОГО" : 0))]);
const stored = async () =>
  (
    await db.connectRecord.findMany({
      where: { kind: "SU_VISIT_TIME" },
      orderBy: [{ day: "asc" }, { externalId: "asc" }],
    })
  ).map((r) => {
    const data = r.data as unknown as VisitTimeDayRecord;
    return [r.externalId, r.day, r.person, data.count, data.visits] as const;
  });

// Three days of two people, a test store among them.
const WEEK = [
  visit("TSM_TST_1", 900001, 620001, "09.11.2026", "10:15:42", "10:21:05"),
  visit("TSM_TST_1", 900001, 620002, "09.11.2026", "16:02:00", "16:10:00"),
  visit("TSM_TST_1", 900002, 620003, "10.11.2026", "11:00:00", "11:08:00"),
  visit("DR_TST_1", 900003, 620004, "10.11.2026", "12:00:00", "12:04:00"),
  visit("DR_TST_1", 900003, 620005, "11.11.2026", "12:30:00", "12:36:00"),
  visit("TSM_TST_1", 900009, 620006, "11.11.2026", "09:00:00", "09:05:00", "[TEST] Тест магазин"),
];

describe("Connect: the visit-time report", () => {
  beforeEach(resetDb);

  it("is stored a person's day per row and counted in visits", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const [result] = await importConnectFiles(owner, [
      { name: "Конструктор отчётов.xlsx", buffer: await times(WEEK) },
    ]);
    expect(result!.sheets).toEqual([
      {
        kind: "SU_VISIT_TIME",
        // Visits, as the report has them; the test store's is left out and said.
        created: 5,
        updated: 0,
        kept: 0,
        newer: null,
        replaced: 0,
        skipped: 0,
        samples: 0,
        from: "2026-11-09",
        to: "2026-11-11",
        test: 1,
      },
    ]);
    expect(await stored()).toEqual([
      [
        "tsm tst 1|2026-11-09",
        "2026-11-09",
        "TSM_TST_1",
        2,
        { "900001": "10:15-10:21,16:02-16:10" },
      ],
      ["dr tst 1|2026-11-10", "2026-11-10", "DR_TST_1", 1, { "900003": "12:00-12:04" }],
      ["tsm tst 1|2026-11-10", "2026-11-10", "TSM_TST_1", 1, { "900002": "11:00-11:08" }],
      ["dr tst 1|2026-11-11", "2026-11-11", "DR_TST_1", 1, { "900003": "12:30-12:36" }],
    ]);
    // The upload page: visits, the days they cover, each day's visits; the file is kept.
    const { rows, coverage } = await connectLoaded("Asia/Tashkent");
    expect(rows.find((r) => r.kind === "SU_VISIT_TIME")).toMatchObject({
      count: 5,
      from: "2026-11-09",
      to: "2026-11-11",
    });
    expect(coverage.days.SU_VISIT_TIME).toEqual({
      "2026-11-09": 2,
      "2026-11-10": 2,
      "2026-11-11": 1,
    });
    expect((await connectSources()).get("SU_VISIT_TIME")).toMatchObject({
      fileName: "Конструктор отчётов.xlsx",
      rows: 5,
      from: "2026-11-09",
      to: "2026-11-11",
    });
    // By itself it is no data of the analytics page, and it says what it needs.
    expect(await connectDataDate()).toBeNull();
    expect(findGaps(coverage, "2026-11-16").map((g) => [g.kind, g.type, g.against])).toEqual([
      ["ROUTE", "month", ["SU_VISIT_TIME"]],
    ]);
    // Read back by person, client and day, however the code is written.
    const read = await loadVisitTimes({ from: "2026-11-09", to: "2026-11-09" });
    expect(read.spans("tsm_tst_1", "900001", "2026-11-09")).toEqual([
      ["10:15", "10:21"],
      ["16:02", "16:10"],
    ]);
    expect(read.spans("TSM_TST_1", "900002", "2026-11-10")).toEqual([]);
    expect([...read.days]).toEqual(["2026-11-09"]);
  });

  it("an upload replaces the days of the file, first to last", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await importConnectFiles(owner, [{ name: "week.xlsx", buffer: await times(WEEK) }]);
    // A later export of the 10th and 11th: one person only, a visit that was not there.
    const [again] = await importConnectFiles(owner, [
      {
        name: "later.xlsx",
        buffer: await times([
          visit("TSM_TST_1", 900002, 620003, "10.11.2026", "11:00:00", "11:08:00"),
          visit("TSM_TST_1", 900004, 620007, "11.11.2026", "15:00:00", "15:20:00"),
        ]),
      },
    ]);
    expect(again!.sheets[0]).toMatchObject({
      created: 2,
      // The three visits of those two days that were stored are gone, the rep's among them.
      replaced: 3,
      from: "2026-11-10",
      to: "2026-11-11",
    });
    expect((await stored()).map(([id, , , count]) => [id, count])).toEqual([
      // The 9th is not a day of the second file: left as it was.
      ["tsm tst 1|2026-11-09", 2],
      ["tsm tst 1|2026-11-10", 1],
      ["tsm tst 1|2026-11-11", 1],
    ]);
    // A sheet with no visit of its own changes nothing.
    const [empty] = await importConnectFiles(owner, [
      { name: "empty.xlsx", buffer: await times([]) },
    ]);
    expect(empty!.sheets[0]).toMatchObject({ created: 0, replaced: 0, from: null });
    expect(await stored()).toHaveLength(3);
    // The file kept as the sample is the last one that wrote visits.
    expect((await connectSources()).get("SU_VISIT_TIME")!.fileName).toBe("later.xlsx");
  });
});

describe("Connect: a file that is not an export among those that are", () => {
  beforeEach(resetDb);

  const unknown = () =>
    book("Лист1", [
      ["Показатель", "Значение"],
      ["Тестовый показатель", 10],
    ]);

  it("the others are loaded, and the result names the one that was not, with why", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const results = await importConnectFiles(owner, [
      { name: "Неизвестный отчёт.xlsx", buffer: await unknown() },
      { name: "Конструктор отчётов.xlsx", buffer: await times(WEEK) },
      { name: "Образцы.xlsx", buffer: await connectSampleWorkbook({ guide: sampleGuide() }) },
    ]);
    // In the order the files were chosen.
    expect(results.map((r) => [r.name, r.problem ?? null, r.sheets.map((s) => s.kind)])).toEqual([
      ["Неизвестный отчёт.xlsx", "unknown", []],
      ["Конструктор отчётов.xlsx", null, ["SU_VISIT_TIME"]],
      ["Образцы.xlsx", "sample", []],
    ]);
    expect(await db.connectRecord.count({ where: { kind: "SU_VISIT_TIME" } })).toBe(4);
    // Only the file that was loaded is in the upload history.
    expect((await db.connectImport.findMany()).map((i) => i.fileName)).toEqual([
      "Конструктор отчётов.xlsx",
    ]);
  });

  it("when no file at all can be loaded it is the error of the upload, as before", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const samples = await connectSampleWorkbook({ guide: sampleGuide() });
    await expect(
      importConnectFiles(owner, [{ name: "a.xlsx", buffer: await unknown() }]),
    ).rejects.toEqual(new ConnectError("unknown"));
    await expect(
      importConnectFiles(owner, [{ name: "samples.xlsx", buffer: samples }]),
    ).rejects.toEqual(new ConnectError("sample"));
    await expect(
      importConnectFiles(owner, [
        { name: "samples.xlsx", buffer: samples },
        { name: "a.xlsx", buffer: await unknown() },
      ]),
    ).rejects.toEqual(new ConnectError("unknown"));
    expect(await db.connectRecord.count()).toBe(0);
    expect(await db.connectImport.count()).toBe(0);
  });
});
