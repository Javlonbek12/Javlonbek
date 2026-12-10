import { dateFormat, intlLocale, t } from "@/lib/i18n";

import type { Launch, WindowStats } from "./compute";
import type { LaunchFilters } from "./filters";
import { PACKS_PER_BOX } from "./rules";
import {
  better,
  delta,
  metricValue,
  SHARE_METRICS,
  type CompareView,
  type DeltaMetric,
} from "./views";

// Numbers and names as the pages show them: thousands with a space, shares with one decimal,
// volumes in the unit chosen, dates as 17.03.26.

const formats = new Map<string, Intl.NumberFormat>();
const format = (options: Intl.NumberFormatOptions) => {
  const key = `${intlLocale()}|${JSON.stringify(options)}`;
  let found = formats.get(key);
  if (!found) formats.set(key, (found = new Intl.NumberFormat(intlLocale(), options)));
  return found;
};

export const NO_DATA = "—";

export const int = (value: number | null | undefined) =>
  value === null || value === undefined
    ? NO_DATA
    : format({ maximumFractionDigits: 0 }).format(value);
export const dec = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined
    ? NO_DATA
    : format({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
// A share (0.59) as «59,0 %».
export const pct = (share: number | null | undefined) =>
  share === null || share === undefined || !Number.isFinite(share)
    ? NO_DATA
    : format({ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
        share,
      );

// A volume in packs, shown in the chosen unit.
export const volumeIn = (value: number, unit: LaunchFilters["unit"]) =>
  unit === "box" ? value / PACKS_PER_BOX : value;
export const vol = (value: number | null | undefined, unit: LaunchFilters["unit"]) =>
  value === null || value === undefined
    ? NO_DATA
    : format({ maximumFractionDigits: unit === "box" ? 1 : 0 }).format(volumeIn(value, unit));
export const unitLabel = (unit: LaunchFilters["unit"]) =>
  t(unit === "box" ? "launches.unit.box" : "launches.unit.pack", { packs: PACKS_PER_BOX });

const signed = (value: number, text: string) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${text}`;
// The difference against the baseline, with its sign.
export function deltaText(metric: DeltaMetric, value: number | null, base: number | null) {
  const d = delta(metric, value, base);
  if (!d) return null;
  const abs = Math.abs(d.value);
  const text =
    d.kind === "pp"
      ? t("launches.delta.pp", { value: dec(abs) })
      : d.kind === "days"
        ? t("launches.delta.days", { value: int(abs) })
        : t("launches.delta.pct", { value: dec(abs, abs >= 10 ? 0 : 1) });
  return { text: signed(d.value, text), better: better(metric, d.value) };
}

export const shortDate = (iso: string) =>
  dateFormat({ day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );

// «Pine Blue», «Волна 16.04.26 · Pine · 3 SKU», «Средняя зрелая SKU».
export function launchName(launch: Launch) {
  if (launch.kind === "sku") return launch.name;
  return t("launches.wave", {
    date: shortDate(launch.id.slice(2)),
    families: launch.families
      .map((f) => (f === "other" ? t("launches.family.other") : f))
      .join(", "),
    count: launch.skus.length,
  });
}
// For a chart's line ends and chips: «Pine Blue», «Волна 16.04.26».
export function launchShort(launch: Launch) {
  if (launch.kind === "cohort")
    return t("launches.waveShort", { date: shortDate(launch.id.slice(2)) });
  return launchName(launch);
}

// A metric's value as text (shares in %, days, volumes in the unit).
export function metricText(
  metric: DeltaMetric,
  stats: WindowStats | null,
  unit: LaunchFilters["unit"],
) {
  const value = metricValue(stats, metric);
  if (value === null) return NO_DATA;
  if (SHARE_METRICS.includes(metric)) return pct(value);
  if (metric === "tt50") return t("launches.daysShort", { days: int(value) });
  if (metric === "orderFrequency") return dec(value, 2);
  if (metric === "volume" || metric === "volumePerStore") return vol(value, unit);
  return int(value);
}

// «Что показывают данные»: 3–5 points, each read straight off the numbers of the comparison.
// Only launches whose data covers the window take part.
export function conclusions(view: CompareView, unit: LaunchFilters["unit"]): string[] {
  const base = view.baseline;
  if (!base || view.selected.length < 2) return [];
  const full = view.selected.filter((s) => s.stats?.complete);
  const out: string[] = [];
  const name = (s: (typeof view.selected)[number]) => launchShort(s.launch);
  const ranked = (metric: DeltaMetric) =>
    full
      .map((s) => ({ s, v: metricValue(s.stats, metric) }))
      .filter((x): x is { s: typeof x.s; v: number } => x.v !== null)
      .sort((a, b) => better(metric, a.v - b.v) * -1 || 0);
  const line = (metric: DeltaMetric) => {
    const list = ranked(metric);
    if (list.length < 2) return;
    const leader = list[0]!;
    const baseValue = metricValue(base.stats, metric);
    const label = t(`launches.compare.metrics.${metric}`);
    if (leader.s.baseline) {
      const next = list[1]!;
      const d = deltaText(metric, next.v, leader.v);
      out.push(
        t("launches.compare.conclusion.baseLeads", {
          metric: label,
          leader: name(leader.s),
          value: metricText(metric, leader.s.stats, unit),
          next: name(next.s),
          nextValue: metricText(metric, next.s.stats, unit),
          delta: d?.text ?? NO_DATA,
        }),
      );
    } else if (baseValue !== null && base.stats?.complete) {
      const d = deltaText(metric, leader.v, baseValue);
      out.push(
        t("launches.compare.conclusion.leads", {
          metric: label,
          leader: name(leader.s),
          value: metricText(metric, leader.s.stats, unit),
          base: name(base),
          baseValue: metricText(metric, base.stats, unit),
          delta: d?.text ?? NO_DATA,
        }),
      );
    }
  };
  // Listing speed: the time to 50 % where every launch reached it, else listing at the window.
  const allReached = full.length >= 2 && full.every((s) => metricValue(s.stats, "tt50") !== null);
  line(allReached ? "tt50" : "listingPct");
  line("repeatPct");
  line("rapid14");
  line("volumePerStore");
  line("passThrough");
  for (const s of view.selected.filter((x) => x.stats && !x.stats.complete).slice(0, 2))
    out.push(
      t("launches.compare.conclusion.short", {
        name: name(s),
        days: s.stats!.days,
        window: view.window,
      }),
    );
  return out.slice(0, 6);
}
