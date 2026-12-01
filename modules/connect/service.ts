import { addDays, todayInTimezone } from "@/lib/dates";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { canUseModule } from "@/modules/core/access/actor";
import { logActivity } from "@/modules/core/activity/service";
import type { Actor } from "@/modules/core/permissions";
import { displayName } from "@/modules/core/users/display-name";

import { isTestStore, TEST_STORE_SQL, type Dataset } from "./analytics";
import { isDaily, UPLOAD_KINDS, type ConnectCoverage, type DailyKind } from "./coverage";
import { buildHierarchy, type Hierarchy } from "./hierarchy";
import {
  collectSales,
  collectVisitTimes,
  parseWorkbook,
  personCode,
  saleLines,
  titleKey,
  type ParsedRow,
  type ParsedSheet,
  type RecordOf,
  type VisitTimeDayRecord,
} from "./parse";
import { indexVisitTimes, visitsFromRoutes } from "./route-visits";
import { DEFAULT_RULES, parseRules, type ConnectRules } from "./rules";
import { SALES_WINDOW_DAYS } from "./sales";
import { removeConnectSources, storeConnectSources, type SourceKind } from "./sources";
import type { VisitData } from "./visits";
import type { SalesGroup } from "./zone-sales";

type Viewer = Parameters<typeof canUseModule>[0];

// Everyone with the section sees the executor level; leadership and manager levels and
// uploading new exports are for the owner, managers and the people the owner named in «Роли и
// доступ» (they also see every zone, see leadScope).
export const canSeeConnect = (user: Viewer) => canUseModule(user, "connect");
export const canLeadConnect = (user: Viewer) =>
  (user.role === "OWNER" || user.role === "MANAGER" || user.access?.connectLead === true) &&
  canSeeConnect(user);

export class ConnectError extends Error {
  constructor(public readonly code: "forbidden" | "empty" | "unknown" | "tooBig" | "sample") {
    super(code);
    this.name = "ConnectError";
  }
}

export type ConnectFilter = { from?: string; to?: string; city?: string; channel?: string };

type Row = { kind: ConnectKind; data: unknown; storeName: string; storeCode: string };

// The bot's records of the period (months from..to, inclusive), split by kind (the reports page).
export async function loadDataset(filter: ConnectFilter = {}): Promise<Dataset> {
  const rows: Row[] = await db.connectRecord.findMany({
    where: {
      kind: { in: ["OOS", "ORDER", "PAYMENT", "VISIT"] },
      month: { gte: filter.from || undefined, lte: filter.to || undefined },
      city: filter.city || undefined,
      channel: filter.channel || undefined,
    },
    select: { kind: true, data: true, storeName: true, storeCode: true },
    orderBy: { day: "asc" },
  });
  const real = rows.filter((r) => !isTestStore(r.storeName, r.storeCode));
  const of = <K extends ConnectKind>(kind: K) =>
    real.filter((r) => r.kind === kind).map((r) => r.data as RecordOf<K>);
  return { oos: of("OOS"), orders: of("ORDER"), payments: of("PAYMENT"), visits: of("VISIT") };
}

// Smart Up visits and the bot's MVs, checks and orders of the days from..to (inclusive), every
// TSM of Smart Up's totals, and the sales of the stores ordered from in from..to + 3 days. The
// days without a single Smart Up visit take the TSMs' visits from the route analysis (`source`:
// the routes and the positions when the caller has them already), and those visits their times
// from the visit-time report, where it has the same person, client and day.
export async function loadVisitData(
  period: { from: string; to: string },
  source?: { routes: RecordOf<"ROUTE">[]; hierarchy: Hierarchy | null },
): Promise<VisitData> {
  const [rows, people] = await Promise.all([
    db.connectRecord.findMany({
      where: {
        kind: { in: ["SU_VISIT", "VISIT", "OOS", "ORDER"] },
        day: { gte: period.from, lte: period.to },
      },
      select: { kind: true, data: true, storeName: true, storeCode: true },
      orderBy: { day: "asc" },
    }),
    db.connectRecord.findMany({ where: { kind: "SU_PERSON" }, select: { data: true } }),
  ]);
  const real = rows.filter((r) => !isTestStore(r.storeName, r.storeCode));
  const of = <K extends ConnectKind>(kind: K) =>
    real.filter((r) => r.kind === kind).map((r) => r.data as RecordOf<K>);
  const orders = of("ORDER");
  const clients = [...new Set(orders.map((o) => o.storeCode))];
  const [sales, range] = await Promise.all([
    clients.length
      ? db.connectRecord.findMany({
          where: {
            kind: "SALE",
            storeCode: { in: clients },
            day: { gte: period.from, lte: addDays(period.to, SALES_WINDOW_DAYS) },
          },
          select: { data: true },
        })
      : [],
    db.connectRecord.aggregate({
      where: { kind: "SALE" },
      _min: { day: true },
      _max: { day: true },
    }),
  ]);
  const suVisits = of("SU_VISIT");
  const routes = source?.routes ?? (await loadRoutes(period));
  const fromRoutes = visitsFromRoutes(routes, {
    ...period,
    hierarchy: source ? source.hierarchy : await loadHierarchy(),
    // A day with any row of the visit detail (a test store's too) is the detail's.
    covered: new Set(
      rows.filter((r) => r.kind === "SU_VISIT").map((r) => (r.data as RecordOf<"SU_VISIT">).day),
    ),
    times: routes.length ? await loadVisitTimes(period) : undefined,
  });
  return {
    suVisits: fromRoutes.visits.length ? [...suVisits, ...fromRoutes.visits] : suVisits,
    routeDays: fromRoutes.days,
    routeTimeDays: fromRoutes.timeDays,
    mv: of("VISIT"),
    oos: of("OOS"),
    orders,
    people: people.map((p) => p.data as RecordOf<"SU_PERSON">),
    // A store's day of sales is taken apart into its lines (a row stored before 23.11.2026 is
    // one already).
    sales: sales.flatMap((s) => saleLines(s.data as RecordOf<"SALE">)),
    salesRange:
      range._min.day && range._max.day ? { from: range._min.day, to: range._max.day } : null,
  };
}

