import { describe, expect, it } from "vitest";

import type { OosRecord, RouteCode, RouteRecord, VisitRecord, VisitTimeDayRecord } from "./parse";
import { inTimeNote } from "./report";
import {
  indexVisitTimes,
  isRouteVisit,
  routeVisitsNote,
  routeVisitTimes,
  visitsFromRoutes,
  type RouteVisitSource,
} from "./route-visits";
import {
  analyzeVisits,
  checkVisit,
  finalMarketVisits,
  finalOosChecks,
  STORE_OPEN_QUESTION,
  storeDay,
  tsmRows,
  visitSections,
  visitTimesText,
} from "./visits";

// Synthetic data only: TSM_TST_* / DR_TST_* zones, «Тест …» people, stores 9000xx.

const route = (
  zone: string,
  store: number,
  days: Record<string, RouteCode>,
  extra: Partial<RouteRecord> = {},
): RouteRecord => ({
  id: `2026-11|${zone}|${store}`,
  storeCode: String(store),
  storeName: `Тест магазин ${store}`,
  city: "Тестоград",
  channel: null,
  at: "",
  day: "2026-11-12",
  month: "2026-11",
  person: zone,
  staff: zone,
  days,
  ...extra,
});

const PERIOD = { from: "2026-11-09", to: "2026-11-15" };
const ROUTES = [
  route("TSM_TST_1", 900001, { "02": "P", "09": "PD", "10": "X", "11": "U", "12": "O" }),
  // A supervisor came along on the 9th and alone on the 10th.
  route("TSM_TST_1", 900001, { "09": "U", "10": "UD" }, { staff: "Senior TST" }),
  route("TSM_TST_1", 900002, { "09": "P" }),
  // The distributor's reps and the office are not TSMs.
  route("DR_TST_1", 900001, { "09": "PD" }),
  route("Тест (Office)", 900003, { "09": "P" }),
];

const mv = (day: string, time: string, extra: Partial<VisitRecord> = {}): VisitRecord => ({
  id: `MV-${day}`,
  storeCode: "900001",
  storeName: "Тест магазин 900001",
  city: "Тестоград",
  channel: null,
  at: `${day}T${time}`,
  day,
  month: "2026-11",
  person: "TSM_TST_1 - Тест Первый",
  template: "Тестовая анкета",
  status: "Выполнено",
  percent: null,
  creator: null,
  doneAt: null,
  taskStatus: null,
  problems: 0,
  problemList: [],
  photos: 1,
  answers: [{ q: STORE_OPEN_QUESTION, a: "Да" }],
  unanswered: [],
  ...extra,
});

const oos = (day: string, time: string): OosRecord => ({
  id: `OOS-${day}`,
  storeCode: "900001",
  storeName: "Тест магазин 900001",
  city: "Тестоград",
  channel: null,
  at: `${day}T${time}`,
  day,
  month: "2026-11",
  person: "TSM_TST_1 - Тест Первый",
  missing: 0,
  low: 0,
  orderCreated: false,
  orderNo: null,
  delivery: null,
  skus: {},
});

