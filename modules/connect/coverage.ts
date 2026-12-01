import { addDays, fromDateString } from "@/lib/dates";
import type { ConnectKind } from "@/lib/generated/prisma/enums";

// What is loaded, as plain facts (read by connectCoverage in service.ts), and what the importer
// and the analytics do with each kind of data. The two modules built on it have no database
// access: upload-advice.ts says which period to export now, date-gaps.ts finds the days one kind
// has and another one it is counted with has not. Rules of 01.12.2026, see docs/DECISIONS.md.

// The kinds in the order the upload page lists them, by where the file comes from. Smart Up's
// visits first as this team exports them — the route analysis (plan and fact) and the visit
// times — then the visit detail, which gives both at once and is the other way to have them.
export const KIND_GROUPS = {
  smartup: ["ROUTE", "SU_VISIT_TIME", "SU_VISIT", "SU_PERSON", "SALE", "CLIENT", "SU_POSITION"],
  bot: ["VISIT", "OOS", "ORDER", "PAYMENT", "ISM_CHECK", "AUDIT"],
} as const satisfies Record<"smartup" | "bot", ConnectKind[]>;
export type KindSource = keyof typeof KIND_GROUPS;
export const UPLOAD_KINDS: ConnectKind[] = [...KIND_GROUPS.smartup, ...KIND_GROUPS.bot];

// How the period of an export is chosen, from what saveRows (service.ts) does with the kind:
// - days:    the upload replaces the days of the file, first to last (visit detail, visit
//            times, sales);
// - records: rows are added and updated by ID, and there are rows on every working day;
// - rare:    rows by ID too, but a day without a row is normal (requests are made in waves,
//            audits a few a day): judged by when the export was made, not by its last row;
// - month:   the upload replaces its month (the route analysis);
// - whole:   the upload is the whole table (client base, positions) or has no dates (people).
export const PERIOD_RULE = {
  SU_VISIT: "days",
  SU_VISIT_TIME: "days",
  SALE: "days",
  VISIT: "records",
  OOS: "records",
  ORDER: "records",
  PAYMENT: "rare",
  ISM_CHECK: "rare",
  AUDIT: "rare",
  ROUTE: "month",
  CLIENT: "whole",
  SU_POSITION: "whole",
  SU_PERSON: "whole",
} as const satisfies Record<ConnectKind, "days" | "records" | "rare" | "month" | "whole">;
export type PeriodRule = (typeof PERIOD_RULE)[ConnectKind];

// The kinds with rows on every working day: compared day by day.
export const DAILY_KINDS = ["SU_VISIT", "SU_VISIT_TIME", "VISIT", "OOS", "ORDER", "SALE"] as const;
export type DailyKind = (typeof DAILY_KINDS)[number];
export const isDaily = (kind: ConnectKind): kind is DailyKind =>
  (DAILY_KINDS as readonly ConnectKind[]).includes(kind);

// Records that go on changing after they are made — an order's delivery status, the decisions
// and the payment of a request (on the owner's files of 23.11.2026 a decision came up to three
// weeks after the request, and orders of three weeks before were still open): an export of
// them goes this many days further back, so the rows already loaded get their new statuses.
export const CHANGING_KINDS: ConnectKind[] = ["ORDER", "PAYMENT"];
export const CHANGING_LOOKBACK_DAYS = 30;

// A whole-table kind loaded longer ago than this is old: people and stores change every month.
export const TABLE_MAX_AGE_DAYS = 30;

export type KindLoaded = {
  rows: number;
  // The first and the last day with rows (Smart Up visits: with a visit made — a plan for a day
  // still ahead is not data yet). None for the kinds without days.
  from: string | null;
  to: string | null;
  // The day of the last write, in the viewer's time zone.
  loadedDay: string | null;
  // The day the freshest export loaded was made (the date in its name, else its upload day).
  exportDay: string | null;
};