// The visit times of the days from..to: who visited which client when (see indexVisitTimes).
// A month is a few thousand people's days, read whole: the staff is matched by titleKey, which
// the database cannot do by the index.
export async function loadVisitTimes(period: { from: string; to: string }) {
  const rows = await db.connectRecord.findMany({
    where: { kind: "SU_VISIT_TIME", day: { gte: period.from, lte: period.to } },
    select: { data: true },
  });
  return indexVisitTimes(rows.map((r) => r.data as VisitTimeDayRecord));
}

// The positions of the last employee info uploaded, as a tree (null: none uploaded). In order of
// their ИД, so ties (a cycle, a code in two positions' zones) are settled the same way each time.
export async function loadHierarchy() {
  const rows = await db.connectRecord.findMany({
    where: { kind: "SU_POSITION" },
    select: { data: true },
  });
  if (!rows.length) return null;
  const positions = rows
    .map((r) => r.data as RecordOf<"SU_POSITION">)
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return buildHierarchy(positions);
}

// Smart Up's route analysis of the months that from..to (days, inclusive) touch: a row per client
// of a field person's own route (a TSM, a distributor's rep), test stores left out. Managers'
// visits to other people's zones are not a route of their own and are left out.
export async function loadRoutes(period: { from: string; to: string }) {
  const rows = await db.connectRecord.findMany({
    where: { kind: "ROUTE", month: { gte: period.from.slice(0, 7), lte: period.to.slice(0, 7) } },
    select: { data: true, storeName: true, storeCode: true },
  });
  return rows
    .filter((r) => !isTestStore(r.storeName, r.storeCode))
    .map((r) => r.data as RecordOf<"ROUTE">)
    .filter((route) => !route.lead);
}

// The last day the loaded route analysis covers (null: none loaded).
export async function routesDataDate(): Promise<string | null> {
  const { _max } = await db.connectRecord.aggregate({
    where: { kind: "ROUTE" },
    _max: { day: true },
  });
  return _max.day || null;
}

// Smart Up's client base by store code (grade, equipment, coordinates, who is responsible); only
// the stores asked for, or all of them.
export async function loadClients(storeCodes?: string[]) {
  const rows = await db.connectRecord.findMany({
    where: { kind: "CLIENT", storeCode: storeCodes ? { in: storeCodes } : undefined },
    select: { data: true },
  });
  return new Map(
    rows.map((r) => r.data as RecordOf<"CLIENT">).map((client) => [client.storeCode, client]),
  );
}

// The ISM payment requests of the months from..to (the ISM block keeps its months).
export async function loadPayments(months: { from: string; to: string }) {
  // Only the payments: the checks and questionnaires of the same months are many times more.
  const rows = await db.connectRecord.findMany({
    where: {
      kind: "PAYMENT",
      month: { gte: months.from || undefined, lte: months.to || undefined },
    },
    select: { data: true, storeName: true, storeCode: true },
    orderBy: { day: "asc" },
  });
  return rows
    .filter((r) => !isTestStore(r.storeName, r.storeCode))
    .map((r) => r.data as RecordOf<"PAYMENT">);
}

export async function connectTotal() {
  return db.connectRecord.count();
}

// How fresh the data is: the latest day any record is about («Данные по 7 нояб.»), not when it
// was uploaded.
export async function connectDataDate(): Promise<string | null> {
  const { _max } = await db.connectRecord.aggregate({
    // People and positions have no day; sales have their own date in the orders block.
    // …and the client base none; a route analysis is a month so far, not the bot's data; the
    // visit times only add to the route analysis. ISM payment requests are counted by months and
    // are made ahead (one of 01.12.2026 in a November export put the default week on a week
    // without visits); ISM checklists and BDM audits are not shown. So the day is the visits'.
    where: {
      kind: {
        notIn: [
          "SU_PERSON",
          "SU_POSITION",
          "SALE",
          "CLIENT",
          "ROUTE",
          "SU_VISIT_TIME",
          "PAYMENT",
          "ISM_CHECK",
          "AUDIT",
        ],
      },
    },
    _max: { day: true },
  });
  return _max.day;
}

// The sales lines (a store, a day, a SKU) stored for the days from..to. Sales are stored a store's
// day per row but counted the way the report has them: a day has a line per SKU, and a row stored
// before 23.11.2026 is one line.
async function saleLineCount(client: Prisma.TransactionClient, from = "", to = "9999-12-31") {
  const [row] = await client.$queryRaw<{ lines: number }[]>`
    SELECT COALESCE(SUM(
      CASE WHEN jsonb_typeof("data"->'skus') = 'object'
           THEN (SELECT count(*) FROM jsonb_object_keys("data"->'skus'))
           ELSE 1 END), 0)::int AS "lines"
    FROM "ConnectRecord"
    WHERE "kind" = 'SALE' AND "day" >= ${from} AND "day" <= ${to}`;
  return row?.lines ?? 0;
}