describe("Smart Up visits from the route analysis", () => {
  it("reads the TSMs' zones: planned made, not made, still ahead, out of plan", () => {
    const { visits, days } = visitsFromRoutes(ROUTES, PERIOD);
    // The 12th is still ahead (O): no visit yet, so not a plan missed.
    expect(days).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
    expect(
      visits
        .map((v) => [v.id, v.planned, v.planDay, v.factDay])
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      // A joint visit (the TSM's «PD» and a supervisor's «U») is the planned visit.
      ["route|TSM_TST_1|900001|2026-11-09", true, "2026-11-09", "2026-11-09"],
      // Planned and not made; the supervisor's own visit that day is one out of plan.
      ["route|TSM_TST_1|900001|2026-11-10", true, "2026-11-10", null],
      ["route|TSM_TST_1|900001|2026-11-10|u", false, null, "2026-11-10"],
      ["route|TSM_TST_1|900001|2026-11-11", false, null, "2026-11-11"],
      ["route|TSM_TST_1|900002|2026-11-09", true, "2026-11-09", "2026-11-09"],
    ]);
    expect(visits[0]).toMatchObject({
      person: "TSM_TST_1",
      city: "TSM_TST_1",
      organization: "Тестоград",
      storeCode: "900001",
      storeName: "Тест магазин 900001",
      day: "2026-11-09",
      month: "2026-11",
      start: null,
      finish: null,
    });
    expect(visits.every(isRouteVisit)).toBe(true);
    expect(isRouteVisit({ id: "7001" })).toBe(false);
  });

  it("leaves the days that have a visit detail to it", () => {
    const { visits, days } = visitsFromRoutes(ROUTES, {
      ...PERIOD,
      covered: new Set(["2026-11-09", "2026-11-10"]),
    });
    expect(days).toEqual(["2026-11-11"]);
    expect(visits.map((v) => v.day)).toEqual(["2026-11-11"]);
  });

  it("never says «not during the visit»: there is no time to check against", () => {
    const { visits } = visitsFromRoutes(ROUTES, PERIOD);
    const visit = visits.find((v) => v.id === "route|TSM_TST_1|900001|2026-11-09")!;
    // Late in the evening: the same store and day is enough.
    const late = mv("2026-11-09", "23:40");
    const check = checkVisit(
      visit,
      finalMarketVisits([late]).get(storeDay("900001", "2026-11-09")),
      finalOosChecks([oos("2026-11-09", "23:50")]).get(storeDay("900001", "2026-11-09")),
    );
    expect(check).toMatchObject({
      status: "ok",
      issues: [],
      mvInTime: null,
      oosInTime: null,
      otherEmployee: false,
    });
    // By someone else is still seen.
    const other = checkVisit(
      visit,
      finalMarketVisits([mv("2026-11-09", "10:00", { person: "TSM_TST_2 - Тест Второй" })]).get(
        storeDay("900001", "2026-11-09"),
      ),
      undefined,
    );
    expect(other.issues).toEqual(["noOos", "otherEmployee"]);
  });

  it("keeps such visits out of the «during the visit» share", () => {
    const { visits, days } = visitsFromRoutes(ROUTES, PERIOD);
    const analysis = analyzeVisits({
      suVisits: visits,
      routeDays: days,
      mv: [mv("2026-11-09", "23:40")],
      oos: [oos("2026-11-09", "23:50")],
      orders: [],
      people: [],
    });
    const v = visitSections(analysis).visits;
    expect(v).toMatchObject({
      // 900001 on the 9th and 10th, 900002 on the 9th; the 12th is still ahead.
      planned: 3,
      visited: 2,
      notVisited: 1,
      unplanned: 2,
      withConnect: 1,
      allGood: 1,
      timed: 0,
      inTime: 0,
    });
    expect(v.status.notInTime).toBe(0);
    expect(tsmRows(analysis, ["TSM_TST_1"])[0]).toMatchObject({
      planned: 3,
      visited: 2,
      withConnect: 1,
      timed: 0,
    });
  });
});

// The visit-time report («Конструктор отчётов»), a person's day per record.
const timesOf = (
  staff: string,
  day: string,
  visits: Record<string, string>,
): VisitTimeDayRecord => ({
  id: `${staff.toLowerCase()}|${day}`,
  storeCode: "",
  storeName: "",
  city: "Тестоград",
  channel: null,
  at: `${day}T00:00`,
  day,
  month: day.slice(0, 7),
  person: staff,
  staff,
  zones: [staff],
  visits,
  count: Object.values(visits).reduce((sum, times) => sum + times.split(",").length, 0),
  timed: 0,
  sum: 0,
});

