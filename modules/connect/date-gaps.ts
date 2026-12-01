import { addDays, addMonths, daysBetween, startOfMonth } from "@/lib/dates";
import type { ConnectKind } from "@/lib/generated/prisma/enums";

import {
  activeDays,
  BLOCK_DATA,
  BLOCKS,
  DAILY_KINDS,
  eachDay,
  lastDayOfMonth,
  TABLE_MAX_AGE_DAYS,
  targetDay,
  UPLOAD_KINDS,
  visitSource,
  weekdayOf,
  workdays,
  type Block,
  type ConnectCoverage,
  type DailyKind,
  type DaySide,
} from "./coverage";

// The dates that do not match: the days one kind of data has and another one it is counted with
// has not. Pure: what is loaded and today's date in, findings out (the words are in
// gap-text.ts). What is counted with what is BLOCK_DATA (coverage.ts); the rules and the
// tolerances are in docs/DECISIONS.md (01.12.2026).

// A gap inside a kind's own days is reported from this many working days in a row: one day
// alone may be a local day off.
export const MIN_HOLE_DAYS = 2;
// The requests for payment are judged by when their export was made: it may be this many days
// older than the rest (an export of Friday next to the data of Monday).
export const RARE_TOLERANCE_DAYS = 3;
// The whole tables another block cannot do without. Smart Up's people are not among them: a
// name and a region are read from the visits and the bot's records when they are missing.
const CHECKED_TABLES: ConnectKind[] = ["SU_POSITION", "CLIENT"];

export const GAP_TYPES = [
  // Nothing of the kind at all, while the data it is counted with is loaded.
  "none",
  // The kind ends earlier / starts later than the data it is counted with; days missing inside.
  "tail",
  "hole",
  "head",
  // The route analysis: no month at all; a month exported before it ended.
  "month",
  "monthPartial",
  // The requests for payment: the export is older than the rest of the data.
  "export",
  // A whole table: not loaded; loaded long ago.
  "table",
  "tableOld",
  // Sales stored before the rep and the money were read.
  "legacy",
] as const;
export type GapType = (typeof GAP_TYPES)[number];

export type Gap = {
  type: GapType;
  // The data to upload.
  kind: ConnectKind;
  // The days missing: the first, the last, and each of them (the days something was expected
  // on; a weekend inside a range is not one of them).
  from: string | null;
  to: string | null;
  dates: string[];
  // The data that has those days.
  against: ConnectKind[];
  // The blocks of the analytics whose numbers are incomplete because of it.
  blocks: Block[];
  // It touches this month or the one before: the days the period chips of the page reach.
  recent: boolean;
  // The times of the visits are missing — the visit-time report or the visit detail, whichever
  // is named — but the route analysis of the month gives the visits themselves.
  viaRoute: boolean;
  // What the kind has: its last day (tail), its first (head), the last day of the month's
  // export (monthPartial), the day its export was made (export), the day it was loaded
  // (tableOld).
  loaded: string | null;
  // tableOld: days since it was loaded.
  age: number | null;
};

type Side = {
  loaded: boolean;
  has: (day: string) => boolean;
  // The days it leads the others on.
  active: Set<string>;
  // The weekdays something is expected of it.
  work: Set<number>;
};

const ALL_WEEK = new Set([1, 2, 3, 4, 5, 6, 7]);
const kindOf = (side: DaySide): ConnectKind => (side === "SU" ? "SU_VISIT" : side);
const bySide = <T>(make: (side: DaySide) => T) =>
  Object.fromEntries(
    ([...DAILY_KINDS, "SU", "ROUTE"] as DaySide[]).map((side) => [side, make(side)]),
  ) as Record<DaySide, T>;

