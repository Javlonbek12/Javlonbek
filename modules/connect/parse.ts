import ExcelJS from "exceljs";

import type { ConnectKind } from "@/lib/generated/prisma/enums";

import { isTestStore } from "./analytics";
import { openLightXlsx, type LightCell, type LightSheet } from "./light-xlsx";

// Reads the Connect bot's and Smart Up's Excel exports. Each export is a sheet with a header row;
// the format is recognised by its columns, whatever the sheet or file is called:
// - the bot's Russian exports: stock checks (OOS), express orders, ISM payment requests, visits;
// - the bot's English exports: Market Visit, OOS check, OOS orders (mapped to the same records);
// - Smart Up: the visit detail (plans and visits) and the totals per TSM (names and zones);
// - the CRM's employee info (positions and who reports to whom) and its sales report;
// - Smart Up's «Конструктор отчётов» of visits with the start and the end of each.

export type Cell = string | number | null;

// A row of the samples workbook («все данные с образцами»: a sheet per export, to show what to
// upload) carries this mark in one of its text cells. Such a row is never data: an untouched
// samples file uploaded back must change nothing, and several exports replace everything stored
// of their kind or period.
export const SAMPLE_MARK = "[ОБРАЗЕЦ]";
function isSample(cells: Cell[]) {
  for (const cell of cells) if (typeof cell === "string" && cell.includes(SAMPLE_MARK)) return true;
  return false;
}

// Statuses of a product in a stock check other than "in stock".
export const OOS_STATUSES = ["OUT", "LOW", "NOT_BOUGHT"] as const;
export type OosStatus = (typeof OOS_STATUSES)[number];
const OOS_STATUS: Record<string, OosStatus> = {
  "Нет в наличии": "OUT",
  Недостаточно: "LOW",
  "Не было закупа": "NOT_BOUGHT",
};

type Base = {
  id: string;
  storeCode: string;
  storeName: string;
  city: string | null;
  channel: string | null;
  // Local date and time as YYYY-MM-DDTHH:mm, its day and month.
  at: string;
  day: string;
  month: string;
  person: string | null;
};

export type OosRecord = Base & {
  missing: number;
  low: number;
  orderCreated: boolean;
  orderNo: string | null;
  delivery: string | null;
  // Only the products that were not fully in stock.
  skus: Record<string, OosStatus>;
};

export type OrderRecord = Base & {
  status: string | null;
  express: boolean;
  payment: string | null;
  sourceCheck: string | null;
  storeAnswer: string | null;
  storeAnswerAt: string | null;
  agent: string | null;
  agentAnswer: string | null;
  deliveredAt: string | null;
  outcome: string | null;
  daysToDeliver: number | null;
  positions: number;
  adjusted: boolean;
  packs: number;
  sum: number;
  skus: Record<string, number>;
};

export type PaymentRecord = Base & {
  checklist: number | null;
  roi: "positive" | "negative" | null;
  tsmDecision: string | null;
  contractSum: number;
  toPay: number | null;
  bdmDecision: string | null;
  bdm: string | null;
  bdmAt: string | null;
  bumDecision: string | null;
  bum: string | null;
  bumAt: string | null;
  paid: string | null;
  // The checklist questions answered "yes" (true) or "no" (false).
  checks: { q: string; ok: boolean }[];
};

export type VisitRecord = Base & {
  template: string | null;
  status: string | null;
  percent: number | null;
  creator: string | null;
  doneAt: string | null;
  taskStatus: string | null;
  problems: number;
  problemList: string[];
  photos: number;
  answers: { q: string; a: string }[];
  // The questions of the questionnaire left blank (rows saved before 10.11.2026 don't have it).
  unanswered?: string[];
};

// A Smart Up visit: planned (has a plan date) or not, made (has a fact date) or not. `person` is
// the TSM code, `city` the working zone, `day` the fact date or else the plan date.
export type SuVisitRecord = Base & {
  planned: boolean;
  planDay: string | null;
  factDay: string | null;
  // "HH:mm"
  start: string | null;
  finish: string | null;
  // A visit read from the route analysis whose person came to the store several times that day
  // (the visit-time report): every one of the visits; `start` and `finish` are the first start
  // and the last end.
  spans?: VisitSpan[];
  backwall: string | null;
  comment: string | null;
  organization: string | null;
};

// A TSM from Smart Up's totals: `id` and `person` are the code.
export type SuPersonRecord = Base & {
  name: string | null;
  zone: string | null;
  organization: string | null;
};

// A position of the CRM's employee info: `id` is its ИД, `title` the position («BDM 99», a TSM
// code), `user` the person in it, `manager` the title of the position above it.
export type PositionRecord = Base & {
  title: string;
  user: string | null;
  zones: string[];
  roles: string[];
  manager: string | null;
  created: string | null;
  status: string | null;
};

// One SKU sold to a store on a delivery day (the CRM's sales report): `storeCode` is the client ID,
// `city` the organization, `channel` the POS channel. The quantity is in blocks of 10 packs;
// rows of the same store, day and SKU are summed when saved. This is the line the cross-check
// with orders works on, and how sales were stored before 23.11.2026 (a row per line).
export type SaleRecord = Base & {
  sku: string;
  blocks: number;
  // The report's «Штат» (the distributor's rep who sold: «DR 36»), «Responsible TSM» (KT&G's TSM
  // of the store; «Другие» is nobody) and the line's money — read since 24.11.2026, for the
  // sales by zone.
  staff?: string | null;
  tsm?: string | null;
  sum?: number;
};

// How sales are stored: a store's delivery day with every SKU sold on it (name → blocks); the ID
// is «store|day». Three months of sales are 386 000 lines but 112 000 store-days, and the lines
// of a day repeat the store's name and organization: a row per line made the table 350 MB.
export type SaleDayRecord = Base & {
  skus: Record<string, number>;
  // Since 24.11.2026, for the sales by zone: who sold and whose store it is (a store's day has
  // one rep: 9 store-days of 112 000 had two, the first is kept), and the day's blocks and money.
  // A day stored before that has none of the four.
  staff?: string | null;
  tsm?: string | null;
  blocks?: number;
  sum?: number;
};

// A made visit of Smart Up's «Конструктор отчётов» (visits with their start and end), as the
// report has it: `id` is the visit's ID, `person` and `staff` who made it («Штат»: a TSM's or a
// rep's position code, written as in the route analysis), `zone` the working zone, `storeCode`
// the client ID, `city` the organization. `start` and `finish` are "HH:mm" (Tashkent), both null
// when the time is not known: a visit's day is «Дата визита», and a start written on another
// date (a device's clock, a late sync — 0.6 % of the rows of 11.2026) is not a time of that day.
export type VisitTimeRecord = Base & {
  staff: string;
  zone: string | null;
  start: string | null;
  finish: string | null;
  // «Реализовано»: what was sold on the visit (0 when the cell is empty).
  sum: number;
};

// How the visit times are stored: a person's day with the clients visited on it; the ID is
// «staff|day» (the staff by titleKey). `visits`: client ID → that day's visits to the client,
// each «HH:mm-HH:mm» or «?» (time not known), joined by commas (read with visitSpans). A month
// is 83 000 visits but a few thousand person-days, and all a visit is needed for is its times: a
// row per visit would repeat the person, the zone, the organization and the store's name.
export type VisitTimeDayRecord = Base & {
  staff: string;
  // The working zones of the day's clients.
  zones: string[];
  visits: Record<string, string>;
  // The day's visits, those of them with times, and «Реализовано» summed.
  count: number;
  timed: number;
  sum: number;
};