// The sales of a period and of the one before it, summed in the database by who sold and whose
// store it is (see zone-sales.ts): a month of sales is tens of thousands of store-days, and only
// the sums are needed. `legacy`: some of those days were stored before the rep and the money
// were read (24.11.2026) and count for nothing here until the report is uploaded again.
export async function loadSalesGroups(
  period: { from: string; to: string },
  before: { from: string; to: string },
): Promise<{ groups: SalesGroup[]; legacy: boolean }> {
  const rows = await db.$queryRaw<
    {
      period: string;
      staff: string | null;
      tsm: string | null;
      blocks: number;
      sum: number;
      days: number;
      legacy: number;
      stores: string[] | null;
    }[]
  >`
    SELECT CASE WHEN "day" >= ${period.from} THEN 'now' ELSE 'before' END AS "period",
           "data"->>'staff' AS "staff",
           "data"->>'tsm' AS "tsm",
           COALESCE(SUM(("data"->>'blocks')::numeric), 0)::float8 AS "blocks",
           COALESCE(SUM(("data"->>'sum')::numeric), 0)::float8 AS "sum",
           COUNT(*)::int AS "days",
           COUNT(*) FILTER (WHERE NOT ("data" ? 'blocks'))::int AS "legacy",
           ARRAY_AGG(DISTINCT "storeCode") FILTER (WHERE "day" >= ${period.from}) AS "stores"
    FROM "ConnectRecord"
    WHERE "kind" = 'SALE'
      AND (("day" >= ${period.from} AND "day" <= ${period.to})
        OR ("day" >= ${before.from} AND "day" <= ${before.to}))
      -- Test stores are left out here as everywhere else (isTestStore).
      AND NOT (BTRIM("storeName", ' ' || CHR(9) || CHR(10) || CHR(13)) ~* ${TEST_STORE_SQL.pattern}
        OR "storeCode" = ${TEST_STORE_SQL.code})
    GROUP BY 1, 2, 3`;
  return {
    groups: rows.map((r) => ({
      period: r.period === "now" ? "now" : "before",
      staff: r.staff,
      tsm: r.tsm,
      blocks: r.blocks,
      sum: r.sum,
      days: r.days,
      stores: r.stores ?? [],
    })),
    legacy: rows.some((r) => r.period === "now" && r.legacy > 0),
  };
}

// The last delivery day of each of the stores before a day, in the sales loaded (a store not
// sold to before it is not in the map).
export async function loadLastSales(
  storeCodes: string[],
  before: string,
): Promise<Map<string, string>> {
  if (!storeCodes.length) return new Map();
  const rows = await db.connectRecord.groupBy({
    by: ["storeCode"],
    where: { kind: "SALE", storeCode: { in: storeCodes }, day: { lt: before } },
    _max: { day: true },
  });
  return new Map(rows.flatMap((r) => (r._max.day ? [[r.storeCode, r._max.day] as const] : [])));
}

// The sales of these stores on the days from..to (inclusive), a store's day per row: what was sold
// to a store after something happened there («Путь OOS»).
export async function loadStoreSales(storeCodes: string[], days: { from: string; to: string }) {
  if (!storeCodes.length) return [];
  const rows = await db.connectRecord.findMany({
    where: {
      kind: "SALE",
      storeCode: { in: storeCodes },
      day: { gte: days.from, lte: days.to },
    },
    select: { data: true },
  });
  return rows.map((r) => r.data as RecordOf<"SALE">);
}

// What is loaded now, for the upload page: by kind the rows as the files have them (of sales:
// lines), the days they cover and when they were last written — and the facts the advice and
// the date check work on, here with the sales stored before 24.11.2026 looked for.
export async function connectLoaded(timezone: string) {
  const { coverage, groups, sold } = await readCoverage(timezone, true);
  return {
    coverage,
    rows: groups.map((g) => ({
      kind: g.kind,
      // A row of the visit times is a person's day: counted in visits, which is its days summed.
      count:
        g.kind === "SALE"
          ? (sold?.lines ?? 0)
          : g.kind === "SU_VISIT_TIME"
            ? Object.values(coverage.days.SU_VISIT_TIME ?? {}).reduce((a, b) => a + b, 0)
            : g._count._all,
      from: g._min.day || null,
      to: g._max.day || null,
      at: g._max.updatedAt,
    })),
  };
}

// What is loaded, as the facts the upload advice and the date check work on (coverage.ts): each
// kind's rows, days and when it was written, the rows of every day of the daily kinds, the days
// the route analysis of each month reaches. `timezone`: the viewer's, for the days of the writes.
export async function connectCoverage(timezone: string): Promise<ConnectCoverage> {
  return (await readCoverage(timezone, false)).coverage;
}

