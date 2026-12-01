import { describe, expect, it } from "vitest";

import { withLocale } from "@/lib/i18n/server";
import { coverageOf, dayRows, loadedOn } from "@/tests/helpers/connect-coverage";

import { EMPTY_COVERAGE } from "./coverage";
import { uploadAdvice } from "./upload-advice";
import { adviceText, periodRuleText } from "./upload-text";

// 1 December 2026 is a Tuesday: yesterday, the day everything is brought up to, is 30 November.
const TODAY = "2026-12-01";
const main = (...args: Parameters<typeof adviceText>) => adviceText(...args).main;

describe("which period to export now", () => {
  it("a kind replaced by days: from its last loaded day, that day again, to yesterday", () => {
    const coverage = coverageOf({
      SU_VISIT: dayRows("2026-11-02", "2026-11-24"),
      SALE: dayRows("2026-09-01", "2026-11-30", 100, [7]),
    });
    const advice = uploadAdvice(coverage, TODAY);
    expect(advice.SU_VISIT).toMatchObject({
      status: "due",
      take: { type: "range", from: "2026-11-24", to: "2026-11-30" },
      through: "2026-11-24",
      lookback: false,
    });
    const text = adviceText(advice.SU_VISIT, TODAY);
    expect(text.main).toBe("Возьмите с 24 ноября по 30 ноября.");
    // Why the last loaded day is in the range again.
    expect(text.notes[0]).toContain("24 ноября");
    // Loaded up to yesterday: nothing to export, and where the next export starts.
    expect(advice.SALE).toMatchObject({ status: "fresh", take: null, next: "2026-11-30" });
    expect(main(advice.SALE, TODAY)).toBe(
      "Сейчас выгружать не нужно: загружено по 30 ноября. В следующий раз берите с 30 ноября по вчерашний день.",
    );
  });

  it("a weekend after the last loaded day is not something to export", () => {
    // Three weeks of field data, Monday to Friday, up to Friday 27 November.
    const coverage = coverageOf({ VISIT: dayRows("2026-11-09", "2026-11-27") });
    // On Monday yesterday was a Sunday: no working day has passed.
    expect(uploadAdvice(coverage, "2026-11-30").VISIT.status).toBe("fresh");
    expect(uploadAdvice(coverage, "2026-11-28").VISIT.status).toBe("fresh");
    // On Tuesday Monday is missing.
    expect(uploadAdvice(coverage, TODAY).VISIT).toMatchObject({
      status: "due",
      take: { type: "range", from: "2026-11-27", to: "2026-11-30" },
    });
  });

  it("records that go on changing are taken 30 days further back, not before their first day", () => {
    const long = coverageOf({ ORDER: dayRows("2026-09-01", "2026-11-23") });
    const order = uploadAdvice(long, TODAY).ORDER;
    expect(order).toMatchObject({
      status: "due",
      take: { type: "range", from: "2026-10-24", to: "2026-11-30" },
      lookback: true,
    });
    const text = adviceText(order, TODAY);
    expect(text.main).toBe("Возьмите с 24 октября по 30 ноября.");
    expect(text.notes.join(" ")).toContain("с запасом в 30 дней");
    // Rows by ID: the whole export does no harm.
    expect(text.notes.join(" ")).toContain("выгружайте всё");
    const short = coverageOf({ ORDER: dayRows("2026-11-02", "2026-11-23") });
    expect(uploadAdvice(short, TODAY).ORDER.take).toEqual({
      type: "range",
      from: "2026-11-02",
      to: "2026-11-30",
    });
    // Questionnaires do not change: no days to spare.
    const visits = coverageOf({ VISIT: dayRows("2026-09-01", "2026-11-23") });
    expect(uploadAdvice(visits, TODAY).VISIT.take).toEqual({
      type: "range",
      from: "2026-11-23",
      to: "2026-11-30",
    });
  });

  it("requests for payment are judged by when their export was made, not by their last row", () => {
    const payments = (exportDay: string | null, loadedDay = "2026-11-23") =>
      coverageOf(
        {},
        {
          kinds: {
            PAYMENT: { rows: 40, from: "2026-11-02", to: "2026-11-16", loadedDay, exportDay },
          },
        },
      );
    // No request since the 16th, but the export is of today: nothing to export.
    const fresh = uploadAdvice(payments("2026-12-01"), TODAY).PAYMENT;
    expect(fresh).toMatchObject({ status: "fresh", through: "2026-12-01", next: "2026-11-02" });
    expect(main(fresh, TODAY)).toContain("последняя выгрузка сделана 1 декабря");
    // An export of a week ago: the range goes back to the kind's first day (30 days to spare).
    const due = uploadAdvice(payments("2026-11-23"), TODAY).PAYMENT;
    expect(due).toMatchObject({
      status: "due",
      through: "2026-11-23",
      take: { type: "range", from: "2026-11-02", to: "2026-11-30" },
      lookback: true,
    });
    // Data loaded before the files were kept: the day it was loaded stands for the export.
    expect(uploadAdvice(payments(null, "2026-11-30"), TODAY).PAYMENT.status).toBe("fresh");
    expect(uploadAdvice(payments(null, "2026-11-20"), TODAY).PAYMENT.status).toBe("due");
  });

  it("a kind with nothing loaded starts where the other data starts", () => {
    const coverage = coverageOf({
      VISIT: dayRows("2026-11-09", "2026-11-30"),
      SALE: dayRows("2026-09-01", "2026-11-30"),
    });
    const advice = uploadAdvice(coverage, TODAY);
    // With the field data, not with the sales' three months.
    expect(advice.SU_VISIT).toMatchObject({
      status: "none",
      take: { type: "range", from: "2026-11-09", to: "2026-11-30" },
      linedUp: true,
    });
    expect(advice.OOS.take).toEqual({ type: "range", from: "2026-11-09", to: "2026-11-30" });
    const text = adviceText(advice.SU_VISIT, TODAY);
    expect(text.main).toBe("Возьмите с 9 ноября по 30 ноября.");
    expect(text.notes[0]).toBe(
      "С 9 ноября начинаются остальные загруженные данные — так даты сойдутся.",
    );
    // Nothing loaded at all: last month and this one.
    const empty = uploadAdvice(EMPTY_COVERAGE, "2026-12-15");
    expect(empty.SALE).toMatchObject({
      status: "none",
      take: { type: "range", from: "2026-11-01", to: "2026-12-14" },
      linedUp: false,
    });
    expect(uploadAdvice(EMPTY_COVERAGE, TODAY).VISIT.take).toEqual({
      type: "range",
      from: "2026-11-01",
      to: "2026-11-30",
    });
  });

  it("the route analysis: the month so far, and last month again when it was not loaded to its end", () => {
    const routes = (routeMonths: Record<string, string>) => coverageOf({}, { routeMonths });
    // On the 1st the month to export is the one that has just ended.
    const first = uploadAdvice(routes({ "2026-11": "2026-11-23" }), TODAY).ROUTE;
    expect(first).toMatchObject({
      status: "due",
      take: {
        type: "months",
        months: [
          {
            month: "2026-11",
            from: "2026-11-01",
            to: "2026-11-30",
            whole: true,
            loadedTo: "2026-11-23",
          },
        ],
      },
    });
    expect(main(first, TODAY)).toBe(
      "Возьмите ноябрь ещё раз целиком — с 1 ноября по 30 ноября (сейчас он загружен только по 23 ноября).",
    );
    // A week into December: November again and December so far, a file each.
    const both = uploadAdvice(routes({ "2026-11": "2026-11-23" }), "2026-12-08").ROUTE;
    expect(both.take).toMatchObject({
      months: [
        { month: "2026-11", whole: true, loadedTo: "2026-11-23" },
        { month: "2026-12", from: "2026-12-01", to: "2026-12-07", whole: false, loadedTo: null },
      ],
    });
    const text = adviceText(both, "2026-12-08");
    expect(text.main).toContain(
      "декабрь с первого числа по вчерашний день — с 1 декабря по 7 декабря",
    );
    expect(text.notes).toEqual(["Каждый месяц — отдельным файлом."]);
    // November loaded to its end: only December.
    const one = uploadAdvice(
      routes({ "2026-11": "2026-11-30", "2026-12": "2026-12-03" }),
      "2026-12-08",
    );
    expect(one.ROUTE.take).toMatchObject({
      months: [{ month: "2026-12", loadedTo: "2026-12-03" }],
    });
    // Up to yesterday: nothing to export.
    const fresh = uploadAdvice(
      routes({ "2026-11": "2026-11-30", "2026-12": "2026-12-07" }),
      "2026-12-08",
    );
    expect(fresh.ROUTE).toMatchObject({ status: "fresh", take: null, through: "2026-12-07" });
    expect(main(fresh.ROUTE, "2026-12-08")).toContain("декабрь загружен по 7 декабря");
  });

  it("the route analysis not loaded yet: every month the field data has", () => {
    const coverage = coverageOf({ OOS: dayRows("2026-10-12", "2026-11-30") });
    const advice = uploadAdvice(coverage, TODAY).ROUTE;
    expect(advice.status).toBe("none");
    expect(advice.take).toMatchObject({
      months: [
        { month: "2026-10", from: "2026-10-01", to: "2026-10-31", whole: true, loadedTo: null },
        { month: "2026-11", whole: true, loadedTo: null },
      ],
    });
    expect(main(advice, TODAY)).toBe(
      "Возьмите октябрь целиком — с 1 октября по 31 октября; ноябрь целиком — с 1 ноября по 30 ноября.",
    );
  });

  it("a whole table has no period: old after 30 days", () => {
    const coverage = coverageOf(
      {},
      {
        kinds: {
          CLIENT: loadedOn("2026-10-20"),
          SU_POSITION: loadedOn("2026-11-26"),
          SU_PERSON: loadedOn("2026-12-01"),
        },
      },
    );
    const advice = uploadAdvice(coverage, TODAY);
    expect(advice.CLIENT).toMatchObject({ status: "due", take: { type: "whole" }, age: 42 });
    expect(main(advice.CLIENT, TODAY)).toBe(
      "Загружено 20 октября (42 дня назад) — это больше 30 дней. Период не выбирается: выгрузите все строки заново.",
    );
    expect(advice.SU_POSITION).toMatchObject({ status: "fresh", take: null, age: 5 });
    expect(main(advice.SU_POSITION, TODAY)).toContain("загружено 26 ноября (5 дней назад)");
    expect(main(advice.SU_PERSON, TODAY)).toContain("(сегодня)");
    // The people come with the visit detail, in one workbook.
    expect(adviceText(advice.SU_PERSON, TODAY).notes[0]).toContain("одной книгой");
    const none = uploadAdvice(EMPTY_COVERAGE, TODAY);
    expect(none.CLIENT).toMatchObject({ status: "none", take: { type: "whole" } });
    expect(main(none.CLIENT, TODAY)).toBe("Период не выбирается — выгрузите все строки.");
  });

  it("says the year when it is not this one, and speaks English too", () => {
    const coverage = coverageOf({ SALE: dayRows("2026-12-01", "2026-12-28") });
    const advice = uploadAdvice(coverage, "2027-01-05").SALE;
    expect(main(advice, "2027-01-05")).toBe("Возьмите с 28 декабря 2026 г. по 4 января.");
    expect(withLocale("en", () => main(advice, "2027-01-05"))).toBe(
      "Take from 28 December 2026 to 4 January.",
    );
  });

  it("the samples file has the rule of each kind in words", () => {
    expect(periodRuleText("SALE")).toBe("С последнего загруженного дня по вчерашний день.");
    expect(periodRuleText("ORDER")).toContain("за 30 дней до последнего загруженного дня");
    expect(periodRuleText("PAYMENT")).toBe(periodRuleText("ORDER"));
    expect(periodRuleText("AUDIT")).toBe(periodRuleText("VISIT"));
    expect(periodRuleText("ROUTE")).toContain("Текущий месяц");
    expect(periodRuleText("CLIENT")).toContain("Период не выбирается");
  });
});
