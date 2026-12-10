import {
  CHANNEL_GROUPS,
  DEFAULT_WINDOW,
  EQUIPMENT_CLASSES,
  FAMILIES,
  GRADES,
  MECHANICS,
  WINDOWS,
  type ChannelGroup,
  type EquipmentClass,
  type Family,
  type Mechanic,
} from "./rules";

// The filters of every page of the section, as they are in the address (so «Назад» and a link
// sent to a colleague bring them back). A value the section does not know is ignored.

export type LaunchFilters = {
  // D+N: the first N days of each launch.
  window: number;
  // Day 0 from the first delivery at any level (= sell-in) or from the first sell-out.
  d0: "in" | "out";
  // «Суб-дилеры в рознице»: count every sell-out row as the final shelf.
  sub: boolean;
  // Volumes in packs or in boxes of PACKS_PER_BOX.
  unit: "pack" | "box";
  // Show the SKUs cut on the left (the mature portfolio) next to the launches.
  cens: boolean;
  region: string | null;
  channel: ChannelGroup | null;
  // A grade of GRADES, or "na" (not given).
  grade: string | null;
  bw: "yes" | "no" | null;
  eq: EquipmentClass | null;
  tsm: string | null;
  dr: string | null;
  promo: Mechanic | null;
  family: Family | null;
};

// The name of each filter in the address.
export const PARAM: Record<keyof LaunchFilters, string> = {
  window: "w",
  d0: "d0",
  sub: "sub",
  unit: "unit",
  cens: "cens",
  region: "reg",
  channel: "ch",
  grade: "gr",
  bw: "bw",
  eq: "eq",
  tsm: "tsm",
  dr: "dr",
  promo: "promo",
  family: "fam",
};

export const DEFAULT_FILTERS: LaunchFilters = {
  window: DEFAULT_WINDOW,
  d0: "in",
  sub: false,
  unit: "pack",
  cens: false,
  region: null,
  channel: null,
  grade: null,
  bw: null,
  eq: null,
  tsm: null,
  dr: null,
  promo: null,
  family: null,
};

export type Params = Record<string, string | string[] | undefined>;
export const one = (params: Params, name: string) => {
  const value = params[name];
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() ? first.trim().slice(0, 200) : null;
};
const pick = <T extends string>(value: string | null, list: readonly T[]) =>
  (list as readonly string[]).includes(value ?? "") ? (value as T) : null;

export function readFilters(params: Params): LaunchFilters {
  const get = (key: keyof LaunchFilters) => one(params, PARAM[key]);
  const window = Number(get("window"));
  return {
    window: (WINDOWS as readonly number[]).includes(window) ? window : DEFAULT_WINDOW,
    d0: get("d0") === "out" ? "out" : "in",
    sub: get("sub") === "1",
    unit: get("unit") === "box" ? "box" : "pack",
    cens: get("cens") === "1",
    region: get("region"),
    channel: pick(get("channel"), CHANNEL_GROUPS),
    grade: pick(get("grade"), [...GRADES, "na"]),
    bw: pick(get("bw"), ["yes", "no"] as const),
    eq: pick(get("eq"), EQUIPMENT_CLASSES),
    tsm: get("tsm"),
    dr: get("dr"),
    promo: pick(get("promo"), MECHANICS),
    family: pick(get("family"), [...FAMILIES, "other"] as const),
  };
}

// The filters as address pairs, defaults left out.
export function filterPairs(f: LaunchFilters): [string, string][] {
  const pairs: [string, string][] = [];
  for (const key of Object.keys(PARAM) as (keyof LaunchFilters)[]) {
    const value = f[key];
    if (value === DEFAULT_FILTERS[key] || value === null) continue;
    pairs.push([PARAM[key], value === true ? "1" : String(value)]);
  }
  return pairs;
}

// A page of the section with these filters and the page's own values (null drops one).
export function launchesHref(
  path: string,
  f: LaunchFilters,
  extra: Record<string, string | string[] | null | undefined> = {},
) {
  const query = new URLSearchParams(filterPairs(f));
  for (const [key, value] of Object.entries(extra)) {
    query.delete(key);
    if (value === null || value === undefined) continue;
    for (const one of [value].flat()) query.append(key, one);
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

// The filters that narrow the points (the rows counted as sell-through and the active base).
export const POINT_FILTERS = ["region", "channel", "grade", "bw", "eq", "tsm", "dr"] as const;
// The filters a person sets on the bar (not the window, day 0 and settings): what «Сбросить»
// takes off and the chips show.
export const NARROWING = [...POINT_FILTERS, "promo", "family"] as const;
export type Narrowing = (typeof NARROWING)[number];
export const activeNarrowing = (f: LaunchFilters) => NARROWING.filter((k) => f[k] !== null);

// What the counted rows depend on: the cache key of a request's context.
export const rowsKey = (f: LaunchFilters) =>
  [f.d0, f.sub ? 1 : 0, f.promo ?? "", ...POINT_FILTERS.map((k) => f[k] ?? "")].join("|");