// `sales`: also read every sales row once — its lines (a store's day has a line per SKU, a row
// stored before 23.11.2026 is one) and the days stored before 24.11.2026, without the rep and
// the money. A quarter of a second on three months of sales, so only the upload page asks.
async function readCoverage(timezone: string, sales: boolean) {
  const [groups, dayRows, routeMonths, sources, legacy] = await Promise.all([
    db.connectRecord.groupBy({
      by: ["kind"],
      _count: { _all: true },
      _min: { day: true },
      _max: { day: true, updatedAt: true },
    }),
    // Counted from the index alone for the four kinds; a Smart Up visit counts on its day when it
    // was made (a plan for a day ahead is not data), which is in the row itself; the visit times
    // are a person's day per row, with the day's visits counted inside.
    db.$queryRaw<{ kind: DailyKind; day: string; rows: number }[]>`
      SELECT "kind"::text AS "kind", "day", COUNT(*)::int AS "rows"
      FROM "ConnectRecord"
      WHERE "kind" IN ('VISIT', 'OOS', 'ORDER', 'SALE')
      GROUP BY 1, 2
      UNION ALL
      SELECT 'SU_VISIT', "day", COUNT(*)::int
      FROM "ConnectRecord"
      WHERE "kind" = 'SU_VISIT' AND "data"->>'factDay' IS NOT NULL
      GROUP BY 2
      UNION ALL
      SELECT 'SU_VISIT_TIME', "day", COALESCE(SUM(("data"->>'count')::int), 0)::int
      FROM "ConnectRecord"
      WHERE "kind" = 'SU_VISIT_TIME'
      GROUP BY 2`,
    db.connectRecord.groupBy({ by: ["month"], where: { kind: "ROUTE" }, _max: { day: true } }),
    db.connectSource.findMany({ select: { kind: true, exportDay: true } }),
    sales
      ? db.$queryRaw<{ lines: number; from: string | null; to: string | null }[]>`
          SELECT COALESCE(SUM(
                   CASE WHEN jsonb_typeof("data"->'skus') = 'object'
                        THEN (SELECT count(*) FROM jsonb_object_keys("data"->'skus'))
                        ELSE 1 END), 0)::int AS "lines",
                 MIN("day") FILTER (WHERE NOT ("data" ? 'blocks')) AS "from",
                 MAX("day") FILTER (WHERE NOT ("data" ? 'blocks')) AS "to"
          FROM "ConnectRecord"
          WHERE "kind" = 'SALE'`
      : [],
  ]);
  const sold = legacy[0] ?? null;
  const days: ConnectCoverage["days"] = {};
  for (const row of dayRows) (days[row.kind] ??= {})[row.day] = row.rows;
  const kinds: ConnectCoverage["kinds"] = {};
  for (const group of groups) {
    const ofDays = isDaily(group.kind) ? Object.keys(days[group.kind] ?? {}).sort() : null;
    kinds[group.kind] = {
      rows: group._count._all,
      from: ofDays ? (ofDays[0] ?? null) : group._min.day || null,
      to: ofDays ? (ofDays.at(-1) ?? null) : group._max.day || null,
      loadedDay: group._max.updatedAt ? todayInTimezone(timezone, group._max.updatedAt) : null,
      exportDay: sources.find((s) => s.kind === group.kind)?.exportDay ?? null,
    };
  }
  const coverage: ConnectCoverage = {
    kinds,
    days,
    routeMonths: Object.fromEntries(
      routeMonths.flatMap((m) => (m._max.day ? [[m.month, m._max.day] as const] : [])),
    ),
    legacySales: sold?.from && sold.to ? { from: sold.from, to: sold.to } : null,
  };
  return { coverage, groups, sold };
}

// Who uploaded each kind last: the person of the latest upload that had the kind (uploads made
// by the server's script have nobody).
export async function connectUploaders(): Promise<Map<ConnectKind, string>> {
  const imports = await db.connectImport.findMany({
    where: { userId: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { userId: true, kinds: true },
  });
  const byKind = new Map<string, string>();
  for (const log of imports)
    for (const kind of log.kinds.split(","))
      if (kind && !byKind.has(kind)) byKind.set(kind, log.userId!);
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(byKind.values())] } },
    select: { id: true, firstName: true, lastName: true },
  });
  const names = new Map(users.map((u) => [u.id, displayName(u)]));
  return new Map(
    [...byKind].flatMap(([kind, id]) =>
      names.has(id) ? [[kind as ConnectKind, names.get(id)!] as const] : [],
    ),
  );
}

// «Как выгрузить»: the owner's own steps for each kind of data (plain text), shown on the upload
// page to everyone who uploads. Nobody else knows the menus of Smart Up and of the bot.
const HOWTO_KEY = "connect.howto";
export const HOWTO_MAX = 600;

export async function connectHowTo(): Promise<Partial<Record<ConnectKind, string>>> {
  const stored = await readLinks(HOWTO_KEY);
  return Object.fromEntries(
    Object.entries(stored).filter(
      ([kind, text]) => UPLOAD_KINDS.includes(kind as ConnectKind) && typeof text === "string",
    ),
  );
}

// Saves the owner's steps for a kind (empty: removes them). The owner only.
export async function saveConnectHowTo(actor: Actor, kind: string, text: string) {
  if (!canSetConnectRules(actor)) throw new ConnectError("forbidden");
  if (!UPLOAD_KINDS.includes(kind as ConnectKind)) throw new ConnectError("unknown");
  // Plain text: lines kept, spaces tidied, no control characters.
  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, HOWTO_MAX);
  const all = await connectHowTo();
  if (clean) all[kind as ConnectKind] = clean;
  else delete all[kind as ConnectKind];
  const value = JSON.stringify(all);
  await db.systemState.upsert({
    where: { key: HOWTO_KEY },
    create: { key: HOWTO_KEY, value },
    update: { value },
  });
  await logActivity({
    actorId: actor.id,
    action: "connect.howto_saved",
    entityType: "SystemState",
    entityId: HOWTO_KEY,
    details: { kind, length: clean.length },
  });
  return clean;
}

// Which TSM (by its code, «TSM_TST_1»; links saved before 10.11.2026 have the bot's full name
// «TSM_TST_1 - Имя», which means the same code) belongs to which person in the app, set by the
// owner or a manager: an employee then sees only their own list, a manager the TSMs of their team.
const PEOPLE_KEY = "connect.people";
// Which position of the employee info (by its title) belongs to which person in the app: that
// person sees every TSM under the position.
const POSITIONS_KEY = "connect.positions";