export function findGaps(coverage: ConnectCoverage, today: string): Gap[] {
  const target = targetDay(today);
  const recentFrom = startOfMonth(addMonths(today, -1));
  const rows = (kind: ConnectKind) => coverage.kinds[kind]?.rows ?? 0;
  const routeTo = (day: string) => coverage.routeMonths[day.slice(0, 7)];
  const routeCovers = (day: string) => (routeTo(day) ?? "") >= day;
  const routeDays = new Set(
    Object.entries(coverage.routeMonths).flatMap(([month, to]) =>
      eachDay(`${month}-01`, to < target ? to : target),
    ),
  );
  const daily = (kind: DailyKind): Side => {
    const days = coverage.days[kind] ?? {};
    return {
      loaded: rows(kind) > 0,
      has: (day) => (days[day] ?? 0) > 0,
      active: new Set([...activeDays(days)].filter((day) => day <= target)),
      work: workdays(days),
    };
  };
  const dailySides = Object.fromEntries(DAILY_KINDS.map((k) => [k, daily(k)])) as Record<
    DailyKind,
    Side
  >;
  const detail = dailySides.SU_VISIT;
  const times = dailySides.SU_VISIT_TIME;
  // Which report gives the visits their times now (coverage.ts): its working week is the one
  // the times are expected on.
  const source = visitSource(coverage);
  const timed = source === "times" ? times : detail;
  const sides = bySide<Side>((side) =>
    side === "ROUTE"
      ? { loaded: routeDays.size > 0, has: routeCovers, active: routeDays, work: ALL_WEEK }
      : side === "SU"
        ? {
            loaded: detail.loaded || routeDays.size > 0,
            has: (day) => detail.has(day) || routeCovers(day),
            active: new Set([...detail.active, ...routeDays]),
            work: detail.work,
          }
        : dailySides[side],
  );

  // Every day a side is expected on and has nothing for: the blocks it is missing in and the
  // data that has the day.
  type Missing = Map<string, { blocks: Set<Block>; against: Set<ConnectKind> }>;
  const missing = bySide<Missing>(() => new Map());
  for (const block of BLOCKS) {
    const { days, lead } = BLOCK_DATA[block];
    for (const side of days) {
      const need = sides[side];
      // Sales and the route analysis are extras: nothing is asked of them until one is loaded.
      if (!need.loaded && (side === "SALE" || side === "ROUTE")) continue;
      for (const leader of lead ?? days) {
        if (leader === side || !sides[leader].loaded) continue;
        for (const day of sides[leader].active) {
          if (need.has(day) || !need.work.has(weekdayOf(day))) continue;
          let entry = missing[side].get(day);
          if (!entry) missing[side].set(day, (entry = { blocks: new Set(), against: new Set() }));
          entry.blocks.add(block);
          entry.against.add(kindOf(leader));
        }
      }
    }
  }
  // The days the route analysis alone gives the visits of — no detail and no visit times: the
  // visits are counted but weaker (no times to check against) — said apart from the days
  // nothing covers. A day the route analysis and the visit-time report both have lacks nothing.
  const viaRoute: Missing = new Map();
  for (const leader of ["VISIT", "OOS"] as const)
    for (const day of sides[leader].active) {
      if (detail.has(day) || times.has(day) || !routeCovers(day)) continue;
      if (!timed.work.has(weekdayOf(day))) continue;
      let entry = viaRoute.get(day);
      if (!entry) viaRoute.set(day, (entry = { blocks: new Set(), against: new Set() }));
      entry.blocks.add("visits");
      entry.against.add(leader);
    }

  const gaps: Gap[] = [];
  const add = (
    type: GapType,
    kind: ConnectKind,
    dates: string[],
    of: Missing | null,
    extra: Partial<Gap> = {},
  ) => {
    const sorted = [...dates].sort();
    const from = sorted[0] ?? null;
    const to = sorted.at(-1) ?? null;
    const blocks = new Set<Block>();
    const against = new Set<ConnectKind>();
    for (const day of sorted) {
      for (const block of of?.get(day)?.blocks ?? []) blocks.add(block);
      for (const other of of?.get(day)?.against ?? []) against.add(other);
    }
    for (const block of extra.blocks ?? []) blocks.add(block);
    // A block made of other blocks is incomplete when one of them lacks days.
    if (sorted.length)
      for (const block of BLOCKS)
        if (BLOCK_DATA[block].of?.some((part) => blocks.has(part))) blocks.add(block);
    gaps.push({
      type,
      kind,
      from,
      to,
      dates: sorted,
      against: [...against],
      recent: to === null || to >= recentFrom,
      viaRoute: false,
      loaded: null,
      age: null,
      ...extra,
      blocks: BLOCKS.filter((b) => blocks.has(b)),
    });
  };

  // A side's missing days against its own first and last day: before, after, and the runs
  // inside (two missing days are one run when the side has nothing between them).
  const classify = (kind: DailyKind, of: Missing, extra: Partial<Gap> = {}) => {
    const days = [...of.keys()].sort();
    if (!days.length) return;
    const { has } = dailySides[kind];
    const range = coverage.kinds[kind];
    const first = range?.from;
    const last = range?.to;
    if (!first || !last || !range?.rows) return add("none", kind, days, of, extra);
    const head = days.filter((d) => d < first);
    const tail = days.filter((d) => d > last);
    if (tail.length) add("tail", kind, tail, of, { ...extra, loaded: last });
    if (head.length) add("head", kind, head, of, { ...extra, loaded: first });
    let run: string[] = [];
    const close = () => {
      if (run.length >= MIN_HOLE_DAYS) add("hole", kind, run, of, extra);
      run = [];
    };
    for (const day of days.filter((d) => d >= first && d <= last)) {
      if (run.length && eachDay(run.at(-1)!, day).some(has)) close();
      run.push(day);
    }
    close();
  };

  for (const kind of ["VISIT", "OOS", "ORDER", "SALE"] as const) classify(kind, missing[kind]);
  // Smart Up visits. With the visit detail as their source: the days neither it nor a route
  // covers, then the days only a route does. With the route analysis and the visit times: the
  // days the times lack — the detail is asked for nowhere. With neither report: the times are
  // what is missing next to a route analysis (the detail would do as well), and without a route
  // analysis either there are no visits at all.
  const routeGivesVisits = source === "times" || (source === null && sides.ROUTE.loaded);
  if (source === "detail") {
    classify("SU_VISIT", missing.SU);
    classify("SU_VISIT", viaRoute, { viaRoute: true });
  } else if (source === "times") {
    classify("SU_VISIT_TIME", viaRoute, { viaRoute: true });
  } else if (!sides.ROUTE.loaded) {
    if (missing.SU.size) add("none", "SU_VISIT", [...missing.SU.keys()], missing.SU);
  } else if (viaRoute.size) {
    add("none", "SU_VISIT_TIME", [...viaRoute.keys()], viaRoute, { viaRoute: true });
  }
  if (routeGivesVisits) {
    const lacks = (day: string, block: Block, against: Iterable<ConnectKind>) => {
      let entry = missing.ROUTE.get(day);
      if (!entry) missing.ROUTE.set(day, (entry = { blocks: new Set(), against: new Set() }));
      entry.blocks.add(block);
      for (const kind of against) entry.against.add(kind);
    };
    // The visits are read from the route analysis: a day it does not reach is its own gap, in
    // «Визиты (Smart Up) и Connect Bot» too.
    for (const [day, entry] of missing.SU) lacks(day, "visits", entry.against);
    // The visit times do nothing by themselves: plan and fact are the route analysis'.
    for (const day of times.active)
      if (!detail.has(day) && !routeCovers(day)) lacks(day, "visits", ["SU_VISIT_TIME"]);
  }

  // The route analysis, month by month.
  const routeBlocks = BLOCKS.filter((b) => BLOCK_DATA[b].days.includes("ROUTE"));
  const byMonth = new Map<string, string[]>();
  for (const day of [...missing.ROUTE.keys()].sort()) {
    const month = day.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), day]);
  }
  for (const [month, days] of byMonth) {
    const to = coverage.routeMonths[month];
    // A month that ended is said below.
    if (to && lastDayOfMonth(month) <= target) continue;
    add(to ? "tail" : "month", "ROUTE", days, missing.ROUTE, to ? { loaded: to } : {});
  }
  // A month that ended and was exported before its end: the days after the export that any
  // other data has (a Saturday of sales counts — the reps' routes go on).
  for (const [month, to] of Object.entries(coverage.routeMonths).sort()) {
    const end = lastDayOfMonth(month);
    if (end > target || to >= end) continue;
    const others = (day: string) => DAILY_KINDS.filter((k) => dailySides[k].has(day));
    const dates = eachDay(addDays(to, 1), end).filter((day) => others(day).length > 0);
    if (dates.length)
      add("monthPartial", "ROUTE", dates, missing.ROUTE, {
        loaded: to,
        blocks: routeBlocks,
        against: DAILY_KINDS.filter((k) => dates.some((day) => dailySides[k].has(day))),
      });
  }

  // The requests for payment: how old the export is next to the rest of the data.
  const dataEnd = DAILY_KINDS.flatMap((k) => [...dailySides[k].active])
    .sort()
    .at(-1);
  const payments = coverage.kinds.PAYMENT;
  if (payments && payments.rows > 0 && dataEnd) {
    const made = [payments.to, payments.exportDay ?? payments.loadedDay]
      .filter((day): day is string => Boolean(day))
      .sort()
      .at(-1);
    if (made && daysBetween(made, dataEnd) > RARE_TOLERANCE_DAYS)
      add("export", "PAYMENT", eachDay(addDays(made, 1), dataEnd), null, {
        loaded: made,
        blocks: ["ism"],
        against: DAILY_KINDS.filter((k) => dailySides[k].active.has(dataEnd)),
      });
  }

  // The whole tables: needed once everything else a block that reads them is counted from is
  // loaded (in practice: once there is a route analysis).
  for (const kind of CHECKED_TABLES) {
    const blocks = BLOCKS.filter(
      (b) =>
        BLOCK_DATA[b].tables.includes(kind) && BLOCK_DATA[b].days.every((s) => sides[s].loaded),
    );
    if (!blocks.length) continue;
    const of = coverage.kinds[kind];
    if (!of || of.rows === 0) add("table", kind, [], null, { blocks });
    else if (of.loadedDay && daysBetween(of.loadedDay, today) > TABLE_MAX_AGE_DAYS)
      add("tableOld", kind, [], null, {
        blocks,
        loaded: of.loadedDay,
        age: daysBetween(of.loadedDay, today),
      });
  }

  if (coverage.legacySales) {
    const { from, to } = coverage.legacySales;
    add("legacy", "SALE", eachDay(from, to), null, { blocks: ["zoneSales"] });
  }

  // This and last month first; what nothing covers before what a route stands in for; then by
  // what is wrong, by kind as the upload page lists them, the latest days first.
  const order = (gap: Gap) => GAP_TYPES.indexOf(gap.type);
  const place = (gap: Gap) => UPLOAD_KINDS.indexOf(gap.kind);
  return gaps.sort(
    (a, b) =>
      Number(b.recent) - Number(a.recent) ||
      Number(a.viaRoute) - Number(b.viaRoute) ||
      order(a) - order(b) ||
      place(a) - place(b) ||
      (b.to ?? "").localeCompare(a.to ?? ""),
  );
}