// What happened with a client on a day of Smart Up's «Анализ маршрута»: a planned visit made
// without an order (P) or with one (PD), an unplanned one (U, UD), a planned visit not made (X), a
// planned visit still ahead (O).
export const ROUTE_CODES = ["P", "PD", "U", "UD", "X", "O"] as const;
export type RouteCode = (typeof ROUTE_CODES)[number];

// One client on someone's route for a month. `person` is who visits («Штат»): a TSM code, a
// distributor rep's («DR 02»), or a manager's position; `zone` the working zone the client is in
// (for the route's own person the same code); `storeCode` the client ID, `city` the organization,
// `day` the last day the export covers. `days`: the day of the month ("02") → what happened.
// `lead`: the row is a manager's visits to a zone that is not theirs (a supervisor, a BDM, a
// senior TSM coming along or checking) — not the zone's own route. Rows saved on 23.11.2026 before
// this have no `zone` and `lead` (and `person` is the zone).
export type RouteRecord = Base & {
  staff: string | null;
  zone?: string;
  lead?: boolean;
  days: Record<string, RouteCode>;
};

// Is `staff` the field person of the zone's own route: the zone itself («DR 02» in «DR 02»), one
// of its people («Key Account / KA TSM 1» in «Key Account / KA») or another TSM / rep standing in.
// Anyone else on a zone's clients is a manager visiting.
export function isOwnRoute(zone: string, staff: string) {
  const [z, s] = [titleKey(zone), titleKey(staff)];
  return s === z || s.startsWith(`${z} `) || /^(dr|tsm)[ -]/.test(s);
}

// A store of Smart Up's client base: `storeCode` is its ИД, `city` the district («Регион»),
// `person` the responsible TSM's code.
export type ClientRecord = Base & {
  organizations: string[];
  gps: { lat: number; lng: number } | null;
  grade: string | null;
  keyVisual: string | null;
  promotion: string | null;
  contractSum: number | null;
  equipment: string | null;
  bdm: string | null;
  dr: string | null;
  status: string | null;
};

// An ISM checklist (LEGO, Backwall, POG): `person` is who filled it in.
export type IsmCheckRecord = Base & {
  template: string | null;
  percent: number | null;
  roi: "positive" | "negative" | null;
  // What the checklist itself recommends, and what the TSM chose.
  recommended: string | null;
  requestNo: string | null;
  tsmDecision: string | null;
  payPercent: number | null;
  contractSum: number | null;
  toPay: number | null;
  comment: string | null;
  photos: number;
  checks: { q: string; ok: boolean }[];
};

export type ParsedRow =
  | { kind: "OOS"; record: OosRecord }
  | { kind: "ORDER"; record: OrderRecord }
  | { kind: "PAYMENT"; record: PaymentRecord }
  | { kind: "VISIT"; record: VisitRecord }
  | { kind: "SU_VISIT"; record: SuVisitRecord }
  | { kind: "SU_PERSON"; record: SuPersonRecord }
  | { kind: "SU_POSITION"; record: PositionRecord }
  // A row of the report (and a row stored before 23.11.2026), or a store's day.
  | { kind: "SALE"; record: SaleRecord | SaleDayRecord }
  | { kind: "ROUTE"; record: RouteRecord }
  | { kind: "CLIENT"; record: ClientRecord }
  | { kind: "ISM_CHECK"; record: IsmCheckRecord }
  | { kind: "AUDIT"; record: VisitRecord }
  // A row of the report, or a person's day.
  | { kind: "SU_VISIT_TIME"; record: VisitTimeRecord | VisitTimeDayRecord };

export type RecordOf<K extends ConnectKind> = Extract<ParsedRow, { kind: K }>["record"];

// The text of a cell: rich text, links and formulas become plain values; "—" means empty.
export function cellValue(value: ExcelJS.CellValue | LightCell): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 16).replace("T", " ");
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  if (typeof value === "object") {
    if ("richText" in value) return cellValue(value.richText.map((r) => r.text).join(""));
    if ("text" in value) return cellValue(value.text as ExcelJS.CellValue);
    if ("result" in value) return cellValue(value.result as ExcelJS.CellValue);
    return null;
  }
  // Exports sometimes have double spaces inside names ("Junior  Marketing  Assistent").
  const text = String(value).replace(/\s+/g, " ").trim();
  return text === "" || text === "—" ? null : text;
}

// "09.02.2026 21:22", "2026-02-09 21:22" or "09.02.2026" → "2026-02-09T21:22".
export function parseDateTime(value: Cell): string | null {
  if (value === null) return null;
  const text = String(value).trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(text);
  if (m) {
    const [, d, mo, y, h = "0", mi = "00"] = m;
    return `${y}-${mo!.padStart(2, "0")}-${d!.padStart(2, "0")}T${h.padStart(2, "0")}:${mi}`;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(text);
  if (m) {
    const [, y, mo, d, h = "00", mi = "00"] = m;
    return `${y}-${mo}-${d}T${h}:${mi}`;
  }
  return null;
}

const num = (value: Cell) => {
  if (value === null) return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/\s/g, ""));
  return Number.isFinite(n) ? n : null;
};
const str = (value: Cell) => (value === null ? null : String(value));
const yes = (value: Cell) => value === "Да";

