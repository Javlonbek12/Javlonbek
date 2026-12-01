import { formatDay } from "@/lib/dates";
import { formatNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { formatRange } from "@/modules/reports/format";

import type { Hierarchy } from "./hierarchy";
import {
  titleKey,
  visitSpans,
  type RouteCode,
  type RouteRecord,
  type SuVisitRecord,
  type VisitSpan,
  type VisitTimeDayRecord,
} from "./parse";
import { isUnplanned, routeDays, staffKind } from "./route-codes";

// Smart Up visits read from the route analysis, for the days no visit detail («Visit
// Detailization») is loaded for: the TSMs' zones give where they had to go and went, so «Визиты ×
// Connect Bot» still works. The route analysis has no times; a visit takes them from the
// visit-time report («Конструктор отчётов»), when that has a visit of the same person to the same
// client on the same day. Without it the visit has no times and «во время визита» is not checked.

const PREFIX = "route|";
export const isRouteVisit = (visit: Pick<SuVisitRecord, "id">) => visit.id.startsWith(PREFIX);

const isMade = (code: RouteCode) => code === "P" || code === "PD";

// The visit-time report by person, client and day. `spans`: the times of the person's visits to
// the client that day (none: no visit there, or none with a known time); `days`: the days the
// report has any visit on.
export type VisitTimes = {
  spans: (staff: string, storeCode: string, day: string) => VisitSpan[];
  days: Set<string>;
};

export function indexVisitTimes(records: VisitTimeDayRecord[]): VisitTimes {
  const byDay = new Map<string, VisitTimeDayRecord>();
  const days = new Set<string>();
  for (const record of records) {
    byDay.set(`${titleKey(record.staff)}|${record.day}`, record);
    days.add(record.day);
  }
  return {
    spans: (staff, storeCode, day) =>
      visitSpans(byDay.get(`${titleKey(staff)}|${day}`)?.visits[storeCode]).spans,
    days,
  };
}

// One visit per zone, store and day: a planned visit made (P, PD) or not made (X); a visit out of
// plan (U, UD) — also next to a planned one not made. A visit still ahead (O) is no visit yet: as
// in «Маршруты и дисциплина», it is not a plan missed. A joint visit (a
// second row of the same client: the TSM's «P» and a supervisor's «U») is the planned visit.
// `covered`: the days that have a visit detail, left to it. `times`: the visit-time report — a
// made visit gets the start of the person's first visit to the store that day and the end of the
// last, and every one of them in `spans` when there were several («во время визита» is checked
// against each, not against the stretch between them).
export function visitsFromRoutes(
  routes: RouteRecord[],
  options: {
    from: string;
    to: string;
    hierarchy?: Hierarchy | null;
    covered?: Set<string>;
    times?: VisitTimes;
  },
): { visits: SuVisitRecord[]; days: string[]; timeDays: string[] } {
  const { from, to, hierarchy = null, covered = new Set<string>(), times } = options;
  const kinds = new Map<string, boolean>();
  const isTsm = (zone: string) => {
    const key = titleKey(zone);
    let tsm = kinds.get(key);
    if (tsm === undefined) kinds.set(key, (tsm = staffKind(zone, hierarchy) === "TSM"));
    return tsm;
  };
  type Group = { route: RouteRecord; day: string; codes: RouteCode[]; visitors: string[] };
  const groups = new Map<string, Group>();
  for (const route of routes) {
    if (!route.person || !isTsm(route.person)) continue;
    // Who visits is «Штат» of the route's row, and the report's «Штат» is the same code.
    const staff = route.staff ?? route.person;
    for (const { day, code } of routeDays(route, from, to)) {
      if (covered.has(day)) continue;
      const key = `${titleKey(route.person)}|${route.storeCode}|${day}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { route, day, codes: [], visitors: [] }));
      group.codes.push(code);
      // Whoever came that day, the one who made the planned visit first.
      if (isMade(code)) group.visitors.unshift(staff);
      else if (isUnplanned(code)) group.visitors.push(staff);
    }
  }
  const visits: SuVisitRecord[] = [];
  const days = new Set<string>();
  for (const { route, day, codes, visitors } of groups.values()) {
    const made = codes.some(isMade);
    const planned = made || codes.includes("X");
    const id = `${PREFIX}${route.person}|${route.storeCode}|${day}`;
    let spans: VisitSpan[] = [];
    if (times)
      for (const staff of visitors) {
        spans = times.spans(staff, route.storeCode, day);
        if (spans.length) break;
      }
    const visit = (plan: boolean, fact: boolean, suffix = ""): SuVisitRecord => {
      const timed = fact && spans.length > 0;
      return {
        id: `${id}${suffix}`,
        storeCode: route.storeCode,
        storeName: route.storeName,
        // As in the visit detail: the working zone, and the organization apart.
        city: route.person,
        channel: null,
        at: `${day}T${timed ? spans[0]![0] : "00:00"}`,
        day,
        month: day.slice(0, 7),
        person: route.person,
        planned: plan,
        planDay: plan ? day : null,
        factDay: fact ? day : null,
        start: timed ? spans[0]![0] : null,
        finish: timed
          ? spans
              .map((span) => span[1])
              .sort()
              .at(-1)!
          : null,
        ...(timed && spans.length > 1 ? { spans } : {}),
        backwall: null,
        comment: null,
        organization: route.city,
      };
    };
    if (planned) visits.push(visit(true, made));
    const unplanned = !made && codes.some(isUnplanned);
    if (unplanned) visits.push(visit(false, true, planned ? "|u" : ""));
    if (planned || unplanned) days.add(day);
  }
  const sorted = [...days].sort();
  return {
    visits,
    days: sorted,
    // The days of these that the visit-time report has at all (anybody's visits).
    timeDays: times ? sorted.filter((day) => times.days.has(day)) : [],
  };
}

// How the visits read from the route analysis stand with their times, among the visits given
// (the viewer's): those made, and those of them that got times from the visit-time report.
export function routeVisitTimes(visits: SuVisitRecord[]) {
  const made = visits.filter((v) => isRouteVisit(v) && v.factDay);
  return { made: made.length, timed: made.filter((v) => v.start !== null).length };
}

// Where the Smart Up visits of a period come from, for the note under «Маршруты и дисциплина»:
// the days read from the route analysis, the made visits among the viewer's and those of them
// with times, and the days of these the visit-time report has nothing on.
export type RouteVisitSource = {
  days: string[];
  made: number;
  timed: number;
  noTimeDays: string[];
};

// More days than this are said as their first and last with their number.
const DAYS_LISTED = 3;

// The note in words (null: every day has its visit detail). Three cases, each said as it is: the
// route analysis alone (no times, nothing checked); the route analysis with the visit times —
// how many of the made visits got them, the rest stay unchecked; and the same with days the
// visit-time report does not reach. `today`: the day years are left out against.
export function routeVisitsNote(source: RouteVisitSource, today: string): string | null {
  const { days, made, timed, noTimeDays } = source;
  if (!days.length) return null;
  const span = (list: string[]) =>
    list.length === 1 ? formatDay(list[0]!) : formatRange(list[0]!, list.at(-1)!, today);
  if (noTimeDays.length === days.length)
    return t("connect.routes.visitsFromRoutes", { days: span(days) });
  // Nobody of the viewer's made a visit on these days: nothing to say about times.
  if (!made) return t("connect.routes.visitsFromRoutesOnly", { days: span(days) });
  const main = t(timed === made ? "connect.routes.visitsTimedAll" : "connect.routes.visitsTimed", {
    days: span(days),
    timed: formatNumber(timed, 0),
    made: formatNumber(made, 0),
    rest: formatNumber(made - timed, 0),
  });
  if (!noTimeDays.length) return main;
  const missing =
    noTimeDays.length <= DAYS_LISTED
      ? noTimeDays.map((day) => formatDay(day)).join(", ")
      : t("connect.routes.visitsNoTimeSpan", {
          days: span(noTimeDays),
          count: noTimeDays.length,
        });
  return `${main} ${t("connect.routes.visitsNoTimeDays", { days: missing })}`;
}
