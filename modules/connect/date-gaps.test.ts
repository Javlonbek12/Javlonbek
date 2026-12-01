import { describe, expect, it } from "vitest";

import { withLocale } from "@/lib/i18n/server";
import { coverageOf, dayRows, loadedOn } from "@/tests/helpers/connect-coverage";

import { EMPTY_COVERAGE } from "./coverage";
import { findGaps, matchedThrough, periodGaps, type Gap } from "./date-gaps";
import { gapText } from "./upload-text";

// 1 December 2026 is a Tuesday; November starts on a Sunday and ends on a Monday.
const TODAY = "2026-12-01";
const NOV = { from: "2026-11-02", to: "2026-11-30" };
const field = (to = NOV.to, from = NOV.from) => dayRows(from, to, 1000);
// Everything loaded for the same days: the visit detail, the bot's three exports, sales (with
// Saturdays), November's route analysis and the tables.
const matched = () =>
  coverageOf(
    {
      SU_VISIT: field(),
      VISIT: field(),
      OOS: field(),
      ORDER: dayRows(NOV.from, NOV.to, 150),
      SALE: dayRows("2026-09-01", NOV.to, 1500, [7]),
    },
    {
      routeMonths: { "2026-11": "2026-11-30" },
      kinds: { CLIENT: loadedOn("2026-11-30"), SU_POSITION: loadedOn("2026-11-30") },
    },
  );
const short = (gaps: Gap[]) =>
  gaps.map((g) => `${g.kind} ${g.type}${g.viaRoute ? " via route" : ""} ${g.from}..${g.to}`);

