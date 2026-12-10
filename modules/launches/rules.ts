// «Запуски SKU»: every business rule of the section in one place — the columns of the Smart Up
// export, how a row's organisation and channel give its level of the chain, the promo
// mechanics, the brand families, the windows and thresholds. Nothing else in the module names
// a value of the data; the strings here are matched after `norm` (trimmed, lower case, single
// spaces), so a stray space or a capital letter in a new export does not change the result.

// The columns of Smart Up's «Конструктор отчётов по продажам», by the key the code uses. All
// sixteen must be in the header (row 1), in any order.
export const COLUMNS = {
  client: "Клиент",
  store: "ИД клиента",
  sku: "ТМЦ",
  org: "Организация",
  channel: "ХЮ:(TSM;DR) Основной канал / POS channel",
  grade: "ХЮ:KT&G Grade NEW",
  budget: "ХЮ:Сумма контракта / Contract budget",
  start: "ХЮ:Дата начала / Starting date",
  eq1: "ХЮ:Тип оборудования 1 |Backwall / POG",
  eq2: "ХЮ:Тип оборудования 2 / Backwall and POG 2",
  eq3: "ХЮ:Тип оборудования 3 / Backwall and POG 3",
  date: "Дата доставки",
  tsm: "ХЮ:Responsible TSM",
  dr: "ХЮ:Responsible DR",
  promo: "Название акции",
  qty: "Количество продажи",
} as const;
export type ColumnKey = keyof typeof COLUMNS;
export const COLUMN_KEYS = Object.keys(COLUMNS) as ColumnKey[];
// The text columns kept as dictionaries (everything but the date and the quantity).
export const TEXT_COLUMNS = COLUMN_KEYS.filter((k) => k !== "date" && k !== "qty") as Exclude<
  ColumnKey,
  "date" | "qty"
>[];
export type TextColumn = (typeof TEXT_COLUMNS)[number];

// «Другие» in a text column means «not given / other»: shown as «н/д», the row is kept.
export const NOT_GIVEN = "другие";

export const norm = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
export const isNotGiven = (value: string) => {
  const v = norm(value);
  return v === "" || v === NOT_GIVEN;
};

// The unit of «Количество продажи» is not confirmed by the customer yet: most likely packs
// (typical values 5/10/20/40). Shown as «пачек (уточняется)»; the volume can be shown in boxes
// of PACKS_PER_BOX packs.
export const UNIT = "pack";
export const PACKS_PER_BOX = 10;

// ---- Levels of the chain (spec §3) ----

// Who sold: KT&G itself (sell-in, a direct shipment) or a distributor's branch (sell-out).
export const SELL_IN_ORGS = ["KT&G Global Tas"];
export const isSellInOrg = (org: string) => SELL_IN_ORGS.some((o) => norm(o) === norm(org));

export const LEVELS = ["sellIn", "subDealer", "technical", "sellThrough"] as const;
export type Level = (typeof LEVELS)[number];

// The channel of the point (POS channel), grouped. Sell-out rows: retail groups, the sub-dealer
// (an intermediate link, not the final shelf) and the distributor (an internal operation of a
// branch). Sell-in rows: to the distributor, direct to key accounts (chains), to wholesale, or
// not marked.
export const CHANNEL_GROUPS = [
  "retail",
  "wholesale",
  "chain",
  "street",
  "cc",
  "sretail",
  "unspecified",
  "subDealer",
  "distributor",
] as const;
export type ChannelGroup = (typeof CHANNEL_GROUPS)[number];
// The groups a sell-through row may have (the sub-dealer and the distributor join them only with
// the setting «Суб-дилеры в рознице»).
export const RETAIL_GROUPS: ChannelGroup[] = [
  "retail",
  "wholesale",
  "chain",
  "street",
  "cc",
  "sretail",
  "unspecified",
];

// Matched in this order on the normalised channel; the first rule that fits wins. A value no
// rule knows counts as «канал не указан» and is listed on «Качество данных».
const CHANNEL_RULES: [ChannelGroup, RegExp][] = [
  ["subDealer", /sub-?dealer|суб\s*-?\s*дилер/],
  ["distributor", /distributor|дистрибьютор/],
  ["sretail", /^s-retail$/],
  ["cc", /^c&c\b/],
  ["chain", /local chain|сетев/],
  ["street", /street|уличн/],
  ["wholesale", /wholesale|оптов/],
  ["retail", /retail|розниц/],
  ["unspecified", /not specified|не указан|^другие$|^$/],
];

export function channelGroup(channel: string): { group: ChannelGroup; known: boolean } {
  const v = norm(channel);
  for (const [group, rule] of CHANNEL_RULES) if (rule.test(v)) return { group, known: true };
  return { group: "unspecified", known: false };
}

// The kind of a sell-in shipment by the buyer's channel.
export const SELL_IN_KINDS = ["distributor", "ka", "ws", "other"] as const;
export type SellInKind = (typeof SELL_IN_KINDS)[number];
export function sellInKind(group: ChannelGroup): SellInKind {
  if (group === "distributor") return "distributor";
  if (group === "chain") return "ka";
  if (group === "wholesale") return "ws";
  return "other";
}

export function levelOf(org: string, channel: string): Level {
  if (isSellInOrg(org)) return "sellIn";
  const { group } = channelGroup(channel);
  if (group === "subDealer") return "subDealer";
  if (group === "distributor") return "technical";
  return "sellThrough";
}