export type ConnectCoverage = {
  kinds: Partial<Record<ConnectKind, KindLoaded>>;
  // The daily kinds: day → rows (Smart Up visits: visits made; visit times: visits; sales:
  // store-days).
  days: Partial<Record<DailyKind, Record<string, number>>>;
  // The route analysis: month → the last day its export covers.
  routeMonths: Record<string, string>;
  // Sales stored before 24.11.2026 (no rep and no money in them): their first and last day.
  legacySales: { from: string; to: string } | null;
};

export const EMPTY_COVERAGE: ConnectCoverage = {
  kinds: {},
  days: {},
  routeMonths: {},
  legacySales: null,
};

// Where the times of the Smart Up visits come from now, which says which of the two reports
// about visits is the one to keep fresh and which is only the other way to have the same:
// - times:  the route analysis gives plan and fact, the visit-time report the times (the visit
//           detail is not needed);
// - detail: the visit detail gives everything (the visit-time report is not needed);
// - null:   neither is loaded.
// Both loaded: the one that reaches the later day; on the same day the detail, which wins on a
// day both cover (loadVisitData).
export function visitSource(coverage: ConnectCoverage): "times" | "detail" | null {
  const of = (kind: ConnectKind) => {
    const loaded = coverage.kinds[kind];
    return loaded && loaded.rows > 0 ? (loaded.to ?? "") : null;
  };
  const [detail, times] = [of("SU_VISIT"), of("SU_VISIT_TIME")];
  if (times !== null && (detail === null || times > detail)) return "times";
  return detail !== null ? "detail" : null;
}

// The day everything is brought up to: yesterday. Today is never asked for — it is not over.
export const targetDay = (today: string) => addDays(today, -1);

// 1 = Monday … 7 = Sunday.
export const weekdayOf = (day: string) => fromDateString(day).getUTCDay() || 7;