describe("Smart Up visits from the route analysis: their times from the visit-time report", () => {
  // The report writes the code its own way; the 9th has two visits to 900001 and one with no
  // time known to 900002; the supervisor's own visit of the 10th; nothing of TSM_TST_1's 11th.
  const TIMES = indexVisitTimes([
    timesOf("Tsm  tst 1", "2026-11-09", { "900001": "16:02-16:10,10:15-10:21", "900002": "?" }),
    timesOf("Senior TST", "2026-11-10", { "900001": "12:00-12:07" }),
    timesOf("DR_TST_1", "2026-11-09", { "900001": "09:00-09:04" }),
    timesOf("DR_TST_1", "2026-11-11", { "900009": "09:00-09:04" }),
  ]);
  const read = (extra: { covered?: Set<string> } = {}) =>
    visitsFromRoutes(ROUTES, { ...PERIOD, times: TIMES, ...extra });
  const byId = (id: string) => read().visits.find((v) => v.id === id)!;

  it("a made visit takes the times of the same person, client and day", () => {
    const { visits, days, timeDays } = read();
    expect(days).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
    // The 11th is in the report, though with nobody's visit that is on these routes.
    expect(timeDays).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
    expect(
      visits
        .map((v) => [v.id, v.start, v.finish, v.spans?.length ?? null])
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      // Two visits that day: from the first start to the last end, each kept.
      ["route|TSM_TST_1|900001|2026-11-09", "10:15", "16:10", 2],
      // Planned and not made: no times, whoever else was there.
      ["route|TSM_TST_1|900001|2026-11-10", null, null, null],
      // The supervisor's visit out of plan has the supervisor's times.
      ["route|TSM_TST_1|900001|2026-11-10|u", "12:00", "12:07", null],
      // No row in the report: the visit stays without times.
      ["route|TSM_TST_1|900001|2026-11-11", null, null, null],
      // A row whose time is not known is no time either.
      ["route|TSM_TST_1|900002|2026-11-09", null, null, null],
    ]);
    expect(visits.every(isRouteVisit)).toBe(true);
    expect(byId("route|TSM_TST_1|900001|2026-11-09")).toMatchObject({
      at: "2026-11-09T10:15",
      planned: true,
      factDay: "2026-11-09",
    });
    expect(visitTimesText(byId("route|TSM_TST_1|900001|2026-11-09"))).toBe(
      "10:15–10:21, 16:02–16:10",
    );
    expect(visitTimesText(byId("route|TSM_TST_1|900001|2026-11-11"))).toBeNull();
    expect(routeVisitTimes(visits)).toEqual({ made: 4, timed: 2 });
  });

  it("«во время визита» is checked against each visit of the day, not the hours between", () => {
    const visit = byId("route|TSM_TST_1|900001|2026-11-09");
    const check = (mvTime: string, oosTime: string) =>
      checkVisit(
        visit,
        finalMarketVisits([mv("2026-11-09", mvTime)]).get(storeDay("900001", "2026-11-09")),
        finalOosChecks([oos("2026-11-09", oosTime)]).get(storeDay("900001", "2026-11-09")),
      );
    // In the morning visit and in the evening one (15 minutes either side).
    expect(check("10:30", "16:20")).toMatchObject({
      status: "ok",
      mvInTime: true,
      oosInTime: true,
    });
    // Noon is between the two visits: not during a visit.
    expect(check("12:00", "16:05")).toMatchObject({
      status: "notInTime",
      mvInTime: false,
      oosInTime: true,
    });
    expect(check("10:16", "23:50").issues).toEqual(["notInTime"]);
    // A visit without times is still not checked.
    const untimed = checkVisit(
      byId("route|TSM_TST_1|900001|2026-11-11"),
      finalMarketVisits([mv("2026-11-11", "23:40")]).get(storeDay("900001", "2026-11-11")),
      undefined,
    );
    expect(untimed).toMatchObject({ mvInTime: null, oosInTime: null, issues: ["noOos"] });
  });

  it("the share «во время визита» counts the visits with times only", () => {
    const { visits, days } = read();
    const analysis = analyzeVisits({
      suVisits: visits,
      routeDays: days,
      // The 9th: store 900001 at noon (not in time); store 900002 has no time to check.
      mv: [
        mv("2026-11-09", "12:00"),
        mv("2026-11-09", "09:00", {
          id: "MV-2",
          storeCode: "900002",
          storeName: "Тест магазин 900002",
        }),
      ],
      oos: [],
      orders: [],
      people: [],
    });
    const v = visitSections(analysis).visits;
    expect(v).toMatchObject({ visited: 2, withConnect: 2, timed: 1, inTime: 0, inTimeRate: 0 });
    // «Нет OOS» comes first among the issues; the time is the second one of 900001.
    expect(v.status.noOos).toBe(2);
    expect(inTimeNote(v)).toBe("из 1 визитов с известным временем (с Connect всего 2)");
    // Nothing timed: said as not checked; everything timed, or nothing to time: the usual note.
    expect(inTimeNote({ timed: 0, withConnect: 2 })).toBe("нет времени визита — не проверяется");
    expect(inTimeNote({ timed: 2, withConnect: 2 })).toBe("из визитов с Connect");
    expect(inTimeNote({ timed: 0, withConnect: 0 })).toBe("из визитов с Connect");
  });

  it("a day with a visit detail stays the detail's, whatever the report has", () => {
    const { visits, days, timeDays } = read({ covered: new Set(["2026-11-09"]) });
    expect(days).toEqual(["2026-11-10", "2026-11-11"]);
    expect(timeDays).toEqual(["2026-11-10", "2026-11-11"]);
    expect(visits.some((v) => v.day === "2026-11-09")).toBe(false);
  });

  it("says where the visits and their times come from, in each case", () => {
    const days = ["2026-11-09", "2026-11-10", "2026-11-11"];
    const note = (source: Partial<RouteVisitSource>) =>
      routeVisitsNote({ days, made: 40, timed: 0, noTimeDays: [], ...source }, "2026-11-16");
    // Every day has its visit detail: nothing to say.
    expect(note({ days: [] })).toBeNull();
    // The route analysis alone.
    expect(note({ noTimeDays: days })).toBe(
      "Детализации визитов Smart Up за 9–11 нояб. нет: визиты TSM в разделе «Визиты (Smart Up) и Connect Bot» взяты из анализа маршрута. Времени визита в нём нет, а отчёт с временем визитов за эти дни не загружен, поэтому «во время визита» для них не проверяется.",
    );
    // With the visit times: for all, for some.
    expect(note({ timed: 40 })).toBe(
      "Визиты TSM за 9–11 нояб. в разделе «Визиты (Smart Up) и Connect Bot» взяты из анализа маршрута, а их время — из отчёта с временем визитов: оно нашлось у всех сделанных визитов (40).",
    );
    // (Thousands are written with the language's own separator.)
    expect(note({ made: 1200, timed: 1080 })).toMatch(
      /^Визиты TSM за 9–11 нояб\. .* а их время — из отчёта с временем визитов: оно нашлось у 1\s080 из 1\s200 сделанных визитов, у остальных 120 «во время визита» не проверяется\.$/,
    );
    // The report does not reach some of the days: they are named.
    expect(note({ timed: 25, noTimeDays: ["2026-11-11"] })).toMatch(
      /оно нашлось у 25 из 40 сделанных визитов, у остальных 15 «во время визита» не проверяется\. За 11 нояб\. отчёта с временем визитов нет\.$/,
    );
    const many = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"];
    expect(
      routeVisitsNote(
        { days: ["2026-11-02", ...many], made: 40, timed: 5, noTimeDays: many },
        "2026-11-16",
      ),
    ).toMatch(/За 9–13 нояб\. \(дней: 5\) отчёта с временем визитов нет\.$/);
    // Nobody of the viewer's made a visit: no word about times.
    expect(note({ made: 0 })).toBe(
      "Детализации визитов Smart Up за 9–11 нояб. нет: визиты TSM в разделе «Визиты (Smart Up) и Connect Bot» взяты из анализа маршрута.",
    );
  });
});