// "HH:mm:ss", "1899-12-30 11:52" (a time cell read as a date) or a fraction of a day → "HH:mm".
export function parseTime(value: Cell): string | null {
  if (value === null) return null;
  if (typeof value === "number") {
    if (value < 0 || value >= 1) return null;
    const minutes = Math.round(value * 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const m = /(\d{1,2}):(\d{2})/.exec(String(value));
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : null;
}

// The bot writes people as "TSM_TST_1 - Name"; Smart Up and the analytics use the code before
// " - " ("KA / TSM_TST_2 - Name" → "KA / TSM_TST_2").
export function personCode(person: string | null | undefined): string | null {
  if (!person) return null;
  return person.split(" - ")[0]!.replace(/\s+/g, " ").trim() || null;
}

// A position title or TSM code compared without case, repeated spaces and with «_» as a space: the
// employee info may write «Bdm test» for «BDM TEST» and «BUM_TEST» for «BUM TEST».
export const titleKey = (title: string) =>
  title.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();

// The sheet formats: the bot's Russian exports (one per kind), its English exports and Smart Up's.
export type SheetFormat = ConnectKind | "VISIT_EN" | "OOS_EN" | "ORDER_EN";
type RuKind = "OOS" | "ORDER" | "PAYMENT" | "VISIT";

const KIND_OF: Record<SheetFormat, ConnectKind> = {
  OOS: "OOS",
  ORDER: "ORDER",
  PAYMENT: "PAYMENT",
  VISIT: "VISIT",
  SU_VISIT: "SU_VISIT",
  SU_PERSON: "SU_PERSON",
  SU_POSITION: "SU_POSITION",
  SALE: "SALE",
  ROUTE: "ROUTE",
  CLIENT: "CLIENT",
  ISM_CHECK: "ISM_CHECK",
  AUDIT: "AUDIT",
  SU_VISIT_TIME: "SU_VISIT_TIME",
  VISIT_EN: "VISIT",
  OOS_EN: "OOS",
  ORDER_EN: "ORDER",
};

// Which export a header row belongs to.
export function detectFormat(headers: string[]): SheetFormat | null {
  const has = (name: string) => headers.includes(name);
  if (has("Нет в наличии, поз.")) return "OOS";
  // The orders export of 11.2026 has no «Тип заказа» any more, but names the check it came from.
  if (has("Номер заказа") && (has("Тип заказа") || has("ID проверки-источника"))) return "ORDER";
  if (has("ID чек-листа") && has("Шаблон")) return "ISM_CHECK";
  if (has("ID заявки")) return "PAYMENT";
  if (has("Шаблон") && has("Статус проверки")) return "VISIT";
  if (has("Visit Plan Date") && has("Fact Visit Date") && has("Client ID")) return "SU_VISIT";
  if (has("Name of Employee") && has("Planned Visits")) return "SU_PERSON";
  // «Конструктор отчётов»: visits with their start and end. Its other columns are the report's
  // own choice (a custom field of the client, the sale of the visit) and may change.
  if (has("Визит (ИД)") && has("Дата визита") && has("Начало визита") && has("ИД клиента"))
    return "SU_VISIT_TIME";
  if (has("Название") && has("Руководитель") && has("Рабочие зоны")) return "SU_POSITION";
  if (has("ИД клиента") && has("ТМЦ") && has("Количество продажи")) return "SALE";
  if (has("ИД") && has("GPS координаты") && has("Responsible TSM")) return "CLIENT";
  if (has("Рабочая зона") && has("ИД клиента") && has("Итог за неделю")) return "ROUTE";
  if (has("ID visit") && has("Шаблон")) return "VISIT_EN";
  if (has("ID Check") && has("OOS issue")) return "OOS_EN";
  if (has("Order Number") && has("Amount (UZS)")) return "ORDER_EN";
  return null;
}

export function detectKind(headers: string[]): ConnectKind | null {
  const format = detectFormat(headers);
  return format ? KIND_OF[format] : null;
}

const ID_COLUMN: Record<RuKind, string> = {
  OOS: "ID проверки",
  ORDER: "Номер заказа",
  PAYMENT: "ID заявки",
  VISIT: "ID проверки",
};
const DATE_COLUMN: Record<RuKind, string> = {
  OOS: "Дата проверки",
  ORDER: "Дата заказа",
  PAYMENT: "Дата заявки",
  VISIT: "Дата создания",
};

// The columns between two named ones (products in checks and orders, questions in requests).
function between(headers: string[], after: string, before?: string) {
  const start = headers.indexOf(after);
  const end = before ? headers.indexOf(before) : headers.length;
  if (start < 0) return [];
  return headers
    .map((name, index) => ({ name, index }))
    .filter((c) => c.index > start && c.index < (end < 0 ? headers.length : end) && c.name);
}

// One row → a typed record, or null when it has no ID, store or date (no code for a TSM).
export function parseRow(format: SheetFormat, headers: string[], cells: Cell[]): ParsedRow | null {
  switch (format) {
    case "VISIT_EN":
    case "OOS_EN":
    case "ORDER_EN":
      return parseEnglishRow(format, headers, cells);
    case "SU_VISIT":
      return parseSmartUpVisit(headers, cells);
    case "SU_PERSON":
      return parseSmartUpPerson(headers, cells);
    case "SU_POSITION":
      return parsePosition(headers, cells);
    case "SALE":
      return parseSale(headers, cells);
    case "CLIENT":
      return parseClient(headers, cells);
    case "ISM_CHECK":
      return parseIsmCheck(headers, cells);
    case "SU_VISIT_TIME":
      return parseVisitTime(headers, cells);
    // Read as a whole sheet (its days are columns): see parseRouteSheet.
    case "ROUTE":
    case "AUDIT":
      return null;
    default:
      return parseRussianRow(format, headers, cells);
  }
}

const getter = (headers: string[], cells: Cell[]) => (name: string) => {
  const index = headers.indexOf(name);
  return index < 0 ? null : (cells[index] ?? null);
};

// The question columns after «Шаблон»: the answers given, and the questions left blank.
function questionnaire(headers: string[], cells: Cell[]) {
  const columns = between(headers, "Шаблон").map((c) => ({
    q: c.name,
    a: str(cells[c.index] ?? null),
  }));
  return {
    answers: columns.filter((c): c is { q: string; a: string } => c.a !== null),
    unanswered: columns.filter((c) => c.a === null).map((c) => c.q),
  };
}

const splitList = (text: string | null, separator = ";") =>
  text
    ? text
        .split(separator)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const MONTH = /^\d{4}-\d{2}$/;

// The bot's English exports: Market Visit, OOS check and OOS orders. The store is the Client ID,
// the region goes where the Russian exports have the city; fields they lack are empty.
function parseEnglishRow(
  format: "VISIT_EN" | "OOS_EN" | "ORDER_EN",
  headers: string[],
  cells: Cell[],
): ParsedRow | null {
  const get = getter(headers, cells);
  const columns = {
    VISIT_EN: ["ID visit", "Date of start"],
    OOS_EN: ["ID Check", "Date of check"],
    ORDER_EN: ["Order Number", "Date of creation"],
  } as const;
  const [idColumn, dateColumn] = columns[format];
  const id = str(get(idColumn));
  const at = parseDateTime(get(dateColumn));
  const storeCode = str(get("Client ID"));
  if (!id || !at || !storeCode) return null;
  const month = str(get("Month"));
  const base: Omit<Base, "person"> = {
    id,
    storeCode,
    storeName: str(get("Client")) ?? storeCode,
    city: str(get("Region")),
    channel: null,
    at,
    day: at.slice(0, 10),
    month: month && MONTH.test(month) ? month : at.slice(0, 7),
  };

  if (format === "OOS_EN") {
    const skus: Record<string, OosStatus> = {};
    for (const c of between(headers, "Delivery status")) {
      const status = OOS_STATUS[String(cells[c.index] ?? "")];
      if (status) skus[c.name] = status;
    }
    return {
      kind: "OOS",
      record: {
        ...base,
        person: str(get("Employee who completed the OOS")),
        missing: num(get("OOS issue")) ?? 0,
        low: num(get("Not enough issue")) ?? 0,
        orderCreated: yes(get("Order Created")),
        orderNo: str(get("Created Order Number")),
        delivery: str(get("Delivery status")),
        skus,
      },
    };
  }
  if (format === "ORDER_EN") {
    const skus: Record<string, number> = {};
    for (const c of between(headers, "Amount (UZS)")) {
      const qty = num(cells[c.index] ?? null);
      if (qty) skus[c.name] = qty;
    }
    return {
      kind: "ORDER",
      record: {
        ...base,
        person: str(get("Created by")),
        // The Russian export's «Статус заказа» is where the delivery stands; here that is
        // «Delivery Status» («Order Status» only says it was sent).
        status: str(get("Delivery Status")) ?? str(get("Order Status")),
        express: false,
        payment: null,
        sourceCheck: str(get("ID check base")),
        storeAnswer: null,
        storeAnswerAt: null,
        agent: null,
        agentAnswer: null,
        deliveredAt: null,
        outcome: null,
        daysToDeliver: null,
        positions: num(get("Order assortment count")) ?? 0,
        adjusted: false,
        packs: num(get("Total order (packs)")) ?? 0,
        sum: num(get("Amount (UZS)")) ?? 0,
        skus,
      },
    };
  }
  const photos = ["Фото 1", "Фото 2", "Фото 3", "Фото 4", "Фото 5"].filter((n) => get(n)).length;
  return {
    kind: "VISIT",
    record: {
      ...base,
      person:
        str(get("Employee who completed the questionnaire")) ??
        str(get("Employee who received task")),
      template: str(get("Шаблон")),
      status: str(get("Status")),
      percent: num(get("Completion Rate of questions")),
      creator: str(get("Employee who received task")),
      doneAt: parseDateTime(get("Date of completion")),
      taskStatus: str(get("Assigned task status")),
      problems: num(get("Problematic Answers")) ?? 0,
      problemList: splitList(str(get("Frequent Problematic Questions"))),
      photos,
      ...questionnaire(headers, cells),
    },
  };
}

// Smart Up's visit detail: a planned visit has a plan date; a made one a fact date, a visit ID
// and its times. A plan not made yet gets the ID plan|<employee>|<client>|<plan day>.
function parseSmartUpVisit(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const storeCode = str(get("Client ID"));
  const person = personCode(str(get("Employee")));
  const planDay = parseDateTime(get("Visit Plan Date"))?.slice(0, 10) ?? null;
  const factDay = parseDateTime(get("Fact Visit Date"))?.slice(0, 10) ?? null;
  const day = factDay ?? planDay;
  if (!storeCode || !person || !day) return null;
  const start = factDay ? parseTime(get("Start of visit time")) : null;
  return {
    kind: "SU_VISIT",
    record: {
      id: str(get("Visit ID")) ?? `plan|${person}|${storeCode}|${planDay}`,
      storeCode,
      storeName: str(get("Client")) ?? storeCode,
      city: str(get("Working Zone")),
      channel: null,
      at: `${day}T${start ?? "00:00"}`,
      day,
      month: day.slice(0, 7),
      person,
      planned: planDay !== null,
      planDay,
      factDay,
      start,
      finish: factDay ? parseTime(get("Finish the visit time")) : null,
      backwall: str(get("Installed Backwall type")),
      comment: str(get("Visit Comment")),
      organization: str(get("Organization")),
    },
  };
}

// Smart Up's totals: only the TSM's name, zone and organization are kept (the numbers are
// counted again from the detail). The «Итого» row is not a person.
function parseSmartUpPerson(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const code = personCode(str(get("Employee")));
  if (!code || /^(итого|total)$/i.test(code)) return null;
  return {
    kind: "SU_PERSON",
    record: {
      id: code,
      storeCode: "",
      storeName: "",
      city: null,
      channel: null,
      at: "",
      day: "",
      month: "",
      person: code,
      name: str(get("Name of Employee")),
      zone: str(get("Working Zone")),
      organization: str(get("Organization")),
    },
  };
}

// The CRM's employee info: one row per position. A row without a title is not a position.
function parsePosition(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const title = str(get("Название"));
  if (!title) return null;
  // «ИД» is the user's: one person can hold two positions (the file of 01.12.2026 has a BUM and a
  // BDM under one ИД), so the position is the ИД and the title — by the ИД alone the second row
  // replaced the first.
  const id = str(get("ИД"));
  return {
    kind: "SU_POSITION",
    record: {
      id: id ? `${id}|${title}` : `title|${title}`,
      storeCode: "",
      storeName: "",
      city: null,
      channel: null,
      at: "",
      day: "",
      month: "",
      person: null,
      title,
      user: str(get("Пользователь")),
      zones: splitList(str(get("Рабочие зоны")), ","),
      roles: splitList(str(get("Роли")), ","),
      manager: str(get("Руководитель")),
      created: parseDateTime(get("Дата создания")),
      status: str(get("Статус")),
    },
  };
}

// The CRM's sales report: the store (client ID), the delivery day, the SKU and the blocks sold.
// The ID is the store, the day and the SKU (rows repeating it are summed when saved).
function parseSale(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const storeCode = str(get("ИД клиента"));
  const day = parseDateTime(get("Дата доставки"))?.slice(0, 10) ?? null;
  const sku = str(get("ТМЦ"));
  const blocks = num(get("Количество продажи"));
  if (!storeCode || !day || !sku || blocks === null) return null;
  // «ХЮ:(TSM;DR) Основной канал / POS channel»: the prefix may change.
  const channel = headers.find((h) => /channel/i.test(h));
  // «ХЮ:Responsible TSM»; a store nobody is responsible for has «Другие».
  const tsmColumn = headers.find((h) => /responsible tsm/i.test(h));
  const tsm = tsmColumn ? str(get(tsmColumn)) : null;
  // «Сумма без скидки/наценки».
  const sumColumn = headers.find((h) => /^сумма/i.test(h));
  return {
    kind: "SALE",
    record: {
      id: `${storeCode}|${day}|${skuKey(sku)}`,
      storeCode,
      storeName: str(get("Клиент")) ?? storeCode,
      city: str(get("Организация")),
      channel: channel ? str(get(channel)) : null,
      at: `${day}T00:00`,
      day,
      month: day.slice(0, 7),
      person: null,
      sku,
      blocks,
      staff: str(get("Штат")),
      tsm: tsm && !NO_TSM.test(tsm) ? tsm : null,
      sum: (sumColumn ? num(get(sumColumn)) : null) ?? 0,
    },
  };
}
const NO_TSM = /^(другие|others?)$/i;

// A product name compared without case and repeated spaces («Esse Change 1» = «ESSE  Change 1»):
// the sales report and the bot's order columns write some names differently.
export const skuKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

// The lines of a stored sale: a store's day gives one per SKU; a row stored before 23.11.2026 is
// a line already.
export function saleLines(record: SaleRecord | SaleDayRecord): SaleRecord[] {
  if (!("skus" in record)) return [record];
  const { skus, ...base } = record;
  // A line is what the cross-check with orders works on: the day's own totals and who sold are
  // not a line's.
  delete base.blocks;
  delete base.sum;
  delete base.staff;
  delete base.tsm;
  return Object.entries(skus).map(([sku, blocks]) => ({
    ...base,
    id: `${record.id}|${skuKey(sku)}`,
    sku,
    blocks,
  }));
}

// Gathers sales into store-days, summing the lines of the same store, day and SKU. Takes rows of
// the report and store-days alike; `lines` is how many store-day-SKU lines came out of them.
export function collectSales() {
  const days = new Map<string, SaleDayRecord>();
  // Every text is kept once, as a copy of its own: a store's name comes with each of its rows,
  // and a string cut out of a big file's text would keep that whole piece of the file in memory.
  const pool = new Map<string, string>();
  const once = (text: string) => {
    let kept = pool.get(text);
    if (kept === undefined) {
      kept = Buffer.from(text).toString();
      pool.set(kept, kept);
    }
    return kept;
  };
  // A product is written one way in all the days: the way it was first seen.
  const names = new Map<string, string>();
  let lines = 0;
  // Who sold and whose store it is, with what is already there (a text kept once, or nothing).
  type Zone = { staff?: string | null; tsm?: string | null };
  const zoned = (day: SaleDayRecord, from: Zone) => {
    if (from.staff && !day.staff) day.staff = once(from.staff);
    if (from.tsm && !day.tsm) day.tsm = once(from.tsm);
  };
  const add = (base: Base & Zone, sku: string, blocks: number) => {
    const id = `${base.storeCode}|${base.day}`;
    let day = days.get(id);
    if (!day) {
      day = {
        id,
        storeCode: once(base.storeCode),
        storeName: once(base.storeName),
        city: base.city === null ? null : once(base.city),
        channel: base.channel === null ? null : once(base.channel),
        at: once(`${base.day}T00:00`),
        day: once(base.day),
        month: once(base.month),
        person: null,
        skus: {},
        staff: null,
        tsm: null,
        blocks: 0,
        sum: 0,
      };
      days.set(id, day);
    }
    zoned(day, base);
    day.blocks = (day.blocks ?? 0) + blocks;
    const key = skuKey(sku);
    let name = names.get(key);
    if (name === undefined) names.set(key, (name = once(sku)));
    if (!Object.hasOwn(day.skus, name)) lines++;
    day.skus[name] = (day.skus[name] ?? 0) + blocks;
  };
  return {
    add(record: SaleRecord | SaleDayRecord) {
      if ("skus" in record)
        for (const [sku, blocks] of Object.entries(record.skus)) add(record, sku, blocks);
      else add(record, record.sku, record.blocks);
      // The money once for what was added: a line's own, or a whole day's.
      const day = days.get(`${record.storeCode}|${record.day}`);
      if (day) day.sum = (day.sum ?? 0) + (record.sum ?? 0);
    },
    days: () => [...days.values()],
    get lines() {
      return lines;
    },
  };
}

// The day of a row of the visit-time report, or null: a row without a real «Дата визита» (the
// «ИТОГО» line under the table) is not a visit — and not a row to count as skipped either.
const visitTimeDay = (headers: string[], cells: Cell[]) =>
  parseDateTime(cells[headers.indexOf("Дата визита")] ?? null)?.slice(0, 10) ?? null;

// «Конструктор отчётов»: a made visit with its start and end («02.11.2026 10:15:42», Tashkent).
// The day is «Дата визита»; the times are kept only when the start is written on that same day.
// An end on a later date (the visit was closed after midnight) is the end of the day.
function parseVisitTime(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const id = str(get("Визит (ИД)"));
  const storeCode = str(get("ИД клиента"));
  const staff = personCode(str(get("Штат")));
  const day = visitTimeDay(headers, cells);
  if (!id || !storeCode || !staff || !day) return null;
  const began = parseDateTime(get("Начало визита"));
  const ended = parseDateTime(get("Конец визита"));
  const start = began !== null && began.slice(0, 10) === day ? began.slice(11, 16) : null;
  const finish =
    start === null || ended === null || ended.slice(0, 10) < day
      ? null
      : ended.slice(0, 10) > day
        ? "23:59"
        : ended.slice(11, 16);
  return {
    kind: "SU_VISIT_TIME",
    record: {
      id,
      storeCode,
      storeName: str(get("Клиент")) ?? storeCode,
      city: str(get("Организация")),
      channel: null,
      at: `${day}T${start ?? "00:00"}`,
      day,
      month: day.slice(0, 7),
      person: staff,
      staff,
      zone: personCode(str(get("Рабочая зона"))),
      // Without an end there is no window to check against: the time is not known.
      start: finish === null ? null : start,
      finish,
      sum: num(get("Реализовано")) ?? 0,
    },
  };
}

// A visit's times as stored inside a person's day, and the mark of a visit without them.
const NO_TIME = "?";
export type VisitSpan = [start: string, finish: string];

// The visits to a client on a stored day: how many there were, and the times of those that
// have them, the earliest first.
export function visitSpans(text: string | undefined): { visits: number; spans: VisitSpan[] } {
  if (!text) return { visits: 0, spans: [] };
  const parts = text.split(",");
  const spans = parts
    .filter((part) => part !== NO_TIME)
    .map((part) => part.split("-") as VisitSpan)
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  return { visits: parts.length, spans };
}

// Gathers the visits of the report into people's days. Takes rows of the report and stored
// days alike. A visit ID repeated among the rows is one visit; a test store's visits are left
// out and counted (`test`): a stored day has no store names to tell them by later.
export function collectVisitTimes() {
  const days = new Map<string, VisitTimeDayRecord>();
  // Texts are kept once and as copies of their own, as in collectSales: a string cut out of a
  // big file's text would keep that whole piece of the file in memory.
  const pool = new Map<string, string>();
  const copy = (text: string) => Buffer.from(text).toString();
  const once = (text: string) => {
    let kept = pool.get(text);
    if (kept === undefined) pool.set((kept = copy(text)), kept);
    return kept;
  };
  const seen = new Set<string>();
  let visits = 0;
  let test = 0;
  const dayOf = (from: Base & { staff: string }) => {
    const id = `${titleKey(from.staff)}|${from.day}`;
    let day = days.get(id);
    if (!day) {
      day = {
        id: copy(id),
        storeCode: "",
        storeName: "",
        city: from.city === null ? null : once(from.city),
        channel: null,
        at: once(`${from.day}T00:00`),
        day: once(from.day),
        month: once(from.month),
        person: once(from.staff),
        staff: once(from.staff),
        zones: [],
        visits: {},
        count: 0,
        timed: 0,
        sum: 0,
      };
      days.set(day.id, day);
    }
    return day;
  };
  const put = (day: VisitTimeDayRecord, client: string, times: string, count: number) => {
    const key = once(client);
    const was = day.visits[key];
    day.visits[key] = copy(was ? `${was},${times}` : times);
    day.count += count;
    visits += count;
  };
  const zoned = (day: VisitTimeDayRecord, zone: string | null) => {
    if (zone && !day.zones.includes(zone)) day.zones.push(once(zone));
  };
  return {
    add(record: VisitTimeRecord | VisitTimeDayRecord) {
      if ("visits" in record) {
        const day = dayOf(record);
        for (const zone of record.zones) zoned(day, zone);
        for (const [client, times] of Object.entries(record.visits))
          put(day, client, times, times.split(",").length);
        day.timed += record.timed;
        day.sum += record.sum;
        return;
      }
      if (seen.has(record.id)) return;
      seen.add(copy(record.id));
      if (isTestStore(record.storeName, record.storeCode)) {
        test++;
        return;
      }
      const day = dayOf(record);
      zoned(day, record.zone);
      const timed = record.start !== null && record.finish !== null;
      put(day, record.storeCode, timed ? `${record.start}-${record.finish}` : NO_TIME, 1);
      if (timed) day.timed += 1;
      day.sum += record.sum;
    },
    days: () => [...days.values()],
    // The visits gathered (a person's day stands for several) and the test stores' left out.
    get visits() {
      return visits;
    },
    get test() {
      return test;
    },
  };
}

const PHOTO_COLUMNS = ["Фото 1", "Фото 2", "Фото 3", "Фото 4", "Фото 5"];
// The questionnaire a BDM fills in on a visit with (or after) a TSM: «BDM Audit Опросник 11.2026».
const AUDIT_TEMPLATE = /audit|аудит/i;

// Smart Up's client base. Coordinates are "lat,lng" (sometimes with a third number after them).
function parseClient(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const id = str(get("ИД"));
  const name = str(get("Название"));
  if (!id || !name) return null;
  const [lat, lng] = String(get("GPS координаты") ?? "")
    .split(",")
    .map((part) => Number(part.trim()));
  const onEarth =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat!) <= 90 &&
    Math.abs(lng!) <= 180 &&
    (lat !== 0 || lng !== 0);
  const channel = str(get("(TSM;DR) Основной канал / POS channel"));
  return {
    kind: "CLIENT",
    record: {
      id,
      storeCode: id,
      storeName: name,
      city: str(get("Регион")),
      channel: channel && /не указан|not specified/i.test(channel) ? null : channel,
      at: "",
      day: "",
      month: "",
      person: personCode(str(get("Responsible TSM"))),
      organizations: splitList(str(get("Организации")), ","),
      gps: onEarth ? { lat: lat!, lng: lng! } : null,
      grade: str(get("KT&G Grade NEW")),
      keyVisual: str(get("(TSM) Коммуникация / Key Visual")),
      promotion: str(get("Promotion / промоакция")),
      contractSum: num(get("Сумма контракта / Contract budget")),
      equipment: str(get("Тип оборудования 1 |Backwall / POG")),
      bdm: str(get("BDM KTNG")),
      dr: personCode(str(get("Responsible DR"))),
      status: str(get("Статус")),
    },
  };
}

// The bot's ISM checklists (LEGO, Backwall, POG): the questions come after «Шаблон».
function parseIsmCheck(headers: string[], cells: Cell[]): ParsedRow | null {
  const get = getter(headers, cells);
  const id = str(get("ID чек-листа"));
  const at = parseDateTime(get("Дата заполнения"));
  const storeCode = str(get("Код точки"));
  if (!id || !at || !storeCode) return null;
  const channel = str(get("Канал"));
  const roi = str(get("ROI-статус"));
  return {
    kind: "ISM_CHECK",
    record: {
      id,
      storeCode,
      storeName: str(get("Магазин")) ?? storeCode,
      city: str(get("Город")),
      channel: channel === "Не указан канал" ? null : channel,
      at,
      day: at.slice(0, 10),
      month: str(get("Месяц")) ?? at.slice(0, 7),
      person: str(get("Заполнил")),
      template: str(get("Шаблон")),
      percent: num(get("Выполнение, %")),
      roi: roi === "positive" || roi === "negative" ? roi : null,
      recommended: str(get("Рекомендованный статус оплаты")),
      requestNo: str(get("Номер заявки на оплату")),
      tsmDecision: str(get("Статус оплаты (TSM)")),
      payPercent: num(get("Процент оплаты")),
      contractSum: num(get("Сумма по контракту")),
      toPay: num(get("Сумма к оплате")),
      comment: str(get("Комментарий чек-листа")),
      photos: PHOTO_COLUMNS.filter((n) => get(n)).length,
      checks: between(headers, "Шаблон")
        .map((c) => ({ q: c.name, a: cells[c.index] ?? null }))
        .filter((c) => c.a === "Да" || c.a === "Нет")
        .map((c) => ({ q: c.q, ok: c.a === "Да" })),
    },
  };
}

const WEEKDAY = /^(пн|вт|ср|чт|пт|сб|вс)$/i;
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

// 0 = Sunday, as Date has it.
const WEEKDAY_NUMBER: Record<string, number> = { вс: 0, пн: 1, вт: 2, ср: 3, чт: 4, пт: 5, сб: 6 };

// The month of a route analysis. The sheet has only days of the month (2, 3, 4…) with a weekday
// over each, and the weekdays say which month it is: the latest one, up to a year back from the
// day the export was made, whose calendar has every day of the sheet on its weekday (this month
// only when the sheet does not go past that day). So a month that ended can be exported again
// on any later day — October's sheet in December is October's. A sheet whose weekdays match no
// month, or one read without them: the export is made for the month so far, so the month is the
// one of the day it was made — or the month before, when the sheet goes on to a later day than
// that (November's sheet exported on 1.12).
export function routeMonth(
  lastDay: number,
  madeAt: Date,
  days: { day: number; weekday: number }[] = [],
): string {
  const local = new Date(madeAt.getTime() + TASHKENT_OFFSET_MS);
  let year = local.getUTCFullYear();
  let month = local.getUTCMonth() + 1;
  if (days.length) {
    for (let back = 0; back < 12; back++) {
      if (back === 0 && lastDay > local.getUTCDate()) continue;
      const first = new Date(Date.UTC(year, month - 1 - back, 1));
      const fits = days.every(({ day, weekday }) => {
        const date = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day));
        return date.getUTCMonth() === first.getUTCMonth() && date.getUTCDay() === weekday;
      });
      if (fits) return first.toISOString().slice(0, 7);
    }
  }
  if (lastDay > local.getUTCDate()) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

