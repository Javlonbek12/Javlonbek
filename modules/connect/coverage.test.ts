import { describe, expect, it } from "vitest";

import { dayRows } from "@/tests/helpers/connect-coverage";

import {
  activeDays,
  BLOCK_DATA,
  BLOCKS,
  eachDay,
  KIND_GROUPS,
  lastDayOfMonth,
  PERIOD_RULE,
  targetDay,
  UPLOAD_KINDS,
  weekdayOf,
  workdays,
} from "./coverage";

describe("what is loaded", () => {
  it("every kind is on the upload list once, with a rule for its period", () => {
    expect([...UPLOAD_KINDS].sort()).toEqual(Object.keys(PERIOD_RULE).sort());
    expect(KIND_GROUPS.smartup).toContain("SALE");
    expect(KIND_GROUPS.bot).toContain("PAYMENT");
  });

  it("every block names its data; a lead is one of them", () => {
    for (const block of BLOCKS) {
      const { days, lead = [] } = BLOCK_DATA[block];
      for (const side of lead) expect(days, block).toContain(side);
    }
    // The visits block compares both ways; sales are only asked for the days of the orders.
    expect(BLOCK_DATA.visits.lead).toBeUndefined();
    expect(BLOCK_DATA.orderSales.lead).toEqual(["ORDER"]);
  });

  it("dates: yesterday is the target, months end where they end", () => {
    expect(targetDay("2026-12-01")).toBe("2026-11-30");
    expect(lastDayOfMonth("2026-11")).toBe("2026-11-30");
    expect(lastDayOfMonth("2028-02")).toBe("2028-02-29");
    expect(weekdayOf("2026-11-01")).toBe(7);
    expect(weekdayOf("2026-11-02")).toBe(1);
    expect(eachDay("2026-11-29", "2026-12-01")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
  });

  it("a day with a handful of rows is not a day with data", () => {
    const days = {
      ...dayRows("2026-11-02", "2026-11-13", 1000),
      "2026-11-07": 3,
      "2026-11-14": 200,
    };
    const active = activeDays(days);
    expect(active.has("2026-11-07")).toBe(false);
    // A fifth of the usual day is enough.
    expect(active.has("2026-11-14")).toBe(true);
    expect(active.has("2026-11-10")).toBe(true);
    expect(activeDays(undefined).size).toBe(0);
    // A kind with a few rows a day: every day with a row counts.
    expect(activeDays({ "2026-11-02": 1, "2026-11-03": 2 }).size).toBe(2);
  });

  it("learns the working week from two weeks of data; Monday to Friday before that", () => {
    expect([...workdays(dayRows("2026-11-02", "2026-11-06"))].sort()).toEqual([1, 2, 3, 4, 5]);
    expect([...workdays(undefined)].sort()).toEqual([1, 2, 3, 4, 5]);
    // Sales go on on Saturdays.
    const sales = dayRows("2026-11-02", "2026-11-28", 1000, [7]);
    expect([...workdays(sales)].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    // One Saturday with data out of four does not make Saturday a working day.
    const field = { ...dayRows("2026-11-02", "2026-11-27", 1000), "2026-11-14": 900 };
    expect([...workdays(field)].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