async function readLinks(key: string): Promise<Record<string, string>> {
  const row = await db.systemState.findUnique({ where: { key } });
  if (!row) return {};
  try {
    const value: unknown = JSON.parse(row.value);
    return value && typeof value === "object" ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

// The lines «Аналитика Connect» measures against («Нормы»): the standard ones until the owner
// saves their own.
const RULES_KEY = "connect.rules";

export async function loadConnectRules(): Promise<ConnectRules> {
  const row = await db.systemState.findUnique({ where: { key: RULES_KEY } });
  if (!row) return { ...DEFAULT_RULES };
  try {
    return parseRules(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_RULES };
  }
}

// The lines are the company's, so only the owner sets them.
export const canSetConnectRules = (user: Viewer) => user.role === "OWNER" && canSeeConnect(user);

// Saves the lines (`null`: back to the standard ones). The owner only.
export async function saveConnectRules(actor: Actor, rules: ConnectRules | null) {
  if (!canSetConnectRules(actor)) throw new ConnectError("forbidden");
  if (rules) {
    const value = JSON.stringify(parseRules(rules));
    await db.systemState.upsert({
      where: { key: RULES_KEY },
      create: { key: RULES_KEY, value },
      update: { value },
    });
  } else {
    await db.systemState.deleteMany({ where: { key: RULES_KEY } });
  }
  await logActivity({
    actorId: actor.id,
    action: "connect.rules_saved",
    entityType: "SystemState",
    entityId: RULES_KEY,
    details: rules ? { ...rules } : { reset: true },
  });
}

export const connectPeopleLinks = () => readLinks(PEOPLE_KEY);
export const connectPositionLinks = () => readLinks(POSITIONS_KEY);

// The people a bot name can be linked to: everyone active.
export async function connectAppUsers() {
  return db.user.findMany({
    where: { deactivatedAt: null },
    select: { id: true, firstName: true, lastName: true },
    orderBy: { firstName: "asc" },
  });
}

// Links a position (by its title) to a person in the app, or unlinks it with `userId` null.
export async function linkConnectPosition(actor: Actor, title: string, userId: string | null) {
  if (!canLeadConnect(actor)) throw new ConnectError("forbidden");
  const name = title.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!name) throw new ConnectError("empty");
  if (userId && !(await db.user.findFirst({ where: { id: userId, deactivatedAt: null } })))
    throw new ConnectError("unknown");
  const links = await connectPositionLinks();
  for (const key of Object.keys(links)) if (titleKey(key) === titleKey(name)) delete links[key];
  if (userId) links[name] = userId;
  const value = JSON.stringify(links);
  await db.systemState.upsert({
    where: { key: POSITIONS_KEY },
    create: { key: POSITIONS_KEY, value },
    update: { value },
  });
  await logActivity({
    actorId: actor.id,
    action: "connect.position_linked",
    entityType: "SystemState",
    entityId: POSITIONS_KEY,
    details: { title: name, userId },
  });
}

// Links a TSM code (or a bot name: its code is taken) to a person in the app, or unlinks it with
// `userId` null. Old links by full name for the same code are replaced.
export async function linkConnectPerson(actor: Actor, name: string, userId: string | null) {
  if (!canLeadConnect(actor)) throw new ConnectError("forbidden");
  const person = personCode(name.trim().slice(0, 200));
  if (!person) throw new ConnectError("empty");
  if (userId && !(await db.user.findFirst({ where: { id: userId, deactivatedAt: null } })))
    throw new ConnectError("unknown");
  const links = await connectPeopleLinks();
  for (const key of Object.keys(links))
    if (personCode(key)?.toUpperCase() === person.toUpperCase()) delete links[key];
  if (userId) links[person] = userId;
  const value = JSON.stringify(links);
  await db.systemState.upsert({
    where: { key: PEOPLE_KEY },
    create: { key: PEOPLE_KEY, value },
    update: { value },
  });
  await logActivity({
    actorId: actor.id,
    action: "connect.person_linked",
    entityType: "SystemState",
    entityId: PEOPLE_KEY,
    details: { name: person, userId },
  });
}

export async function lastImports(take = 8) {
  return db.connectImport.findMany({ orderBy: { createdAt: "desc" }, take });
}

export type ImportResult = {
  name: string;
  // The file was not loaded: no sheet of it was known by its columns, or it is the samples file
  // as it was downloaded. The other files of the upload are loaded all the same.
  problem?: "unknown" | "sample";
  sheets: {
    kind: ConnectKind;
    created: number;
    updated: number;
    skipped: number;
    // Rows kept as they were: the file is older than what was loaded (`newer` = up to when).
    kept: number;
    newer: string | null;
    // The days the file covers and its rows from test stores (left out of every number).
    from: string | null;
    to: string | null;
    test: number;
    // Rows of the samples file left among the person's own (not loaded).
    samples: number;
    // Smart Up visits and sales: the rows of those days that were there before and were replaced;
    // positions: all that were there.
    replaced: number | null;
  }[];
};

const MAX_FILE = 50 * 1024 * 1024;

// A store's day of sales stands for its lines (one per SKU), any other row for itself.
const linesOf = (row: ParsedRow) =>
  row.kind === "SALE" && "skus" in row.record ? Object.keys(row.record.skus).length : 1;

// What an upload says about a sheet: «файл за 1 авг. – 7 нояб., 5 строк тестовых точек не учтено».
function coverage(sheet: ParsedSheet) {
  const days = sheet.rows
    .map((r) => r.record.day)
    .filter(Boolean)
    .sort();
  return {
    from: days[0] ?? null,
    to: days.at(-1) ?? null,
    // The visit times come without their test stores (left out and counted while reading).
    test:
      (sheet.test ?? 0) +
      sheet.rows
        .filter((r) => isTestStore(r.record.storeName, r.record.storeCode))
        .reduce((count, r) => count + linesOf(r), 0),
  };
}

// Uploads exports: rows with an ID already in the base are updated, new ones are added. A file
// that cannot be loaded — no sheet of it is known by its columns, or it is the samples file as
// downloaded — does not stop the others: it comes back in the results with its `problem`. Only
// when no file at all can be loaded is that the error of the whole upload.
export async function importConnectFiles(
  actor: Actor,
  files: { name: string; buffer: Buffer }[],
): Promise<ImportResult[]> {
  if (!canLeadConnect(actor)) throw new ConnectError("forbidden");
  if (!files.length) throw new ConnectError("empty");
  if (files.some((f) => f.buffer.length > MAX_FILE)) throw new ConnectError("tooBig");
  const parsed = [];
  // By the file's place among the chosen ones (two files may have one name).
  const outcome: ImportResult[] = [];
  for (const [index, file] of files.entries()) {
    const sheets = await parseWorkbook(file.buffer, { name: file.name }).catch(() => []);
    if (!sheets.length) outcome[index] = { name: file.name, problem: "unknown", sheets: [] };
    // The samples file as it was downloaded (modules/connect/samples.ts): none of its rows is the
    // person's own, so nothing is loaded and nothing is replaced.
    else if (sheets.some((s) => s.samples) && sheets.every((s) => !s.rows.length))
      outcome[index] = { name: file.name, problem: "sample", sheets: [] };
    // Own rows put into the samples file: the sheets left as they were are passed over.
    else parsed.push({ ...file, index, sheets: sheets.filter((s) => s.rows.length || !s.samples) });
  }
  if (!parsed.length)
    throw new ConnectError(outcome.some((o) => o.problem === "unknown") ? "unknown" : "sample");
  const results: ImportResult[] = [];
  for (const file of parsed) {
    const log = await db.connectImport.create({
      data: {
        userId: actor.id,
        fileName: file.name.slice(0, 200),
        kinds: [...new Set(file.sheets.map((s) => s.kind))].join(","),
        created: 0,
        updated: 0,
        skipped: 0,
      },
    });
    const sheets = [];
    for (const sheet of file.sheets) {
      const counts = await saveRows(sheet.kind, sheet.rows, log.id);
      sheets.push({
        kind: sheet.kind,
        ...counts,
        skipped: sheet.skipped,
        samples: sheet.samples ?? 0,
        ...coverage(sheet),
      });
    }
    await db.connectImport.update({
      where: { id: log.id },
      data: {
        created: sheets.reduce((a, s) => a + s.created, 0),
        updated: sheets.reduce((a, s) => a + s.updated, 0),
        skipped: sheets.reduce((a, s) => a + s.skipped, 0),
        kept: sheets.reduce((a, s) => a + s.kept, 0),
      },
    });
    results.push((outcome[file.index] = { name: file.name, sheets }));
    // The data is saved; the file itself is kept as the sample of its kinds. Not being able to
    // keep it (no room on the disk, the folder cannot be written) does not undo the upload.
    await keepAsSource(actor.id, file, sheets).catch((error) =>
      console.error(
        "Connect: the uploaded file was not kept as a sample",
        error instanceof Error ? error.message : error,
      ),
    );
  }
  await logActivity({
    actorId: actor.id,
    action: "connect.imported",
    entityType: "ConnectImport",
    entityId: results
      .map((r) => r.name)
      .join(", ")
      .slice(0, 200),
    details: results,
  });
  // In the order the files were chosen, the ones not loaded among them.
  return outcome;
}

// Keeps the file for the kinds it wrote rows of: not for a sheet without rows of its own, and
// not for a kind whose every row was left as it was (the file is older than what is loaded).
async function keepAsSource(
  userId: string,
  file: { name: string; buffer: Buffer; sheets: ParsedSheet[] },
  results: ImportResult["sheets"],
) {
  const kinds = new Map<ConnectKind, SourceKind>();
  for (const sheet of results) {
    if (sheet.created + sheet.updated === 0) continue;
    const rows = sheet.created + sheet.updated + sheet.kept;
    const was = kinds.get(sheet.kind);
    const days = [was?.from, was?.to, sheet.from, sheet.to].filter(Boolean).sort();
    kinds.set(sheet.kind, {
      kind: sheet.kind,
      rows: (was?.rows ?? 0) + rows,
      from: days[0] ?? null,
      to: days.at(-1) ?? null,
      // Rows of an export older than the newest one loaded («Этот файл старее…»).
      older: Boolean(sheet.newer) && (was?.older ?? true),
    });
  }
  // The latest record time of the whole file: an export cannot have been made before it.
  const latest = file.sheets
    .map((sheet) => exportTime(sheet.rows))
    .filter(Boolean)
    .sort()
    .at(-1);
  await storeConnectSources(userId, file, [...kinds.values()], latest ?? null);
}

// Rows parsed elsewhere (the server's data-load script): saved the same way as an upload.
export async function importConnectRows(userId: string | null, name: string, rows: ParsedRow[]) {
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const log = await db.connectImport.create({
    data: {
      userId,
      fileName: name.slice(0, 200),
      kinds: kinds.join(","),
      created: 0,
      updated: 0,
      skipped: 0,
    },
  });
  const sheets = [];
  for (const kind of kinds) {
    const counts = await saveRows(
      kind,
      rows.filter((r) => r.kind === kind),
      log.id,
    );
    sheets.push({ kind, ...counts, skipped: 0 });
  }
  await db.connectImport.update({
    where: { id: log.id },
    data: {
      created: sheets.reduce((a, s) => a + s.created, 0),
      updated: sheets.reduce((a, s) => a + s.updated, 0),
      kept: sheets.reduce((a, s) => a + s.kept, 0),
    },
  });
  // The script reports what changed; rows kept as newer are in the upload history.
  return sheets.map(({ kind, created, updated, skipped }) => ({ kind, created, updated, skipped }));
}

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// How fresh an export is: its latest event — a record made, or an answer, delivery or decision
// on one (every "YYYY-MM-DDTHH:mm" in the rows). An export made later has later events, even
// when it covers fewer months.
export function exportTime(rows: ParsedRow[]): string | null {
  let max: string | null = null;
  for (const { record } of rows)
    for (const value of Object.values(record))
      if (typeof value === "string" && STAMP.test(value) && (max === null || value > max))
        max = value;
  return max;
}

const recordFields = (record: ParsedRow["record"], importId: string, asOf: string | null) => ({
  storeCode: record.storeCode,
  storeName: record.storeName,
  city: record.city,
  channel: record.channel,
  day: record.day,
  month: record.month,
  person: record.person,
  data: record as unknown as Prisma.InputJsonValue,
  importId,
  asOf,
});

// A Smart Up detail replaces, never appends: the visits of the file's days (first to last) go,
// the file's rows come (a later export turns plans not visited yet into visits with an ID).
async function replaceSmartUpVisits(rows: ParsedRow[], importId: string) {
  const byId = new Map(rows.map((r) => [r.record.id, r.record]));
  const days = [...byId.values()].map((r) => r.day).sort();
  const from = days[0];
  const to = days.at(-1);
  if (!from || !to) return { created: 0, updated: 0, kept: 0, newer: null, replaced: 0 };
  const [removed] = await db.$transaction([
    db.connectRecord.deleteMany({ where: { kind: "SU_VISIT", day: { gte: from, lte: to } } }),
    // The same visit stored under another day (its plan day before it was made).
    db.connectRecord.deleteMany({
      where: { kind: "SU_VISIT", externalId: { in: [...byId.keys()] } },
    }),
    db.connectRecord.createMany({
      data: [...byId.values()].map((r) => ({
        kind: "SU_VISIT" as const,
        externalId: r.id,
        ...recordFields(r, importId, null),
      })),
    }),
  ]);
  return { created: byId.size, updated: 0, kept: 0, newer: null, replaced: removed.count };
}

const inChunks = <T>(list: T[], size = 5000) => {
  const chunks: T[][] = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
};

// The employee info and the client base are snapshots of the CRM: an upload replaces every row of
// its kind. A sheet without a row changes nothing.
async function replaceAll(kind: "SU_POSITION" | "CLIENT", rows: ParsedRow[], importId: string) {
  const byId = new Map(rows.map((r) => [r.record.id, r.record]));
  if (!byId.size) return { created: 0, updated: 0, kept: 0, newer: null, replaced: 0 };
  const data = [...byId.values()].map((r) => ({
    kind,
    externalId: r.id,
    ...recordFields(r, importId, null),
  }));
  const [removed] = await db.$transaction([
    db.connectRecord.deleteMany({ where: { kind } }),
    ...inChunks(data).map((chunk) => db.connectRecord.createMany({ data: chunk })),
  ]);
  return { created: byId.size, updated: 0, kept: 0, newer: null, replaced: removed.count };
}

// A route analysis is its month so far: it replaces the routes of that month (a later export has
// more days and turns visits still ahead into made or missed ones).
async function replaceRoutes(rows: ParsedRow[], importId: string) {
  const byId = new Map(rows.map((r) => [r.record.id, r.record]));
  const months = [...new Set([...byId.values()].map((r) => r.month))];
  if (!byId.size) return { created: 0, updated: 0, kept: 0, newer: null, replaced: 0 };
  const data = [...byId.values()].map((r) => ({
    kind: "ROUTE" as const,
    externalId: r.id,
    ...recordFields(r, importId, null),
  }));
  const [removed] = await db.$transaction([
    db.connectRecord.deleteMany({ where: { kind: "ROUTE", month: { in: months } } }),
    ...inChunks(data).map((chunk) => db.connectRecord.createMany({ data: chunk })),
  ]);
  return { created: byId.size, updated: 0, kept: 0, newer: null, replaced: removed.count };
}

// A sales report replaces the sales of its days (first to last); rows of the same store, day and
// SKU are summed. A row is written per store and day, with the day's SKUs inside (SaleDayRecord);
// what was created and replaced is counted in lines, as the report has them.
const SALES_CHUNK = 5000;
const SALES_SAVE_TIMEOUT = 10 * 60_000;

// Rows written by the database from one JSON text per chunk: createMany took half a minute and
// over a gigabyte for a sales report's rows, this takes seconds. The columns are the record's
// own fields (see recordFields); the row's ID is the database's random one instead of a cuid.
async function insertRecords(
  tx: Prisma.TransactionClient,
  kind: "SALE" | "SU_VISIT_TIME",
  records: ParsedRow["record"][],
  importId: string,
) {
  const now = new Date();
  for (let i = 0; i < records.length; i += SALES_CHUNK)
    await tx.$executeRaw`
      INSERT INTO "ConnectRecord"
        ("id", "kind", "externalId", "storeCode", "storeName", "city", "channel", "day",
         "month", "person", "data", "importId", "updatedAt")
      SELECT gen_random_uuid()::text, ${kind}::"ConnectKind", r->>'id', r->>'storeCode',
             r->>'storeName', r->>'city', r->>'channel', r->>'day', r->>'month', r->>'person', r,
             ${importId}, ${now}
      FROM jsonb_array_elements(${JSON.stringify(records.slice(i, i + SALES_CHUNK))}::jsonb) r`;
}

// The report of visit times replaces the visits of its days (first to last), like the visit
// detail and the sales. A row is written per person and day, with the day's clients and times
// inside (VisitTimeDayRecord); what was created and replaced is counted in visits, as the report
// has them.
async function replaceVisitTimes(rows: ParsedRow[], importId: string) {
  const visits = collectVisitTimes();
  for (const row of rows) if (row.kind === "SU_VISIT_TIME") visits.add(row.record);
  const records = visits.days();
  const days = records.map((r) => r.day).sort();
  const from = days[0];
  const to = days.at(-1);
  if (!from || !to) return { created: 0, updated: 0, kept: 0, newer: null, replaced: 0 };
  const removed = await db.$transaction(
    async (tx) => {
      const [gone] = await tx.$queryRaw<{ visits: number }[]>`
        SELECT COALESCE(SUM(("data"->>'count')::int), 0)::int AS "visits"
        FROM "ConnectRecord"
        WHERE "kind" = 'SU_VISIT_TIME' AND "day" >= ${from} AND "day" <= ${to}`;
      await tx.connectRecord.deleteMany({
        where: { kind: "SU_VISIT_TIME", day: { gte: from, lte: to } },
      });
      await insertRecords(tx, "SU_VISIT_TIME", records, importId);
      return gone?.visits ?? 0;
    },
    { maxWait: 15_000, timeout: SALES_SAVE_TIMEOUT },
  );
  return { created: visits.visits, updated: 0, kept: 0, newer: null, replaced: removed };
}

async function replaceSales(rows: ParsedRow[], importId: string) {
  const sales = collectSales();
  for (const row of rows) if (row.kind === "SALE") sales.add(row.record);
  const records = sales.days();
  let from = records[0]?.day;
  let to = from;
  if (!from || !to) return { created: 0, updated: 0, kept: 0, newer: null, replaced: 0 };
  for (const { day } of records) {
    if (day < from) from = day;
    if (day > to) to = day;
  }
  const days = { gte: from, lte: to };
  // A sales report of three months is over a hundred thousand store-days: one transaction (the
  // old days are gone only when the new ones are in), given the time it may take instead of the
  // default five seconds. The rows stored before 23.11.2026 (one per line) go the same way.
  const removed = await db.$transaction(
    async (tx) => {
      const gone = await saleLineCount(tx, days.gte, days.lte);
      await tx.connectRecord.deleteMany({ where: { kind: "SALE", day: days } });
      await insertRecords(tx, "SALE", records, importId);
      return gone;
    },
    { maxWait: 15_000, timeout: SALES_SAVE_TIMEOUT },
  );
  return { created: sales.lines, updated: 0, kept: 0, newer: null, replaced: removed };
}

async function saveRows(kind: ConnectKind, rows: ParsedRow[], importId: string) {
  if (kind === "SU_VISIT") return replaceSmartUpVisits(rows, importId);
  if (kind === "SU_POSITION" || kind === "CLIENT") return replaceAll(kind, rows, importId);
  if (kind === "SALE") return replaceSales(rows, importId);
  if (kind === "SU_VISIT_TIME") return replaceVisitTimes(rows, importId);
  if (kind === "ROUTE") return replaceRoutes(rows, importId);
  // BDM audits were saved as Market Visits before 23.11.2026: an audit takes its row from there.
  if (kind === "AUDIT")
    await db.connectRecord.deleteMany({
      where: { kind: "VISIT", externalId: { in: rows.map((r) => r.record.id) } },
    });
  // The last row wins when an export repeats an ID.
  const byId = new Map(rows.map((r) => [r.record.id, r.record]));
  // Smart Up's people have no dates: a later file always writes them.
  const asOf = kind === "SU_PERSON" ? null : exportTime(rows);
  const stored = new Map(
    (
      await db.connectRecord.findMany({
        where: { kind, externalId: { in: [...byId.keys()] } },
        select: { externalId: true, asOf: true },
      })
    ).map((r) => [r.externalId, r.asOf]),
  );
  // A row written from a newer export keeps its (newer) status.
  const isNewer = (id: string) => {
    const was = stored.get(id);
    return Boolean(was && asOf && was > asOf);
  };
  const newestLoaded = await db.connectRecord.aggregate({ where: { kind }, _max: { asOf: true } });
  const newer =
    asOf && newestLoaded._max.asOf && newestLoaded._max.asOf > asOf ? newestLoaded._max.asOf : null;
  const fields = (record: ParsedRow["record"]) => recordFields(record, importId, asOf);
  const fresh = [...byId.values()].filter((r) => !stored.has(r.id));
  const known = [...byId.values()].filter((r) => stored.has(r.id) && !isNewer(r.id));
  const kept = [...byId.values()].filter((r) => isNewer(r.id)).length;
  await db.connectRecord.createMany({
    data: fresh.map((r) => ({ kind, externalId: r.id, ...fields(r) })),
  });
  for (let i = 0; i < known.length; i += 200)
    await db.$transaction(
      known.slice(i, i + 200).map((r) =>
        db.connectRecord.update({
          where: { kind_externalId: { kind, externalId: r.id } },
          data: fields(r),
        }),
      ),
    );
  return { created: fresh.length, updated: known.length, kept, newer, replaced: null };
}

// Removes everything uploaded (to start over with fresh exports).
export async function clearConnectData(actor: Actor) {
  if (actor.role !== "OWNER") throw new ConnectError("forbidden");
  const { count } = await db.connectRecord.deleteMany();
  // The files kept as samples of what was loaded go too.
  await removeConnectSources();
  await logActivity({
    actorId: actor.id,
    action: "connect.cleared",
    entityType: "ConnectRecord",
    entityId: "all",
    details: { count },
  });
  return count;
}