// Smart Up's «Анализ маршрута»: a legend, then a two-row header (weekdays over days of the month)
// and one row per client of a working zone, with a code under each day. `madeAt`: when the export
// was made (the workbook's own date, else the date in the file name, else now).
function parseRouteSheet(
  rowCount: number,
  cellsOf: (r: number) => Cell[],
  headerRow: number,
  madeAt: Date,
): Omit<ParsedSheet, "kind"> {
  const headers = cellsOf(headerRow).map((v) => String(v ?? "").trim());
  const under = cellsOf(headerRow + 1);
  const dayColumns = headers
    .map((name, index) => ({ index, day: Number(under[index]) }))
    .filter(
      (c) =>
        WEEKDAY.test(headers[c.index]!) && Number.isInteger(c.day) && c.day >= 1 && c.day <= 31,
    );
  const column = (name: string) => headers.indexOf(name);
  const [zoneAt, staffAt, clientAt, nameAt, orgAt] = [
    column("Рабочая зона"),
    column("Штат"),
    column("ИД клиента"),
    column("Клиент"),
    column("Организация"),
  ];
  if (!dayColumns.length || zoneAt < 0 || clientAt < 0) return { rows: [], skipped: 0 };
  const lastDay = Math.max(...dayColumns.map((c) => c.day));
  const month = routeMonth(
    lastDay,
    madeAt,
    dayColumns.map((c) => ({
      day: c.day,
      weekday: WEEKDAY_NUMBER[headers[c.index]!.toLowerCase()]!,
    })),
  );
  const day = `${month}-${String(lastDay).padStart(2, "0")}`;
  const rows: ParsedRow[] = [];
  let skipped = 0;
  let samples = 0;
  for (let r = headerRow + 2; r <= rowCount; r++) {
    const cells = cellsOf(r);
    if (cells.every((c) => c === null)) continue;
    if (isSample(cells)) {
      samples++;
      continue;
    }
    const zone = personCode(str(cells[zoneAt] ?? null));
    const staff = (staffAt < 0 ? null : personCode(str(cells[staffAt] ?? null))) ?? zone;
    const client = str(cells[clientAt] ?? null);
    // The totals under the table («Итоговое количество визитов в день») are not clients.
    if (!client || !/^\d+$/.test(client)) continue;
    if (!zone || !staff) {
      skipped++;
      continue;
    }
    const days: Record<string, RouteCode> = {};
    for (const c of dayColumns) {
      const code = String(cells[c.index] ?? "").trim() as RouteCode;
      if (ROUTE_CODES.includes(code)) days[String(c.day).padStart(2, "0")] = code;
    }
    rows.push({
      kind: "ROUTE",
      record: {
        // A zone's client has a row per visitor: its own person and each manager who came.
        id: `${month}|${zone}|${staff}|${client}`,
        storeCode: client,
        storeName: str(cells[nameAt] ?? null) ?? client,
        city: orgAt < 0 ? null : str(cells[orgAt] ?? null),
        channel: null,
        at: "",
        day,
        month,
        person: staff,
        staff,
        zone,
        lead: !isOwnRoute(zone, staff),
        days,
      },
    });
  }
  return { rows, skipped, ...sampleCount(samples) };
}

