import { addDays, addMonths, daysBetween, startOfMonth } from "@/lib/dates";
import type { ConnectKind } from "@/lib/generated/prisma/enums";

import {
  CHANGING_KINDS,
  CHANGING_LOOKBACK_DAYS,
  eachDay,
  isDaily,
  lastDayOfMonth,
  PERIOD_RULE,
  TABLE_MAX_AGE_DAYS,
  targetDay,
  UPLOAD_KINDS,
  visitSource,
  weekdayOf,
  workdays,
  type ConnectCoverage,
  type PeriodRule,
} from "./coverage";

// «Какой период брать»: for every kind of data, what to export now so that everything loaded
// reaches the same day — yesterday. Pure: what is loaded and today's date (in the viewer's time
// zone) in, plain facts out; the sentences are made in upload-text.ts. The rules follow what the
// importer does with each kind (saveRows in service.ts), see PERIOD_RULE.

// The fields of the field staff's own work: a kind not loaded yet starts where these start.
const FIELD_KINDS = ["SU_VISIT", "SU_VISIT_TIME", "VISIT", "OOS", "ORDER"] as const;

export type RouteMonthAdvice = {
  month: string;
  // The days to export: the whole month, or the month so far (up to yesterday).
  from: string;
  to: string;
  whole: boolean;
  // Loaded already, but only up to this day.
  loadedTo: string | null;
};

export type Advice = {
  kind: ConnectKind;
  rule: PeriodRule;
  // none: nothing of the kind is loaded; due: there is something newer to load; fresh: loaded
  // up to yesterday (a whole table: not longer ago than TABLE_MAX_AGE_DAYS).
  status: "none" | "due" | "fresh";
  // What to export now (null: nothing).
  take:
    | { type: "range"; from: string; to: string }
    | { type: "months"; months: RouteMonthAdvice[] }
    | { type: "whole" }
    | null;
  // Nothing to export now: where the next export starts.
  next: string | null;
  // The range starts earlier than the last loaded day: rows loaded before still change.
  lookback: boolean;
  // A kind with nothing loaded: its range starts where the other data starts.
  linedUp: boolean;
  // What the status was judged by: the last day loaded, the day the export was made (a kind
  // judged by its export), the last day of the current route month, the day the table was loaded.
  through: string | null;
  // A whole table: days since it was loaded.
  age: number | null;
  // Not needed now, whatever its status: the other report about the visits gives the same.
  // The visit detail (and its sheet of totals) next to a route analysis, whose visits take
  // their times from the visit-time report; the visit-time report next to a visit detail that
  // is the fresher of the two.
  optional: boolean;
  // Nothing about Smart Up's visits is loaded yet: either of the two ways will do.
  either: boolean;
};

export function uploadAdvice(
  coverage: ConnectCoverage,
  today: string,
): Record<ConnectKind, Advice> {
  const target = targetDay(today);
  const loaded = (kind: ConnectKind) => {
    const of = coverage.kinds[kind];
    return of && of.rows > 0 ? of : null;
  };
  // Where a kind with nothing loaded starts: with the field data, else with the sales, else
  // with the month before this one (so that «Прошлый месяц» has its days).
  const fieldFrom = FIELD_KINDS.map((k) => loaded(k)?.from)
    .filter((day): day is string => Boolean(day))
    .sort()[0];
  const othersFrom = fieldFrom ?? loaded("SALE")?.from ?? null;
  const startFrom = othersFrom ?? startOfMonth(addMonths(today, -1));

  // Which of the two reports about the visits is the one in use (coverage.ts).
  const source = visitSource(coverage);
  const routeLoaded = Object.keys(coverage.routeMonths).length > 0;
  const optional: ConnectKind[] =
    source === "detail"
      ? ["SU_VISIT_TIME"]
      : source === "times" || routeLoaded
        ? ["SU_VISIT", "SU_PERSON"]
        : [];
  const either = source === null && !routeLoaded;

  const blank = (kind: ConnectKind): Advice => ({
    kind,
    rule: PERIOD_RULE[kind],
    status: "none",
    take: null,
    next: null,
    lookback: false,
    linedUp: false,
    through: null,
    age: null,
    optional: optional.includes(kind),
    either: either && (kind === "SU_VISIT" || kind === "SU_VISIT_TIME"),
  });

  const range = (kind: ConnectKind): Advice => {
    const advice = blank(kind);
    const of = loaded(kind);
    const last = of?.to ?? null;
    if (!of || !last) {
      const from = startFrom > target ? target : startFrom;
      return {
        ...advice,
        take: { type: "range", from, to: target },
        linedUp: othersFrom !== null,
      };
    }
    // The last loaded day is taken again: the export may have been made before that day ended.
    const lookback = CHANGING_KINDS.includes(kind);
    const back = lookback ? addDays(last, -CHANGING_LOOKBACK_DAYS) : last;
    const from = lookback && of.from && back < of.from ? of.from : back;
    let fresh: boolean;
    let through = last;
    if (advice.rule === "rare") {
      // A day without a row is normal here: fresh when the export itself is.
      const made = of.exportDay ?? of.loadedDay ?? last;
      through = made > last ? made : last;
      fresh = through >= target;
    } else {
      // Nothing is missing while no working day of the kind has passed since its last day.
      const work = workdays(isDaily(kind) ? coverage.days[kind] : undefined);
      fresh =
        last >= target || !eachDay(addDays(last, 1), target).some((d) => work.has(weekdayOf(d)));
    }
    return fresh
      ? { ...advice, status: "fresh", next: from, lookback: lookback && from < last, through }
      : {
          ...advice,
          status: "due",
          take: { type: "range", from: from > target ? target : from, to: target },
          lookback: lookback && from < last,
          through,
        };
  };

  const routes = (): Advice => {
    const advice = blank("ROUTE");
    const current = target.slice(0, 7);
    const months = Object.keys(coverage.routeMonths).sort();
    // From the first month the field data or a route is loaded for, up to yesterday's month.
    const first = [fieldFrom?.slice(0, 7), months[0], current]
      .filter((m): m is string => Boolean(m))
      .sort()[0]!;
    const take: RouteMonthAdvice[] = [];
    for (let month = first; month <= current; month = addMonths(`${month}-01`, 1).slice(0, 7)) {
      const end = lastDayOfMonth(month);
      const to = end < target ? end : target;
      const loadedTo = coverage.routeMonths[month] ?? null;
      if (loadedTo && loadedTo >= to) continue;
      take.push({ month, from: `${month}-01`, to, whole: to === end, loadedTo });
    }
    const through = coverage.routeMonths[current] ?? months.at(-1) ?? null;
    if (!months.length) return { ...advice, take: { type: "months", months: take } };
    return take.length
      ? { ...advice, status: "due", take: { type: "months", months: take }, through }
      : { ...advice, status: "fresh", through };
  };

  const table = (kind: ConnectKind): Advice => {
    const advice = blank(kind);
    const of = loaded(kind);
    if (!of) return { ...advice, take: { type: "whole" } };
    const age = of.loadedDay ? Math.max(0, daysBetween(of.loadedDay, today)) : null;
    return age !== null && age > TABLE_MAX_AGE_DAYS
      ? { ...advice, status: "due", take: { type: "whole" }, through: of.loadedDay, age }
      : { ...advice, status: "fresh", through: of.loadedDay, age };
  };

  return Object.fromEntries(
    UPLOAD_KINDS.map((kind) => {
      const rule = PERIOD_RULE[kind];
      return [kind, rule === "month" ? routes() : rule === "whole" ? table(kind) : range(kind)];
    }),
  ) as Record<ConnectKind, Advice>;
}