// The blocks each level of the page shows: an executor's own page has no list of people to
// talk to and no «Заказ дистрибьютора после OOS».
const HIDDEN_BLOCKS: Partial<Record<string, Block[]>> = { executor: ["attention", "followUp"] };

// The gaps that touch the period on the screen, cut to its days — for the notice on the
// analytics page. What the page already says at the block itself is left to the block: the
// visits taken from the route analysis («Маршруты и дисциплина»), the sales stored before the
// update («Продажи по зонам»). The whole tables have no dates and stay on the upload page.
export function periodGaps(
  gaps: Gap[],
  period: { from: string; to: string },
  today: string,
  view?: string,
): Gap[] {
  const target = targetDay(today);
  const hidden = (view && HIDDEN_BLOCKS[view]) || [];
  const result: Gap[] = [];
  for (const gap of gaps) {
    if (gap.viaRoute || gap.type === "table" || gap.type === "tableOld" || gap.type === "legacy")
      continue;
    // The payments block is counted by the months the period touches.
    const from = gap.type === "export" ? startOfMonth(period.from) : period.from;
    const end = gap.type === "export" ? lastDayOfMonth(period.to.slice(0, 7)) : period.to;
    const to = end < target ? end : target;
    const dates = gap.dates.filter((day) => day >= from && day <= to);
    const blocks = gap.blocks.filter((b) => !hidden.includes(b));
    if (!dates.length || !blocks.length) continue;
    result.push({ ...gap, blocks, dates, from: dates[0]!, to: dates.at(-1)! });
  }
  return result;
}

// The day everything loaded day by day reaches (null: nothing is): «сходятся по {день}». The
// Smart Up visits reach as far as the detail or the route analysis does.
export function matchedThrough(coverage: ConnectCoverage, today: string): string | null {
  const target = targetDay(today);
  const end = (kind: ConnectKind) => {
    const of = coverage.kinds[kind];
    return of && of.rows > 0 ? of.to : null;
  };
  const visits = [end("SU_VISIT"), Object.values(coverage.routeMonths).sort().at(-1)]
    .filter((day): day is string => Boolean(day))
    .sort()
    .at(-1);
  const through = [visits, end("VISIT"), end("OOS"), end("ORDER"), end("SALE")]
    .filter((day): day is string => Boolean(day))
    .sort()[0];
  if (!through) return null;
  return through < target ? through : target;
}