// The bot's Russian exports.
function parseRussianRow(kind: RuKind, headers: string[], cells: Cell[]): ParsedRow | null {
  const get = (name: string): Cell => {
    const index = headers.indexOf(name);
    return index < 0 ? null : (cells[index] ?? null);
  };
  const id = str(get(ID_COLUMN[kind]));
  const at = parseDateTime(get(DATE_COLUMN[kind]));
  const storeCode = str(get("Код точки"));
  if (!id || !at || !storeCode) return null;
  const channel = str(get("Канал"));
  const base: Omit<Base, "person"> = {
    id,
    storeCode,
    storeName: str(get("Магазин")) ?? storeCode,
    city: str(get("Город")),
    channel: channel === "Не указан канал" ? null : channel,
    at,
    day: at.slice(0, 10),
    month: str(get("Месяц")) ?? at.slice(0, 7),
  };
  const at2 = (name: string) => parseDateTime(get(name));

  if (kind === "OOS") {
    const skus: Record<string, OosStatus> = {};
    for (const c of between(headers, "Статус доставки", "Позиции вне колонок, шт.")) {
      const status = OOS_STATUS[String(cells[c.index] ?? "")];
      if (status) skus[c.name] = status;
    }
    return {
      kind,
      record: {
        ...base,
        person: str(get("Проверил")),
        missing: num(get("Нет в наличии, поз.")) ?? 0,
        low: num(get("Недостаточно, поз.")) ?? 0,
        orderCreated: yes(get("Заказ создан")),
        orderNo: str(get("Номер заказа")),
        delivery: str(get("Статус доставки")),
        skus,
      },
    };
  }
  if (kind === "ORDER") {
    const skus: Record<string, number> = {};
    for (const c of between(headers, "Сумма", "Позиции вне колонок, шт.")) {
      const qty = num(cells[c.index] ?? null);
      if (qty) skus[c.name] = qty;
    }
    return {
      kind,
      record: {
        ...base,
        person: str(get("Создал")),
        // The export of 11.2026 says where the delivery stands in «Статус доставки» («Статус
        // заказа» only says it was sent); the older one in «Статус заказа».
        status: str(get("Статус доставки")) ?? str(get("Статус заказа")),
        express: get("Тип заказа") === "Экспресс",
        payment: str(get("Тип оплаты")),
        sourceCheck: str(get("ID заказа-источника (OOS)")) ?? str(get("ID проверки-источника")),
        storeAnswer: str(get("Ответ магазина")),
        storeAnswerAt: at2("Дата ответа магазина"),
        agent: str(get("Агент")),
        agentAnswer: str(get("Ответ агента")),
        deliveredAt: at2("Доставлено"),
        outcome: str(get("Итог доставки")),
        daysToDeliver: num(get("Дней до доставки")),
        positions: num(get("Позиций в заказе")) ?? 0,
        adjusted: yes(get("Скорректирован магазином")),
        packs: num(get("Количество всего, пач.")) ?? num(get("Заказано всего, пач.")) ?? 0,
        sum: num(get("Сумма")) ?? 0,
        skus,
      },
    };
  }
  if (kind === "PAYMENT") {
    const checks = between(headers, "Дней до оплаты")
      .map((c) => ({ q: c.name, a: cells[c.index] ?? null }))
      .filter((c) => c.a === "Да" || c.a === "Нет")
      .map((c) => ({ q: c.q, ok: c.a === "Да" }));
    const roi = str(get("ROI-статус"));
    return {
      kind,
      record: {
        ...base,
        person: str(get("TSM")),
        checklist: num(get("Выполнение чек-листа, %")),
        roi: roi === "positive" || roi === "negative" ? roi : null,
        tsmDecision: str(get("Статус оплаты (TSM)")),
        contractSum: num(get("Сумма по контракту")) ?? 0,
        toPay: num(get("Сумма к оплате")),
        bdmDecision: str(get("Решение BDM")),
        bdm: str(get("BDM")),
        bdmAt: at2("Дата решения BDM"),
        bumDecision: str(get("Решение BUM")),
        bum: str(get("BUM")),
        bumAt: at2("Дата решения BUM"),
        paid: str(get("Факт оплаты")),
        checks,
      },
    };
  }
  const photos = PHOTO_COLUMNS.filter((n) => get(n)).length;
  const template = str(get("Шаблон"));
  return {
    // A BDM's audit of a TSM is not a TSM's Market Visit.
    kind: template && AUDIT_TEMPLATE.test(template) ? "AUDIT" : kind,
    record: {
      ...base,
      person: str(get("Исполнитель")) ?? str(get("Создатель")),
      template,
      status: str(get("Статус проверки")),
      percent: num(get("Выполнение, %")),
      creator: str(get("Создатель")),
      doneAt: at2("Дата выполнения"),
      taskStatus: str(get("Статус задачи")),
      problems: num(get("Проблемных вопросов")) ?? 0,
      problemList: splitList(str(get("Проблемные вопросы"))),
      photos,
      ...questionnaire(headers, cells),
    },
  };
}

