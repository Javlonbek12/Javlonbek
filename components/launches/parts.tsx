import type { ReactNode } from "react";

import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { t, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { LaunchFilters } from "@/modules/launches/filters";
import { shortDate } from "@/modules/launches/texts";
import type { Status } from "@/modules/launches/views";

import { Formula } from "./formula";

// Building blocks of the «Запуски SKU» pages. Colour carries meaning only: the launches (in the
// fixed order of the palette), the levels of the chain, the sign of a difference — and never
// alone: a difference has its sign and arrow, a status its word.

// The launches' colours, in this order (the project's palette, app/globals.css; validated with
// the dataviz checker for both themes, adjacent pairs). The baseline is always grey and dashed.
export const LAUNCH_COLORS = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-7)",
  "var(--series-4)",
  "var(--series-5)",
];
export const BASELINE_COLOR = "var(--muted-foreground)";
export const BASELINE_DASH = "6 4";

export type MetricKey =
  | "listingPct"
  | "listed"
  | "base"
  | "tt"
  | "listingAt"
  | "peak"
  | "weighted"
  | "repeat"
  | "rapid"
  | "medianToSecond"
  | "orderFrequency"
  | "depth"
  | "retention"
  | "churn"
  | "volume"
  | "sellIn"
  | "subDealer"
  | "passThrough"
  | "stockInTrade"
  | "runRate"
  | "portfolioShare"
  | "familyShare"
  | "cannibalisation"
  | "leadTime"
  | "daysToStores"
  | "regionCoverage"
  | "ranking"
  | "volumePerStore";

// The «ⓘ» of a metric: its formula, the window it is counted on and what is left out.
export function Info({ metric, f }: { metric: MetricKey; f: LaunchFilters }) {
  const key = (part: string) => `launches.metric.${metric}.${part}` as TranslationKey;
  return (
    <Formula
      name={t(key("name"))}
      formula={t(key("formula"))}
      read={t(key("read"))}
      window={t("launches.metric.window", { window: f.window, last: f.window - 1 })}
      note={t(f.sub ? "launches.metric.footnoteSub" : "launches.metric.footnote")}
    />
  );
}

export const metricName = (metric: MetricKey) =>
  t(`launches.metric.${metric}.name` as TranslationKey);

// «идёт · 12 дн.» (amber outline), «цензурировано» (grey), «завершён» (plain).
export function StatusBadge({
  status,
  days,
  window,
  firstDay,
}: {
  status: Status;
  days: number;
  window: number;
  firstDay: string;
}) {
  const hint =
    status === "censored"
      ? t("launches.status.censoredHint", { date: shortDate(firstDay) })
      : status === "inFlight"
        ? t("launches.status.inFlightHint", { days, window })
        : t("launches.status.completeHint", { window });
  return (
    <span
      title={hint}
      className={cn(
        "inline-flex w-fit shrink-0 items-center rounded border px-1.5 py-px text-[11px] font-medium whitespace-nowrap",
        status === "inFlight" && "border-amber-500 text-amber-800 dark:text-amber-300",
        status === "censored" && "border-muted-foreground/50 text-muted-foreground",
        status === "complete" && "text-muted-foreground border-transparent",
      )}
    >
      {status === "inFlight"
        ? t("launches.status.inFlight", { days })
        : t(`launches.status.${status}`)}
    </span>
  );
}

// «оценка»: a dashed grey outline.
export function EstimateBadge() {
  return (
    <span className="border-muted-foreground/60 text-muted-foreground inline-flex w-fit shrink-0 items-center rounded border border-dashed px-1.5 py-px text-[11px] font-medium whitespace-nowrap">
      {t("launches.estimate")}
    </span>
  );
}

// A difference against the base: sign, arrow and a soft fill; never colour alone.
export function Delta({ text, better }: { text: string; better: number }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded px-1 text-xs font-medium whitespace-nowrap tabular-nums",
        better > 0 && "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
        better < 0 && "bg-red-600/10 text-red-800 dark:text-red-300",
        better === 0 && "text-muted-foreground",
      )}
    >
      <span aria-hidden>{better > 0 ? "▲" : better < 0 ? "▼" : "•"}</span>
      {text}
    </span>
  );
}

// A KPI tile: the name with its «ⓘ», the number, the difference to its base, and the absolute
// under a share (a percent is never shown without its count and denominator).
export function Kpi({
  label,
  info,
  value,
  absolute,
  compare,
  badge,
}: {
  label: string;
  info?: ReactNode;
  value: string;
  absolute?: ReactNode;
  compare?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="bg-card shadow-card border-border/80 flex min-w-0 flex-col gap-0.5 rounded-2xl border p-4">
      <div className="text-muted-foreground flex min-h-6 items-start gap-1 text-xs font-medium">
        <span className="min-w-0 flex-1">{label}</span>
        {badge}
        {info}
      </div>
      <div className="font-display text-2xl font-semibold md:text-[28px] md:leading-9">{value}</div>
      {compare && <div className="text-xs">{compare}</div>}
      {absolute && <div className="text-muted-foreground text-[11px]">{absolute}</div>}
    </div>
  );
}

export function KpiRow({ children, four = false }: { children: ReactNode; four?: boolean }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3",
        four ? "lg:grid-cols-4" : "md:grid-cols-3 xl:grid-cols-6",
      )}
    >
      {children}
    </div>
  );
}

// A card of the page with its title, the metric's «ⓘ», a badge and buttons on the right.
export function Block({
  title,
  info,
  badge,
  hint,
  actions,
  children,
  className,
  id,
}: {
  title: string;
  info?: ReactNode;
  badge?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Card id={id} className={cn("min-w-0 scroll-mt-20 gap-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <CardTitle className="text-[13px] md:text-sm">{title}</CardTitle>
            {badge}
            {info}
          </div>
          {hint && <CardDescription className="text-xs">{hint}</CardDescription>}
        </div>
        {actions}
      </div>
      {children}
    </Card>
  );
}

// A wide table: scrolls sideways inside its card, the header and the first column stay.
export function Table({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="-mx-4 max-h-[70vh] overflow-auto px-4 md:-mx-6 md:px-6"
    >
      <table className={cn("w-full border-separate border-spacing-0 text-[13px]", className)}>
        {children}
      </table>
    </div>
  );
}
export const TH =
  "text-muted-foreground bg-card sticky top-0 z-10 border-b px-2 py-2 text-xs font-medium whitespace-nowrap";
export const TD = "border-b px-2 py-1.5 align-middle";
export const STICKY = "bg-card sticky left-0 z-20";
export const NUM = "text-right tabular-nums whitespace-nowrap";

// A sequential fill for a heatmap cell: one hue, lighter to darker with the value's place in
// its column (0…1). The text keeps its own colour.
export const heat = (place: number | null) =>
  place === null
    ? undefined
    : {
        background: `color-mix(in oklch, var(--series-1) ${Math.round(4 + place * 26)}%, transparent)`,
      };
