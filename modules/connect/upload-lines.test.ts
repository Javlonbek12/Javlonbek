import { describe, expect, it } from "vitest";

import { isUploadProblem, lineName, lineProblem, problemLine } from "./upload-lines";

describe("the lines an upload's result travels in", () => {
  it("a file that was not loaded is a line of its own", () => {
    expect(problemLine("Тестовый отчёт.xlsx", "unknown")).toBe("Тестовый отчёт.xlsx|!unknown");
    expect(lineProblem("!unknown")).toBe("unknown");
    expect(lineProblem("!sample")).toBe("sample");
    // A loaded sheet's kind, and anything else after the mark, is no problem.
    expect(lineProblem("SU_VISIT_TIME")).toBeNull();
    expect(lineProblem("!forbidden")).toBeNull();
    expect(lineProblem("")).toBeNull();
    // Only these two leave the other files of an upload alone.
    expect(
      ["unknown", "sample", "forbidden", "tooBig", "failed", null].map(isUploadProblem),
    ).toEqual([true, true, false, false, false, false]);
  });

  it("a name is kept short and cannot break a line", () => {
    expect(lineName("Тест.xlsx")).toBe("Тест.xlsx");
    // The characters the lines and their fields are split by.
    expect(lineName("Отчёт|за\nноябрь.xlsx")).toBe("Отчёт за ноябрь.xlsx");
    const long = `${"Тестовая выгрузка ".repeat(8)}01.12.2026 16_48_18.xlsx`;
    const short = lineName(long);
    expect(short).toHaveLength(60);
    // The start and the end with the extension stay.
    expect(short.startsWith("Тестовая выгрузка Тестовая")).toBe(true);
    expect(short.endsWith("…6 16_48_18.xlsx")).toBe(true);
    // A dozen such files still make an address a server takes.
    const lines = Array.from(
      { length: 12 },
      () => `${short}|SALE|100000|0|0|0||2026-11-02|2026-11-30|0|0|0`,
    );
    expect(new URLSearchParams({ done: lines.join("\n") }).toString().length).toBeLessThan(6000);
  });
});