export type ParsedSheet = {
  kind: ConnectKind;
  rows: ParsedRow[];
  skipped: number;
  // The rows left out as samples (see SAMPLE_MARK); not there when the sheet has none.
  samples?: number;
  // The rows of test stores left out while reading (the visit times are stored without the
  // stores' names); the other kinds keep such rows and leave them out of the numbers.
  test?: number;
};
const sampleCount = (samples: number | undefined) => (samples ? { samples } : {});
const testCount = (test: number | undefined) => (test ? { test } : {});

// "…23.11.2026 18_01_45.xlsx" → that day (noon in Tashkent), for an export that names its date.
function dateInName(name: string | undefined): Date | null {
  const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(name ?? "");
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 7));
  return Number.isNaN(date.getTime()) ? null : date;
}

// The header is looked for in the first rows of a sheet.
const HEADER_ROWS = 15;
const headerOf = (cells: Cell[]) => cells.map((v) => String(v ?? "").trim());

// The export that row `row` of a sheet is the header of. Only Smart Up's own reports start below
// row 1: the route analysis (under its legend) and the reports of «Конструктор отчётов» — sales
// and visit times (under the lines of the filters they were made with, when it writes them).
const BELOW_ROW_ONE: SheetFormat[] = ["ROUTE", "SALE", "SU_VISIT_TIME"];
function formatAt(row: number, cells: Cell[]): SheetFormat | null {
  const format = detectFormat(headerOf(cells));
  return row > 1 && format && !BELOW_ROW_ONE.includes(format) ? null : format;
}

