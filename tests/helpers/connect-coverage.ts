import {
  eachDay,
  weekdayOf,
  type ConnectCoverage,
  type DailyKind,
  type KindLoaded,
} from "@/modules/connect/coverage";

// What is loaded, made up for the tests of the upload advice and of the date check.

// `rows` on every day from..to except the weekdays in `off` (Saturday and Sunday unless said
// otherwise; 1 = Monday).
export function dayRows(from: string, to: string, rows = 100, off: number[] = [6, 7]) {
  return Object.fromEntries(
    eachDay(from, to)
      .filter((day) => !off.includes(weekdayOf(day)))
      .map((day) => [day, rows]),
  );
}

// A kind without days of its own (a table, or one judged by its export).
export const loadedOn = (loadedDay: string, extra: Partial<KindLoaded> = {}): KindLoaded => ({
  rows: 50,
  from: null,
  to: null,
  loadedDay,
  exportDay: null,
  ...extra,
});

// The coverage of the daily kinds given by their days, the route months and whatever else.
export function coverageOf(
  days: Partial<Record<DailyKind, Record<string, number>>>,
  extra: {
    kinds?: ConnectCoverage["kinds"];
    routeMonths?: Record<string, string>;
    legacySales?: ConnectCoverage["legacySales"];
  } = {},
): ConnectCoverage {
  const kinds: ConnectCoverage["kinds"] = {};
  for (const [kind, of] of Object.entries(days) as [DailyKind, Record<string, number>][]) {
    const list = Object.keys(of).sort();
    kinds[kind] = {
      rows: Object.values(of).reduce((a, b) => a + b, 0),
      from: list[0] ?? null,
      to: list.at(-1) ?? null,
      loadedDay: null,
      exportDay: null,
    };
  }
  const months = Object.values(extra.routeMonths ?? {}).sort();
  if (months.length)
    kinds.ROUTE = {
      rows: 500,
      from: months[0]!,
      to: months.at(-1)!,
      loadedDay: null,
      exportDay: null,
    };
  return {
    kinds: { ...kinds, ...extra.kinds },
    days,
    routeMonths: extra.routeMonths ?? {},
    legacySales: extra.legacySales ?? null,
  };
}