export const lastDayOfMonth = (month: string) => {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

// A day counts as a day with data when it has at least a fifth of the kind's usual day (the
// median of its days with rows): a handful of rows on a Sunday or a holiday, or the first hour
// of the day an export was made on, expect nothing of the other kinds.
export const ACTIVE_SHARE = 0.2;

export function activeDays(days: Record<string, number> | undefined): Set<string> {
  const counts = Object.values(days ?? {})
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  if (!counts.length) return new Set();
  const median = counts[Math.floor(counts.length / 2)]!;
  const floor = Math.max(1, Math.ceil(median * ACTIVE_SHARE));
  return new Set(Object.keys(days!).filter((day) => days![day]! >= floor));
}

// The weekdays a kind normally has data on: those with data on at least half of their dates
// between its first and last day. With less than two weeks loaded nothing can be learnt yet,
// and the working week is taken as Monday to Friday (the field staff's; nothing is then
// expected of a Saturday).
const DEFAULT_WORKDAYS = new Set([1, 2, 3, 4, 5]);
const MIN_DAYS_TO_LEARN = 14;

export function workdays(days: Record<string, number> | undefined): Set<number> {
  const active = [...activeDays(days)].sort();
  const first = active[0];
  const last = active.at(-1);
  if (!first || !last) return DEFAULT_WORKDAYS;
  const span = eachDay(first, last);
  if (span.length < MIN_DAYS_TO_LEARN) return DEFAULT_WORKDAYS;
  const all = new Map<number, number>();
  const withData = new Map<number, number>();
  const has = new Set(active);
  for (const day of span) {
    const weekday = weekdayOf(day);
    all.set(weekday, (all.get(weekday) ?? 0) + 1);
    if (has.has(day)) withData.set(weekday, (withData.get(weekday) ?? 0) + 1);
  }
  return new Set([...all].filter(([w, n]) => (withData.get(w) ?? 0) * 2 >= n).map(([w]) => w));
}

// --- What each block of the analytics is counted from ---------------------------------------

// The blocks of the analytics page (the titles are in the dictionary under the same names).
export const BLOCKS = [
  "visits",
  "mv",
  "oos",
  "orderSales",
  "recovery",
  "followUp",
  "oosPath",
  "routes",
  "zoneSales",
  "attention",
  "ism",
] as const;
export type Block = (typeof BLOCKS)[number];

// A side of a day-by-day comparison: a daily kind, «SU» — the Smart Up visits, which are the
// visit detail or, for the days it has none, the route analysis (loadVisitData, route-visits.ts)
// — or the route analysis itself, whose month covers every day up to the day it was exported.
// The visit-time report is on no side of a block by itself: it only gives the visits read from
// the route analysis their times, and what it lacks is found apart (date-gaps.ts).
export type DaySide = DailyKind | "SU" | "ROUTE";

// Block → the data it joins day by day and the tables it cannot do without, taken from
// report.ts and what it calls (loadVisitData, loadRouteSource, salesOf, connectInsights).
// `lead`: the block is counted for the days these have data on, and the others must have those
// days too; without it every side leads (visits without questionnaires are as wrong as
// questionnaires without visits). A block of one kind depends on nobody's dates. `tables`: the
// positions say which zone is a sales rep's and which a TSM's (route-codes.ts), the client base
// gives the stores their grade, their equipment and their rep.
export const BLOCK_DATA: Record<
  Block,
  {
    days: DaySide[];
    lead?: DaySide[];
    rare?: ConnectKind[];
    tables: ConnectKind[];
    // The blocks this one is made of: incomplete when one of them is.
    of?: Block[];
  }
> = {
  // «Визиты (Smart Up) и Connect Bot», the tiles, «По регионам», the managers' and executors'
  // rows: a Smart Up visit × the questionnaire and the stock check of the same store and day.
  // (Names, regions and the managers' tree are read from Smart Up's people and the positions
  // when they are loaded; the block is counted without them too.)
  visits: { days: ["SU", "VISIT", "OOS"], tables: [] },
  // «Market Visit»: the questionnaires alone.
  mv: { days: ["VISIT"], tables: [] },
  // «Автосток (OOS) и заказы»: checks and the orders of the same days.
  oos: { days: ["OOS", "ORDER"], tables: [] },
  // «Продажи после заказа (3 дня)»: an order's products in the sales of the next three days.
  orderSales: { days: ["ORDER", "SALE"], lead: ["ORDER"], tables: [] },
  // «Восстановление наличия»: a store's checks against its earlier ones.
  recovery: { days: ["OOS"], tables: [] },
  // «Заказ дистрибьютора после OOS»: a rep's visit with an order on the route after a check.
  followUp: { days: ["OOS", "ROUTE"], lead: ["OOS"], tables: ["SU_POSITION"] },
  // «Путь OOS»: check → order → answers → delivery → sale; the route says whose store it is.
  oosPath: {
    days: ["OOS", "ORDER", "SALE", "ROUTE"],
    lead: ["OOS"],
    tables: ["CLIENT", "SU_POSITION"],
  },
  // «Маршруты и дисциплина»: the route analysis; grades and equipment from the client base.
  routes: { days: ["ROUTE"], tables: ["SU_POSITION", "CLIENT"] },
  // «Продажи по зонам», «Точки маршрута без продаж»: the sales of the stores on the routes.
  zoneSales: { days: ["ROUTE", "SALE"], lead: ["ROUTE"], tables: ["CLIENT", "SU_POSITION"] },
  // «Требует внимания»: the people whose shares in these blocks are under the norms
  // (attention.ts).
  attention: {
    days: [],
    tables: [],
    of: ["visits", "recovery", "followUp", "orderSales", "routes"],
  },
  // «Оплаты ISM»: the requests of the period's months.
  ism: { days: [], rare: ["PAYMENT"], tables: [] },
};

// Bot audits and ISM checklists are stored and shown nowhere on the analytics page yet: they
// are in no block and never make a mismatch.
export const UNUSED_KINDS: ConnectKind[] = ["AUDIT", "ISM_CHECK"];