// A totals row («Итого») is not data.
const isTotals = (cells: Cell[]) =>
  cells.some((c) => typeof c === "string" && /^(итого|total)$/i.test(c));

// The kind a sample row stands for, without reading it: a visits sheet has the TSMs' Market Visits
// and the BDMs' audits, told apart by the template.
function sampleKind(format: SheetFormat, headers: string[], cells: Cell[]): ConnectKind {
  const template = format === "VISIT" ? cells[headers.indexOf("Шаблон")] : null;
  return typeof template === "string" && AUDIT_TEMPLATE.test(template) ? "AUDIT" : KIND_OF[format];
}

// The rows of a sales sheet as store-days (the same store, day and SKU summed).
function saleDays(rows: ParsedRow[]): ParsedRow[] {
  const sales = collectSales();
  for (const row of rows) if (row.kind === "SALE") sales.add(row.record);
  return sales.days().map((record) => ({ kind: "SALE", record }));
}

// The rows of a visit-time sheet as people's days, and the test stores' rows left out.
function visitTimeDays(rows: ParsedRow[]): { rows: ParsedRow[]; test: number } {
  const visits = collectVisitTimes();
  for (const row of rows) if (row.kind === "SU_VISIT_TIME") visits.add(row.record);
  return {
    rows: visits.days().map((record) => ({ kind: "SU_VISIT_TIME", record })),
    test: visits.test,
  };
}

// Is a merged range («A1:D1») harmless to read without merging: it lies in one row, not below the
// header. exceljs gives every cell of a range the range's value, the light reader only the first.
function mergeAbove(range: string, headerRow: number) {
  const rows = [...range.matchAll(/\d+/g)].map((m) => Number(m[0]));
  return rows.every((r) => r === rows[0] && r <= headerRow);
}

// A sales sheet read row by row, straight into store-days. Throws where it could read the sheet
// differently from exceljs (the caller then reads the workbook with exceljs).
async function parseSalesSheet(sheet: LightSheet): Promise<ParsedSheet> {
  const sales = collectSales();
  let headers: string[] | null = null;
  let headerRow = 0;
  let dateAt = -1;
  let skipped = 0;
  let samples = 0;
  const merges = await sheet.rows((raw, row) => {
    if (!headers) {
      const cells = raw.map(cellValue);
      if (formatAt(row, cells) !== "SALE") return;
      headers = headerOf(cells);
      headerRow = row;
      dateAt = headers.indexOf("Дата доставки");
      return;
    }
    // The table is as wide as its header.
    const cells = headers.map((_, i) => cellValue(raw[i] ?? null));
    if (cells.every((c) => c === null) || isTotals(cells)) return;
    if (row === headerRow + 1 && headerOf(cells).join("|") === headers.join("|")) return;
    if (isSample(cells)) {
      samples++;
      return;
    }
    // Smart Up writes the day as text («05.09.2026»). A real date cell is a number with a date
    // format, and formats are not read here.
    const date = raw[dateAt] ?? null;
    if (date !== null && typeof date !== "string") throw new Error("sales: a date cell");
    const sale = parseRow("SALE", headers, cells);
    if (sale?.kind === "SALE") sales.add(sale.record);
    else skipped++;
  });
  if (!merges.every((range) => mergeAbove(range, headerRow))) throw new Error("sales: merged");
  return {
    kind: "SALE",
    rows: sales.days().map((record) => ({ kind: "SALE", record })),
    skipped,
    ...sampleCount(samples),
  };
}

