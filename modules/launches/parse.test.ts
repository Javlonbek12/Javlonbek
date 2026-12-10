// @vitest-environment node
import { describe, expect, it } from "vitest";

import { decodeMonth, encodeMonth } from "./codec";
import { LaunchError, monthFromName, parseDay, parseLaunchWorkbook } from "./parse";
import { COLUMNS } from "./rules";
import { rowsOfMonth, SAMPLE_ROWS, sampleWorkbook } from "./samples";

// Synthetic workbooks only (modules/launches/samples.ts).

describe("parseLaunchWorkbook", () => {
  it("reads a month: dictionaries, days, quantities, returns kept", async () => {
    const rows = rowsOfMonth(SAMPLE_ROWS, "2026-02");
    const parsed = await parseLaunchWorkbook(await sampleWorkbook(rows), "February 2026.xlsx");
    expect(parsed.month).toBe("2026-02");
    expect(parsed.nameMonth).toBe("2026-02");
    expect(parsed.stats.rows).toBe(rows.length);
    expect(parsed.stats.negatives).toBe(1);
    expect(parsed.stats.qty).toBe(rows.reduce((a, r) => a + r.qty, 0));
    expect(parsed.stats.sellIn).toBe(1500);
    expect(parsed.stats.firstDay).toBe("2026-02-10");
    expect(parsed.stats.lastDay).toBe("2026-02-20");
    expect(parsed.dims.sku).toEqual(expect.arrayContaining(["ESSE Test New", "Pine Test A"]));
    // «Другие» counted per column: every row has it in the budget, most in the promo.
    expect(parsed.stats.notGiven.budget).toBe(rows.length);
    expect(parsed.stats.notGiven.promo).toBe(rows.length - 1);
  });

  it("names the missing columns", async () => {
    const book = await sampleWorkbook(SAMPLE_ROWS.slice(0, 2), { leave: ["promo", "tsm"] });
    const error = await parseLaunchWorkbook(book, "x.xlsx").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LaunchError);
    expect((error as LaunchError).code).toBe("columns");
    expect((error as LaunchError).details).toEqual([COLUMNS.tsm, COLUMNS.promo]);
  });

  it("counts unreadable dates and numbers (not fatal) and rows of another month", async () => {
    const rows = rowsOfMonth(SAMPLE_ROWS, "2026-03");
    const book = await sampleWorkbook(
      [...rows, { store: "900009", sku: "ESSE Test New", date: "28.02.2026", qty: 1 }],
      {
        extra: [
          [
            "Тест",
            "900010",
            "ESSE Test New",
            "Тест регион 1",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "2026-03-04",
            "",
            "",
            "",
            5,
          ],
          [
            "Тест",
            "900011",
            "ESSE Test New",
            "Тест регион 1",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "31.02.2026",
            "",
            "",
            "",
            5,
          ],
          [
            "Тест",
            "900012",
            "ESSE Test New",
            "Тест регион 1",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "04.03.2026",
            "",
            "",
            "",
            "много",
          ],
        ],
      },
    );
    const parsed = await parseLaunchWorkbook(book, "Декабрь 2025.xlsx");
    expect(parsed.month).toBe("2026-03");
    expect(parsed.nameMonth).toBe("2025-12");
    expect(parsed.stats.rows).toBe(rows.length);
    expect(parsed.stats.badDates).toBe(2);
    expect(parsed.stats.badDateRows).toEqual([rows.length + 3, rows.length + 4]);
    expect(parsed.stats.badQty).toBe(1);
    expect(parsed.stats.otherMonth).toBe(1);
  });

  it("refuses what is not an xlsx, and a sheet without rows", async () => {
    await expect(parseLaunchWorkbook(Buffer.from("not a zip"), "x.xlsx")).rejects.toMatchObject({
      code: "notXlsx",
    });
    await expect(parseLaunchWorkbook(await sampleWorkbook([]), "x.xlsx")).rejects.toMatchObject({
      code: "noRows",
    });
  });

  it("stores a month compactly and reads it back the same", async () => {
    const parsed = await parseLaunchWorkbook(
      await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, "2026-02")),
      "f.xlsx",
    );
    const back = decodeMonth(encodeMonth(parsed));
    expect(back.month).toBe("2026-02");
    expect(back.dims).toEqual(parsed.dims);
    expect([...back.qty]).toEqual([...parsed.qty]);
    expect([...back.day]).toEqual([...parsed.day]);
    expect([...back.codes.store]).toEqual([...parsed.codes.store]);
    expect(back.qty).toBeInstanceOf(Int32Array);
  });
});

describe("dates and names", () => {
  it("reads DD.MM.YYYY strictly", () => {
    expect(parseDay("07.03.2026")).toEqual([2026, 3, 7]);
    expect(parseDay(" 07.03.2026 ")).toEqual([2026, 3, 7]);
    expect(parseDay("2026-03-07")).toBeNull();
    expect(parseDay("7.3.2026")).toBeNull();
    expect(parseDay("30.02.2026")).toBeNull();
    expect(parseDay(46000)).toBeNull();
  });

  it("finds the month in a file's name", () => {
    expect(monthFromName("December 2025.xlsx")).toBe("2025-12");
    expect(monthFromName("Sept_2026.xlsx")).toBe("2026-09");
    expect(monthFromName("Продажи май 2026.xlsx")).toBe("2026-05");
    expect(monthFromName("report 2026-11.xlsx")).toBe("2026-11");
    expect(monthFromName("report 03.2026.xlsx")).toBe("2026-03");
    expect(monthFromName("report.xlsx")).toBeNull();
  });
});