describe("dates that do not match", () => {
  it("finds nothing when everything reaches the same day", () => {
    expect(findGaps(matched(), TODAY)).toEqual([]);
    expect(matchedThrough(matched(), TODAY)).toBe("2026-11-30");
    expect(findGaps(EMPTY_COVERAGE, TODAY)).toEqual([]);
    expect(matchedThrough(EMPTY_COVERAGE, TODAY)).toBeNull();
    // Sales of three months without anything else of September and October are not a mismatch:
    // nothing is counted from those days.
    const history = coverageOf({ SALE: dayRows("2026-09-01", NOV.to, 1500, [7]) });
    expect(findGaps(history, TODAY)).toEqual([]);
  });

  it("everything a week old is no mismatch: the data only does not reach yesterday", () => {
    const old = coverageOf(
      {
        SU_VISIT: field("2026-11-23"),
        VISIT: field("2026-11-23"),
        OOS: field("2026-11-23"),
        ORDER: dayRows(NOV.from, "2026-11-23", 150),
        SALE: dayRows("2026-09-01", "2026-11-23", 1500, [7]),
      },
      { routeMonths: { "2026-11": "2026-11-23" } },
    );
    // The month has ended, but nothing else has the days after the route's export either.
    expect(findGaps(old, TODAY).filter((g) => g.type !== "table")).toEqual([]);
    expect(matchedThrough(old, TODAY)).toBe("2026-11-23");
  });

  it("a kind that ends earlier: the days the others have after its last day", () => {
    const coverage = matched();
    coverage.days.SALE = dayRows("2026-09-01", "2026-11-21", 1500, [7]);
    coverage.kinds.SALE = { ...coverage.kinds.SALE!, to: "2026-11-21" };
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual(["SALE tail 2026-11-23..2026-11-30"]);
    const [gap] = gaps;
    // The working days only: the Sunday inside is not expected of anybody.
    expect(gap!.dates).toEqual([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-30",
    ]);
    expect(gap).toMatchObject({ loaded: "2026-11-21", recent: true, viaRoute: false });
    expect(gap!.blocks).toEqual(["orderSales", "oosPath", "zoneSales", "attention"]);
    expect(gap!.against).toEqual(expect.arrayContaining(["ORDER", "OOS", "ROUTE"]));
    const text = gapText(gap!, TODAY);
    expect(text.title).toBe("Продажи (отчёт по продажам): нет за 23–30 ноября");
    expect(text.detail).toContain("Загружено по 21 ноября. А по 30 ноября уже есть: ");
    expect(text.detail).toContain("Заказы");
    expect(text.blocks).toContain("Продажи после заказа (3 дня)");
    expect(text.fix).toBe("Продажи (отчёт по продажам) — за 23–30 ноября.");
    expect(matchedThrough(coverage, TODAY)).toBe("2026-11-21");
  });

  it("a kind that starts later, and days missing inside", () => {
    const coverage = matched();
    // Stock checks start a week later and miss three days in the middle.
    const oos = field(NOV.to, "2026-11-09");
    for (const day of ["2026-11-17", "2026-11-18", "2026-11-19"]) delete oos[day];
    // One day alone is not reported.
    delete oos["2026-11-25"];
    coverage.days.OOS = oos;
    coverage.kinds.OOS = { ...coverage.kinds.OOS!, from: "2026-11-09" };
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual([
      "OOS hole 2026-11-17..2026-11-19",
      "OOS head 2026-11-02..2026-11-06",
    ]);
    expect(gaps[1]!.loaded).toBe("2026-11-09");
    expect(gaps[0]!.blocks).toEqual(["visits", "oos", "attention"]);
    const hole = gapText(gaps[0]!, TODAY);
    expect(hole.title).toBe("Проверки остатков (OOS): пропуск 17–19 ноября");
    // Rows by ID: an export that has the days.
    expect(hole.fix).toBe("Проверки остатков (OOS) — выгрузку, в которой есть 17–19 ноября.");
    expect(gapText(gaps[1]!, TODAY).detail).toContain(
      "Загружено с 9 ноября. А с 2 ноября уже есть: ",
    );
  });

  it("a few rows on a day off or on the day of the export expect nothing", () => {
    const coverage = matched();
    // Questionnaires on a Saturday and this morning's first ones.
    coverage.days.VISIT = { ...coverage.days.VISIT!, "2026-11-21": 12, [TODAY]: 900 };
    coverage.kinds.VISIT = { ...coverage.kinds.VISIT!, to: TODAY };
    expect(findGaps(coverage, TODAY)).toEqual([]);
    // The next day yesterday's questionnaires are expected of what is counted with them: the
    // visits and the stock checks.
    expect(short(findGaps(coverage, "2026-12-02"))).toEqual([
      "SU_VISIT tail 2026-12-01..2026-12-01",
      "OOS tail 2026-12-01..2026-12-01",
    ]);
  });

  it("Smart Up visits: the route analysis stands in for the detail, and that is said apart", () => {
    const coverage = matched();
    coverage.days.SU_VISIT = field("2026-11-06");
    coverage.kinds.SU_VISIT = { ...coverage.kinds.SU_VISIT!, to: "2026-11-06" };
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual(["SU_VISIT tail via route 2026-11-09..2026-11-30"]);
    expect(gaps[0]!.blocks).toEqual(["visits", "attention"]);
    expect(gapText(gaps[0]!, TODAY).detail).toContain("берутся из «Анализа маршрута»");
    // The visits still reach the end of the month.
    expect(matchedThrough(coverage, TODAY)).toBe("2026-11-30");
    // Without the route nothing covers those days.
    coverage.routeMonths = {};
    delete coverage.kinds.ROUTE;
    const hard = findGaps(coverage, TODAY).filter((g) => g.kind === "SU_VISIT");
    expect(short(hard)).toEqual(["SU_VISIT tail 2026-11-09..2026-11-30"]);
    expect(hard[0]!.blocks).toEqual(["visits", "attention"]);
    expect(matchedThrough(coverage, TODAY)).toBe("2026-11-06");
  });

  it("no visits of Smart Up at all, or no questionnaires", () => {
    const bot = coverageOf({ VISIT: field(), OOS: field() });
    const gaps = findGaps(bot, TODAY);
    expect(short(gaps)).toEqual([
      "SU_VISIT none 2026-11-02..2026-11-30",
      "ORDER none 2026-11-02..2026-11-30",
    ]);
    expect(gapText(gaps[0]!, TODAY).title).toBe("Визиты Smart Up (детализация): не загружено");
    // Either way of having the visits will do.
    expect(gapText(gaps[0]!, TODAY).fix).toBe(
      "«Анализ маршрута» за эти месяцы и «Визиты Smart Up (время визитов)» за 2–30 ноября — или «Визиты Smart Up (детализация)» за 2–30 ноября.",
    );
    // Only the route analysis: the visits come from it, and what is missing is their times —
    // the visit-time report, or the detail in its place.
    const routed = coverageOf(
      { VISIT: field(), OOS: field(), ORDER: field() },
      { routeMonths: { "2026-11": "2026-11-30" } },
    );
    const viaRoute = findGaps(routed, TODAY).filter((g) => g.kind.startsWith("SU_VISIT"));
    expect(short(viaRoute)).toEqual(["SU_VISIT_TIME none via route 2026-11-02..2026-11-30"]);
    expect(viaRoute[0]!.blocks).toEqual(["visits", "attention"]);
    const text = gapText(viaRoute[0]!, TODAY);
    expect(text.title).toBe("Визиты Smart Up (время визитов): не загружено");
    expect(text.detail).toContain("«во время визита» не проверяется");
    expect(text.fix).toBe(
      "Визиты Smart Up (время визитов) — за 2–30 ноября. Подойдёт и «Визиты Smart Up (детализация)» за те же дни: в ней есть и визиты, и их время.",
    );
  });

  // The owner's working set: the route analysis (plan and fact) with the visit times, the
  // bot's exports, sales and the tables — no visit detail at all.
  const routeAndTimes = (timesTo = NOV.to, timesFrom = NOV.from) =>
    coverageOf(
      {
        // Reps and TSMs alike: Saturdays too.
        SU_VISIT_TIME: dayRows(timesFrom, timesTo, 3000, [7]),
        VISIT: field(),
        OOS: field(),
        ORDER: dayRows(NOV.from, NOV.to, 150),
        SALE: dayRows("2026-09-01", NOV.to, 1500, [7]),
      },
      {
        routeMonths: { "2026-11": "2026-11-30" },
        kinds: { CLIENT: loadedOn("2026-11-30"), SU_POSITION: loadedOn("2026-11-30") },
      },
    );

  it("the route analysis with the visit times lacks nothing: the detail is not asked for", () => {
    expect(findGaps(routeAndTimes(), TODAY)).toEqual([]);
    expect(matchedThrough(routeAndTimes(), TODAY)).toBe("2026-11-30");
    // The same next to an old visit detail of September: the times are what is in use.
    const withOldDetail = routeAndTimes();
    withOldDetail.days.SU_VISIT = field("2026-09-30", "2026-09-01");
    withOldDetail.kinds.SU_VISIT = {
      rows: 1000,
      from: "2026-09-01",
      to: "2026-09-30",
      loadedDay: null,
      exportDay: null,
    };
    expect(findGaps(withOldDetail, TODAY).filter((g) => g.kind === "SU_VISIT")).toEqual([]);
  });

  it("the visit times end earlier than the route analysis and the bot's data", () => {
    const gaps = findGaps(routeAndTimes("2026-11-21"), TODAY);
    expect(short(gaps)).toEqual(["SU_VISIT_TIME tail via route 2026-11-23..2026-11-30"]);
    const [gap] = gaps;
    // The bot's working days: the Saturday inside has no questionnaires to check against.
    expect(gap!.dates).toHaveLength(6);
    expect(gap).toMatchObject({ loaded: "2026-11-21", recent: true });
    expect(gap!.blocks).toEqual(["visits", "attention"]);
    expect(gap!.against).toEqual(expect.arrayContaining(["VISIT", "OOS"]));
    const text = gapText(gap!, TODAY);
    expect(text.title).toBe("Визиты Smart Up (время визитов): нет за 23–30 ноября");
    expect(text.detail).toContain("Загружено по 21 ноября. А по 30 ноября уже есть: ");
    expect(text.detail).toContain("берутся из «Анализа маршрута»");
    // The report in use is the one asked for, and no other.
    expect(text.fix).toBe("Визиты Smart Up (время визитов) — за 23–30 ноября.");
    // The visits themselves are there: the day everything reaches does not move, and the
    // analytics page says it at the block, not in its notice.
    expect(matchedThrough(routeAndTimes("2026-11-21"), TODAY)).toBe("2026-11-30");
    expect(periodGaps(gaps, NOV, TODAY)).toEqual([]);
    // It starts later, and misses days inside: the same thresholds as any daily kind.
    const late = routeAndTimes(NOV.to, "2026-11-09");
    for (const day of ["2026-11-17", "2026-11-18"]) delete late.days.SU_VISIT_TIME![day];
    // One day alone is not reported.
    delete late.days.SU_VISIT_TIME!["2026-11-26"];
    expect(short(findGaps(late, TODAY))).toEqual([
      "SU_VISIT_TIME hole via route 2026-11-17..2026-11-18",
      "SU_VISIT_TIME head via route 2026-11-02..2026-11-06",
    ]);
  });

  it("the visit times without the route analysis of their month do nothing by themselves", () => {
    // The times go on into December; December's route analysis is not loaded yet.
    const coverage = routeAndTimes("2026-12-05");
    const bot = field("2026-12-05");
    coverage.days.VISIT = bot;
    coverage.days.OOS = bot;
    coverage.kinds.VISIT = { ...coverage.kinds.VISIT!, to: "2026-12-05" };
    coverage.kinds.OOS = { ...coverage.kinds.OOS!, to: "2026-12-05" };
    const gaps = findGaps(coverage, "2026-12-07").filter((g) => g.kind === "ROUTE");
    expect(short(gaps)).toEqual(["ROUTE month 2026-12-01..2026-12-05"]);
    expect(gaps[0]!.blocks).toEqual(expect.arrayContaining(["visits", "attention"]));
    expect(gaps[0]!.against).toEqual(expect.arrayContaining(["SU_VISIT_TIME", "VISIT", "OOS"]));
    const text = gapText(gaps[0]!, "2026-12-07");
    expect(text.title).toBe("Анализ маршрута: нет за декабрь");
    expect(text.detail).toContain(
      "Отчёт с временем визитов сам визиты не считает: план и факт берутся из «Анализа маршрута».",
    );
    expect(text.fix).toBe("«Анализ маршрута» за декабрь целиком.");
    // Nothing is said of the detail, and the times have nothing missing.
    expect(findGaps(coverage, "2026-12-07").filter((g) => g.kind.startsWith("SU_"))).toEqual([]);
    // The times alone, with nothing else of Smart Up and no bot data: still the route analysis.
    const alone = coverageOf({ SU_VISIT_TIME: dayRows(NOV.from, NOV.to, 3000, [7]) });
    const lonely = findGaps(alone, TODAY);
    expect(short(lonely)).toEqual(["ROUTE month 2026-11-02..2026-11-30"]);
    expect(lonely[0]!.against).toEqual(["SU_VISIT_TIME"]);
    expect(lonely[0]!.blocks).toEqual(["visits", "attention"]);
  });

  it("with the visit detail in use, the times fill its days and are asked for nowhere", () => {
    // The detail ends on the 6th; the route analysis covers the month; the times reach the 20th.
    const coverage = matched();
    coverage.days.SU_VISIT = field("2026-11-21");
    coverage.kinds.SU_VISIT = { ...coverage.kinds.SU_VISIT!, to: "2026-11-21" };
    coverage.days.SU_VISIT_TIME = dayRows(NOV.from, "2026-11-13", 3000, [7]);
    coverage.kinds.SU_VISIT_TIME = {
      rows: 30000,
      from: NOV.from,
      to: "2026-11-13",
      loadedDay: null,
      exportDay: null,
    };
    const gaps = findGaps(coverage, TODAY);
    // The detail is the later of the two: its own tail, where the route stands in alone.
    expect(short(gaps)).toEqual(["SU_VISIT tail via route 2026-11-23..2026-11-30"]);
    expect(gapText(gaps[0]!, TODAY).fix).toBe(
      "Визиты Smart Up (время визитов) — за 23–30 ноября. Подойдёт и «Визиты Smart Up (детализация)» за те же дни: в ней есть и визиты, и их время.",
    );
    // The times reach further than the detail: they are the report in use from then on.
    coverage.days.SU_VISIT_TIME = dayRows(NOV.from, "2026-11-28", 3000, [7]);
    coverage.kinds.SU_VISIT_TIME = { ...coverage.kinds.SU_VISIT_TIME, to: "2026-11-28" };
    expect(short(findGaps(coverage, TODAY))).toEqual([
      "SU_VISIT_TIME tail via route 2026-11-30..2026-11-30",
    ]);
  });

  it("sales and the route analysis are extras: not asked for until one is loaded", () => {
    const coverage = coverageOf({
      SU_VISIT: field(),
      VISIT: field(),
      OOS: field(),
      ORDER: field(),
    });
    expect(findGaps(coverage, TODAY)).toEqual([]);
  });

  it("the route analysis: a month missing, a month exported before it ended, a month behind", () => {
    const days = {
      SU_VISIT: field(NOV.to, "2026-10-05"),
      VISIT: field(NOV.to, "2026-10-05"),
      OOS: field(NOV.to, "2026-10-05"),
      ORDER: field(NOV.to, "2026-10-05"),
    };
    // October's route is not loaded.
    const missing = findGaps(coverageOf(days, { routeMonths: { "2026-11": "2026-11-30" } }), TODAY);
    expect(short(missing).filter((g) => g.startsWith("ROUTE"))).toEqual([
      "ROUTE month 2026-10-05..2026-10-30",
    ]);
    const month = missing.find((g) => g.kind === "ROUTE")!;
    // October is before last month: an old period.
    expect(month.recent).toBe(false);
    expect(month.blocks).toEqual(["followUp", "oosPath", "attention"]);
    expect(gapText(month, TODAY).title).toBe("Анализ маршрута: нет за октябрь");
    expect(gapText(month, TODAY).fix).toBe("«Анализ маршрута» за октябрь целиком.");
    // October's route was exported on the 23rd; the data goes on to the 30th.
    const partial = findGaps(
      coverageOf(days, { routeMonths: { "2026-10": "2026-10-23", "2026-11": "2026-11-30" } }),
      TODAY,
    ).filter((g) => g.kind === "ROUTE");
    expect(short(partial)).toEqual(["ROUTE monthPartial 2026-10-26..2026-10-30"]);
    expect(partial[0]).toMatchObject({ loaded: "2026-10-23" });
    expect(partial[0]!.blocks).toEqual(["followUp", "oosPath", "routes", "zoneSales", "attention"]);
    expect(gapText(partial[0]!, TODAY).title).toBe(
      "Анализ маршрута: октябрь загружен только по 23 октября",
    );
    // The current month's route is a week behind the rest.
    const behind = findGaps(
      coverageOf(
        {
          VISIT: field("2026-12-09"),
          OOS: field("2026-12-09"),
          SU_VISIT: field("2026-12-09"),
          ORDER: field("2026-12-09"),
        },
        { routeMonths: { "2026-11": "2026-11-30", "2026-12": "2026-12-03" } },
      ),
      "2026-12-10",
    ).filter((g) => g.kind === "ROUTE");
    expect(short(behind)).toEqual(["ROUTE tail 2026-12-04..2026-12-09"]);
    expect(gapText(behind[0]!, "2026-12-10").fix).toBe(
      "«Анализ маршрута» за декабрь — с первого числа по 9 декабря.",
    );
  });

  it("requests for payment: an export more than three days older than the rest", () => {
    const withPayments = (exportDay: string) => {
      const coverage = matched();
      coverage.kinds.PAYMENT = {
        rows: 40,
        from: "2026-11-02",
        to: "2026-11-16",
        loadedDay: exportDay,
        exportDay,
      };
      return findGaps(coverage, TODAY).filter((g) => g.kind === "PAYMENT");
    };
    // No request since the 16th is normal; the export of Friday next to Monday's data is fine.
    expect(withPayments("2026-11-27")).toEqual([]);
    const [gap] = withPayments("2026-11-20");
    expect(gap).toMatchObject({
      type: "export",
      from: "2026-11-21",
      to: "2026-11-30",
      loaded: "2026-11-20",
      blocks: ["ism"],
    });
    expect(gapText(gap!, TODAY).title).toBe(
      "Заявки на оплату ISM: последняя выгрузка сделана 20 ноября",
    );
  });

  it("the tables a block reads: missing, or loaded long ago", () => {
    const coverage = matched();
    delete coverage.kinds.SU_POSITION;
    coverage.kinds.CLIENT = loadedOn("2026-10-20");
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual(["SU_POSITION table null..null", "CLIENT tableOld null..null"]);
    expect(gaps[0]!.blocks).toContain("routes");
    expect(gaps[1]).toMatchObject({ age: 42, loaded: "2026-10-20", recent: true });
    expect(gapText(gaps[1]!, TODAY).title).toBe(
      "Клиенты Smart Up (база точек): загружено 42 дня назад",
    );
    expect(gapText(gaps[0]!, TODAY).fix).toContain("период не выбирается");
    // Nobody asks for the tables before there is a route analysis: the visits are counted
    // without them.
    const bot = coverageOf({ VISIT: field(), OOS: field(), ORDER: field(), SU_VISIT: field() });
    expect(findGaps(bot, TODAY)).toEqual([]);
  });

  it("sales stored before the rep and the money were read", () => {
    const coverage = matched();
    coverage.legacySales = { from: "2026-11-02", to: "2026-11-07" };
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual(["SALE legacy 2026-11-02..2026-11-07"]);
    expect(gaps[0]!.blocks).toEqual(["zoneSales"]);
  });

  it("the notice of a period: only its days, only what its blocks lack", () => {
    const coverage = matched();
    coverage.days.SALE = dayRows("2026-09-01", "2026-11-21", 1500, [7]);
    coverage.kinds.SALE = { ...coverage.kinds.SALE!, to: "2026-11-21" };
    coverage.days.SU_VISIT = field("2026-11-13");
    coverage.kinds.SU_VISIT = { ...coverage.kinds.SU_VISIT!, to: "2026-11-13" };
    coverage.kinds.CLIENT = loadedOn("2026-10-01");
    coverage.kinds.PAYMENT = loadedOn("2026-11-10", {
      from: "2026-11-02",
      to: "2026-11-09",
      exportDay: "2026-11-10",
    });
    const gaps = findGaps(coverage, TODAY);
    expect(short(gaps)).toEqual([
      "SALE tail 2026-11-23..2026-11-30",
      "PAYMENT export 2026-11-11..2026-11-30",
      "CLIENT tableOld null..null",
      "SU_VISIT tail via route 2026-11-16..2026-11-30",
    ]);
    // The week before the sales end: only the payments, whose block is counted by the months
    // the period touches — November's requests are as of the 10th.
    const week = periodGaps(gaps, { from: "2026-11-16", to: "2026-11-22" }, TODAY, "exec");
    expect(short(week)).toEqual(["PAYMENT export 2026-11-11..2026-11-30"]);
    // The week after: the sales' gap cut to the week's days. The visits taken from the route
    // analysis and the old table are said elsewhere.
    const last = periodGaps(gaps, { from: "2026-11-23", to: "2026-11-29" }, TODAY, "exec");
    expect(short(last)).toEqual([
      "SALE tail 2026-11-23..2026-11-28",
      "PAYMENT export 2026-11-11..2026-11-30",
    ]);
    // Today is never asked for, so a period that starts today lacks nothing.
    expect(periodGaps(gaps, { from: TODAY, to: "2026-12-06" }, TODAY)).toEqual([]);
    // A period in October: its days and its month's requests are all there.
    expect(periodGaps(gaps, { from: "2026-10-05", to: "2026-10-11" }, TODAY)).toEqual([]);
    // An executor's page has no «Требует внимания».
    const mine = periodGaps(gaps, { from: "2026-11-23", to: "2026-11-29" }, TODAY, "executor");
    expect(mine[0]!.blocks).toEqual(["orderSales", "oosPath", "zoneSales"]);
  });

  it("words in English", () => {
    const coverage = matched();
    coverage.days.SALE = dayRows("2026-09-01", "2026-11-21", 1500, [7]);
    coverage.kinds.SALE = { ...coverage.kinds.SALE!, to: "2026-11-21" };
    const [gap] = findGaps(coverage, TODAY);
    expect(withLocale("en", () => gapText(gap!, TODAY).title)).toMatch(
      /^Sales \(sales report\): nothing for 23\s?–\s?30 November$/,
    );
  });
});