// A visit-time sheet read row by row, straight into people's days. Throws where it could read
// the sheet differently from exceljs, as the sales sheet does.
async function parseVisitTimeSheet(sheet: LightSheet): Promise<ParsedSheet> {
  const visits = collectVisitTimes();
  let headers: string[] | null = null;
  let headerRow = 0;
  let dateColumns: number[] = [];
  let skipped = 0;
  let samples = 0;
  const merges = await sheet.rows((raw, row) => {
    if (!headers) {
      const cells = raw.map(cellValue);
      if (formatAt(row, cells) !== "SU_VISIT_TIME") return;
      const found = headerOf(cells);
      headers = found;
      headerRow = row;
      dateColumns = ["Дата визита", "Начало визита", "Конец визита"]
        .map((name) => found.indexOf(name))
        .filter((at) => at >= 0);
      return;
    }
    const cells = headers.map((_, i) => cellValue(raw[i] ?? null));
    if (cells.every((c) => c === null) || isTotals(cells)) return;
    if (row === headerRow + 1 && headerOf(cells).join("|") === headers.join("|")) return;
    if (isSample(cells)) {
      samples++;
      return;
    }
    // Smart Up writes the day and the times as text; a real date cell is a number with a date
    // format, and formats are not read here.
    for (const at of dateColumns) {
      const date = raw[at] ?? null;
      if (date !== null && typeof date !== "string") throw new Error("visit times: a date cell");
    }
    if (!visitTimeDay(headers, cells)) return;
    const visit = parseRow("SU_VISIT_TIME", headers, cells);
    if (visit?.kind === "SU_VISIT_TIME") visits.add(visit.record);
    else skipped++;
  });
  if (!merges.every((range) => mergeAbove(range, headerRow)))
    throw new Error("visit times: merged");
  return {
    kind: "SU_VISIT_TIME",
    rows: visits.days().map((record) => ({ kind: "SU_VISIT_TIME", record })),
    skipped,
    ...sampleCount(samples),
    ...testCount(visits.test),
  };
}

// Smart Up's sales report of three months is 388 000 rows in 21 MB, and exceljs needs about 3 GB
// and half a minute to load it; its visit-time report of a month is 83 000 rows in a sheet of
// 61 MB of XML. So a workbook with nothing but those reports in it is read with the light
// reader. Null: not such a workbook — another export in it, or none of the two at all.
async function parseBigWorkbook(buffer: Buffer): Promise<ParsedSheet[] | null> {
  const big: { sheet: LightSheet; format: "SALE" | "SU_VISIT_TIME" }[] = [];
  for (const sheet of await openLightXlsx(buffer)) {
    // A look at the top of the sheet: the reading stops at the header.
    let format = null as SheetFormat | null;
    await sheet.rows((cells, row) => {
      if (row > HEADER_ROWS) return false;
      format = formatAt(row, cells.map(cellValue));
      if (format) return false;
    });
    if (format === "SALE" || format === "SU_VISIT_TIME") big.push({ sheet, format });
    else if (format) return null;
  }
  if (!big.length) return null;
  const sheets: ParsedSheet[] = [];
  for (const { sheet, format } of big)
    sheets.push(
      format === "SALE" ? await parseSalesSheet(sheet) : await parseVisitTimeSheet(sheet),
    );
  return sheets;
}

// All recognised sheets of a workbook; sheets of unknown shape are left out. A header row repeated
// in row 2 (Smart Up's totals have a two-row header) is not data. The header is row 1, except in
// Smart Up's route analysis (a legend comes first) and its sales report (filter lines come first).
// A sheet with rows of two kinds (Market Visits and BDM audits) gives a sheet per kind; a sales
// sheet gives store-days, not rows, and a visit-time sheet people's days. The rows of the samples
// workbook (SAMPLE_MARK) are left out and counted, in whichever sheet they are.
export async function parseWorkbook(
  buffer: Buffer,
  options: { name?: string; now?: Date } = {},
): Promise<ParsedSheet[]> {
  // Whatever the light reader cannot read exactly as exceljs would goes the usual way.
  const big = await parseBigWorkbook(buffer).catch(() => null);
  if (big) return big;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheets: ParsedSheet[] = [];
  for (const ws of book.worksheets) {
    let headerRow = 1;
    let format: SheetFormat | null = null;
    let width = 0;
    const cellsOf = (r: number) => {
      const row = ws.getRow(r);
      return Array.from({ length: width }, (_, i) => cellValue(row.getCell(i + 1).value));
    };
    for (; headerRow <= HEADER_ROWS && !format; headerRow++) {
      width = ws.getRow(headerRow).cellCount;
      format = formatAt(headerRow, cellsOf(headerRow));
    }
    if (!format) continue;
    headerRow -= 1;
    if (format === "ROUTE") {
      width = Math.max(width, ws.getRow(headerRow + 1).cellCount);
      const madeAt =
        (book.created instanceof Date && !Number.isNaN(book.created.getTime())
          ? book.created
          : null) ??
        dateInName(options.name) ??
        options.now ??
        new Date();
      sheets.push({ kind: "ROUTE", ...parseRouteSheet(ws.rowCount, cellsOf, headerRow, madeAt) });
      continue;
    }
    const headers = headerOf(cellsOf(headerRow));
    const second = headerOf(cellsOf(headerRow + 1));
    const first = headerRow + (second.join("|") === headers.join("|") ? 2 : 1);
    const byKind = new Map<ConnectKind, ParsedRow[]>();
    const samples = new Map<ConnectKind, number>();
    let skipped = 0;
    for (let r = first; r <= ws.rowCount; r++) {
      const cells = cellsOf(r);
      if (cells.every((c) => c === null)) continue;
      // A totals row is not a skipped row either.
      if (isTotals(cells)) continue;
      if (isSample(cells)) {
        const kind = sampleKind(format, headers, cells);
        samples.set(kind, (samples.get(kind) ?? 0) + 1);
        continue;
      }
      // (A row of the visit-time report without a real day is not a visit: nothing to skip.)
      if (format === "SU_VISIT_TIME" && !visitTimeDay(headers, cells)) continue;
      const row = parseRow(format, headers, cells);
      if (!row) {
        skipped++;
        continue;
      }
      // (A sales report has hundreds of thousands of rows: added to, never copied.)
      const rows = byKind.get(row.kind);
      if (rows) rows.push(row);
      else byKind.set(row.kind, [row]);
    }
    // A sheet of samples only is still a sheet of its kind, with no rows.
    for (const kind of samples.keys()) if (!byKind.has(kind)) byKind.set(kind, []);
    if (!byKind.size) byKind.set(KIND_OF[format], []);
    let counted = false;
    for (const [kind, rows] of byKind) {
      const visits = kind === "SU_VISIT_TIME" ? visitTimeDays(rows) : null;
      sheets.push({
        kind,
        rows: kind === "SALE" ? saleDays(rows) : (visits?.rows ?? rows),
        skipped: counted ? 0 : skipped,
        ...sampleCount(samples.get(kind)),
        ...testCount(visits?.test),
      });
      counted = true;
    }
  }
  return sheets;
}