// Whether a sell-out row of this level counts as the final shelf (sell-through, listing, the
// active base). By the spec the sub-dealer and the distributor's own operations do not; the
// setting «Суб-дилеры в рознице» (off by default) counts every sell-out row.
export const countsAsRetail = (level: Level, subDealersInRetail: boolean) =>
  level === "sellThrough" ||
  (subDealersInRetail && (level === "subDealer" || level === "technical"));

// ---- Attributes of a point (spec §4.4) ----

// Equipment 1 values that mean «no backwall».
const NO_BW = ["No BW", "Был демонтаж оборудования", "Был демонтаж оборудования POG", "Другие"];
export const hasBackwall = (eq: string) =>
  norm(eq) !== "" && !NO_BW.some((v) => norm(v) === norm(eq));

export const EQUIPMENT_CLASSES = [
  "displayXL",
  "displayL",
  "displayM",
  "displayC",
  "displayS",
  "displayMOD",
  "pog",
  "noBW",
  "dismantled",
  "unknown",
] as const;
export type EquipmentClass = (typeof EQUIPMENT_CLASSES)[number];
export function equipmentClass(eq: string): EquipmentClass {
  const v = norm(eq);
  if (v.includes("демонтаж")) return "dismantled";
  if (v === "no bw") return "noBW";
  const display = /^display (xl|l|m|c|s|mod)\b/.exec(v);
  if (display) {
    const size = display[1]!;
    return size === "mod" ? "displayMOD" : (`display${size.toUpperCase()}` as EquipmentClass);
  }
  if (v.startsWith("pog")) return "pog";
  return "unknown";
}

// Grades from the biggest point to the smallest; anything else is «н/д».
export const GRADES = ["XL+", "XL", "L", "M", "S", "LT"];
export const gradeOf = (grade: string) => GRADES.find((g) => norm(g) === norm(grade)) ?? null;

// ---- Promo mechanics (spec §4.5) ----

// Taken from «Название акции» by these patterns, in this order (the list will grow: add a rule,
// not a name). «Другие» is a sale without a promo.
export const MECHANICS = [
  "none",
  "penetration",
  "repeat",
  "retro",
  "discount",
  "bonus",
  "other",
] as const;
export type Mechanic = (typeof MECHANICS)[number];
const MECHANIC_RULES: [Mechanic, RegExp][] = [
  ["penetration", /penetration|first order|перв(ый|ого) заказ/],
  ["repeat", /repeat|second order|повторн/],
  ["retro", /retro|ретро/],
  ["discount", /\d+(?:[.,]\d+)?\s*%/],
  ["bonus", /\d+\s*\+\s*\d+/],
];
export function mechanicOf(promo: string): Mechanic {
  if (isNotGiven(promo)) return "none";
  const v = norm(promo);
  for (const [mechanic, rule] of MECHANIC_RULES) if (rule.test(v)) return mechanic;
  return "other";
}

// ---- Brand families (spec §5.3) ----

export const FAMILIES = ["ESSE", "Bohem", "Pine", "Blooming", "Simple E-ON"] as const;
export type Family = (typeof FAMILIES)[number] | "other";
const FAMILY_RULES: [Family, RegExp][] = [
  ["ESSE", /^esse\b/],
  ["Bohem", /^bohem\b/],
  ["Pine", /^pine\b/],
  ["Blooming", /^blooming\b/],
  ["Simple E-ON", /^simple\b/],
];
export function familyOf(sku: string): Family {
  const v = norm(sku);
  for (const [family, rule] of FAMILY_RULES) if (rule.test(v)) return family;
  return "other";
}

// ---- Launches, windows and thresholds (spec §4, §5) ----

// SKUs whose day 0 is within this many days of the wave's first one are one launch wave.
export const COHORT_GAP_DAYS = 3;
// The windows a page can be counted on (D+N = the first N days, day_index 0…N−1).
export const WINDOWS = [7, 14, 30, 60, 90, 120, 180] as const;
export const DEFAULT_WINDOW = 30;
// The windows of the grid's listing columns and the card's «листинг на D+N».
export const LISTING_AT = [7, 14, 30, 60, 90] as const;
// Time to 25 / 50 / 75 % of the active base.
export const TT_LEVELS = [25, 50, 75] as const;
// A repeat order within this many days of a point's first purchase is a «rapid order».
export const RAPID_DAYS = [14, 30] as const;
// «Days to the first 1 000 / 3 000 / 5 000 points».
export const COVERAGE_STORES = [1000, 3000, 5000] as const;
// The run rate: the volume of the last days of the window, brought to a month.
export const RUN_RATE_DAYS = 28;
export const MONTH_DAYS = 30;
// Retention: months after a point's own first purchase (M+1 = days 30–59 after it).
export const RETENTION_MONTHS = [1, 2, 3] as const;
// A region «covered» by the window: listing of at least this share of its active points.
export const REGION_COVERAGE_PCT = 50;
// Points that bought once and never again are counted among those that had this many days
// after their purchase to come back.
export const CHURN_DAYS = 30;
// Compare at most this many launches at once.
export const MAX_COMPARE = 6;
// The longest curve a page draws.
export const MAX_CURVE_DAYS = 180;
