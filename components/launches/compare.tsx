import { Plus, X } from "lucide-react";
import Link from "next/link";

import { Segmented } from "@/components/ui/segmented";
import { NativeSelect } from "@/components/ui/native-select";
import { AutoSubmitForm } from "@/components/ui/auto-submit-form";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CURVE_METRICS, type CurveMetric } from "@/modules/launches/compute";
import type { Dataset } from "@/modules/launches/dataset";
import { filterPairs, launchesHref, type LaunchFilters } from "@/modules/launches/filters";
import { MAX_COMPARE, WINDOWS } from "@/modules/launches/rules";
import {
  deltaText,
  launchName,
  launchShort,
  metricText,
  NO_DATA,
  pct,
  shortDate,
  volumeIn,
} from "@/modules/launches/texts";
import { DELTA_METRICS, metricValue, type CompareView, type Panel } from "@/modules/launches/views";

import { LineChart, type ChartSeries, type ChartTexts } from "./line-chart";
import {
  BASELINE_COLOR,
  Block,
  Delta,
  Info,
  LAUNCH_COLORS,
  NUM,
  STICKY,
  StatusBadge,
  Table,
  TD,
  TH,
  type MetricKey,
} from "./parts";

const METRIC_INFO: Record<CurveMetric, MetricKey> = {
  listingPct: "listingPct",
  listed: "listed",
  volumeCum: "volume",
  volumeDaily: "volume",
  repeatPct: "repeat",
  passThrough: "passThrough",
};
const DELTA_INFO: Record<(typeof DELTA_METRICS)[number], MetricKey> = {
  listingPct: "listingPct",
  listed: "listed",
  tt50: "tt",
  repeatPct: "repeat",
  rapid14: "rapid",
  orderFrequency: "orderFrequency",
  volume: "volume",
  volumePerStore: "volumePerStore",
  passThrough: "passThrough",
};

export const colorOf = (s: { slot: number; baseline: boolean }) =>
  s.baseline ? BASELINE_COLOR : LAUNCH_COLORS[s.slot % LAUNCH_COLORS.length]!;

export function chartTexts(title: string, yLabel: string): ChartTexts {
  return {
    title,
    xLabel: t("launches.compare.axisX"),
    yLabel,
    dayPrefix: "D+",
    noDataAfter: t("launches.noDataAfter", { days: "{days}" }),
    showTable: t("launches.compare.showTable"),
    dayColumn: t("launches.compare.axisX"),
  };
}

export function CompareViewBlock({
  ds,
  f,
  view,
  ids,
  windowParam,
  panels,
  conclusions,
  query,
}: {
  ds: Dataset;
  f: LaunchFilters;
  view: CompareView;
  ids: string[];
  windowParam: number | null;
  // Small multiples: each panel's curves, per selected launch.
  panels: { panel: Panel; title: string; curves: { id: string; values: (number | null)[] }[] }[];
  conclusions: string[];
  query: string;
}) {
  const base = view.baseline;
  const keep = {
    l: ids,
    base: base?.launch.id ?? null,
    cw: windowParam ? String(windowParam) : null,
    m: view.metric === "listingPct" ? null : view.metric,
  };
  const href = (extra: Record<string, string | string[] | null>) =>
    launchesHref("/launches/compare", f, { ...keep, ...extra });
  const volumeMetric = view.metric === "volumeCum" || view.metric === "volumeDaily";
  const series: ChartSeries[] = view.selected.map((s) => ({
    key: s.launch.id,
    label: launchShort(s.launch),
    color: colorOf(s),
    dashed: s.baseline,
    values: volumeMetric
      ? s.values.map((v) => (v === null ? null : volumeIn(v, f.unit)))
      : s.values,
    marker:
      view.metric === "listingPct" ? (s.stats?.tt.find((x) => x.level === 50)?.day ?? null) : null,
  }));
  const yLabel =
    view.metric === "listed"
      ? t("launches.compare.axisStores")
      : volumeMetric
        ? t(f.unit === "box" ? "launches.unit.box" : "launches.unit.pack", { packs: 10 })
        : t("launches.compare.axisPct");
  const pctMetric =
    view.metric === "listingPct" || view.metric === "repeatPct" || view.metric === "passThrough";
  const chosen = new Set(view.selected.map((s) => s.launch.id));
  const addable = view.options.filter((o) => !chosen.has(o.launch.id));

  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <Block
        title={t("launches.compare.window", { window: view.window })}
        hint={t("launches.compare.intro")}
        actions={
          <AutoSubmitForm
            action="/launches/compare"
            query={query}
            className="flex flex-wrap items-end gap-2"
          >
            {filterPairs(f).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            {ids.map((id) => (
              <input key={id} type="hidden" name="l" value={id} />
            ))}
            {base && <input type="hidden" name="base" value={base.launch.id} />}
            {keep.m && <input type="hidden" name="m" value={keep.m} />}
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-muted-foreground">{t("launches.compare.windowLabel")}</span>
              <NativeSelect name="cw" defaultValue={windowParam ? String(windowParam) : ""}>
                <option value="">{t("launches.compare.windowAuto")}</option>
                {WINDOWS.map((w) => (
                  <option key={w} value={w}>
                    {t("launches.dayN", { n: w })}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </AutoSubmitForm>
        }
      >
        {/* The chips: the launches chosen, each with its colour; × removes, ⌾ makes it the base. */}
        <ul
          className="flex flex-wrap items-center gap-2"
          aria-label={t("launches.compare.addTitle")}
        >
          {view.selected.map((s) => (
            <li
              key={s.launch.id}
              className={cn(
                "bg-card flex items-center gap-1.5 rounded-full border py-1 pr-1 pl-2.5 text-sm",
                s.baseline && "border-dashed",
              )}
            >
              <svg width="18" height="8" aria-hidden className="shrink-0">
                <line
                  x1="1"
                  x2="17"
                  y1="4"
                  y2="4"
                  stroke={colorOf(s)}
                  strokeWidth="3"
                  strokeDasharray={s.baseline ? "4 3" : undefined}
                  strokeLinecap="round"
                />
              </svg>
              <span className="font-medium">{launchShort(s.launch)}</span>
              {s.row.d0 && s.launch.kind !== "cohort" && (
                <span className="text-muted-foreground text-xs">{shortDate(s.row.d0)}</span>
              )}
              {s.row.status !== "complete" && (
                <StatusBadge
                  status={s.row.status}
                  days={s.row.series?.available ?? 0}
                  window={view.window}
                  firstDay={ds.firstDay}
                />
              )}
              {s.baseline ? (
                <span className="text-muted-foreground rounded-full border border-dashed px-1.5 text-[11px]">
                  ⌾ {t("launches.compare.baseline")}
                </span>
              ) : (
                <Link
                  href={href({ base: s.launch.id })}
                  replace
                  scroll={false}
                  title={t("launches.compare.makeBase")}
                  aria-label={`${t("launches.compare.makeBase")}: ${launchShort(s.launch)}`}
                  className="text-muted-foreground hover:text-foreground rounded-full px-1 text-xs"
                >
                  ⌾
                </Link>
              )}
              <Link
                href={href({
                  l: ids.filter((id) => id !== s.launch.id),
                  base: s.baseline ? null : keep.base,
                })}
                replace
                scroll={false}
                aria-label={t("launches.compare.remove", { name: launchShort(s.launch) })}
                className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-full p-1"
              >
                <X className="size-3.5" />
              </Link>
            </li>
          ))}
          <li>
            <details className="relative">
              <summary className="text-primary hover:bg-accent flex cursor-pointer list-none items-center gap-1 rounded-full border border-dashed px-3 py-1 text-sm">
                <Plus className="size-3.5" />
                {t("launches.compare.add").replace("+ ", "")}
              </summary>
              <div className="bg-popover absolute left-0 z-40 mt-1 max-h-80 w-80 max-w-[85vw] overflow-auto rounded-xl border p-1 shadow-lg">
                {ids.length >= MAX_COMPARE ? (
                  <p className="text-muted-foreground p-2 text-xs">{t("launches.compare.full")}</p>
                ) : (
                  addable.map((o) => (
                    <Link
                      key={o.launch.id}
                      href={href({
                        l: [...ids, o.launch.id],
                        base: keep.base ?? ids[0] ?? o.launch.id,
                      })}
                      replace
                      scroll={false}
                      className="hover:bg-accent flex flex-col rounded-lg px-2 py-1.5 text-sm"
                    >
                      <span>{launchName(o.launch)}</span>
                      <span className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                        {o.d0 ? shortDate(o.d0) : NO_DATA} ·{" "}
                        {t("launches.daysShort", { days: o.series?.available ?? 0 })}
                        <StatusBadge
                          status={o.status}
                          days={o.series?.available ?? 0}
                          window={view.window}
                          firstDay={ds.firstDay}
                        />
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </details>
          </li>
        </ul>
        {view.truncated && (
          <p
            role="note"
            className="rounded-md border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm"
          >
            ⚠{" "}
            {t("launches.compare.truncated", {
              days: view.truncated.days,
              name: launchShort(view.truncated.launch),
            })}
          </p>
        )}
        {!view.truncated &&
          view.short.map((s) => (
            <p
              key={s.launch.id}
              role="note"
              className="rounded-md border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2 text-sm"
            >
              ⚠ {t("launches.compare.short", { name: launchShort(s.launch), days: s.days })}
            </p>
          ))}
        {base && (
          <p className="text-muted-foreground text-xs">
            {t("launches.compare.baselineNote", { name: launchName(base.launch) })}
          </p>
        )}
      </Block>

      {view.selected.length < 2 && (
        <p className="text-muted-foreground text-sm">{t("launches.compare.none")}</p>
      )}

      {view.selected.length > 0 && (
        <div
          className={cn(
            "grid gap-4",
            view.selected.length <= 3 && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
          )}
        >
          <Block
            title={t(`launches.compare.metrics.${view.metric}`)}
            info={<Info metric={METRIC_INFO[view.metric]} f={f} />}
            actions={
              <Segmented
                label={t("launches.compare.metric")}
                className="flex-wrap rounded-2xl"
                items={CURVE_METRICS.map((m) => ({
                  key: m,
                  label: t(`launches.compare.label.${m}`),
                  href: href({ m: m === "listingPct" ? null : m }),
                  active: view.metric === m,
                }))}
              />
            }
          >
            <LineChart
              series={series}
              texts={chartTexts(t(`launches.compare.metrics.${view.metric}`), yLabel)}
              format={pctMetric ? "pct" : volumeMetric && f.unit === "box" ? "dec" : "int"}
            />
            {(view.metric === "listingPct" || view.metric === "listed") && (
              <p className="text-muted-foreground text-xs">
                {t(f.sub ? "launches.metric.footnoteSub" : "launches.metric.footnote")}
              </p>
            )}
          </Block>

          <Block
            title={t("launches.compare.deltas", {
              name: base ? launchShort(base.launch) : NO_DATA,
              window: view.window,
            })}
            hint={t("launches.compare.deltasHint")}
          >
            <Table label={t("launches.compare.deltas", { name: "", window: view.window })}>
              <thead>
                <tr>
                  <th className={cn(TH, STICKY, "z-30 text-left")}>
                    {t("launches.compare.columns.metric")}
                  </th>
                  {[...view.selected]
                    .sort((a, b) => Number(b.baseline) - Number(a.baseline))
                    .map((s) => (
                      <th key={s.launch.id} className={cn(TH, "text-right")}>
                        <span className="inline-flex items-center gap-1">
                          <svg width="14" height="6" aria-hidden>
                            <line
                              x1="1"
                              x2="13"
                              y1="3"
                              y2="3"
                              stroke={colorOf(s)}
                              strokeWidth="3"
                              strokeDasharray={s.baseline ? "3 2" : undefined}
                            />
                          </svg>
                          {launchShort(s.launch)}
                        </span>
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {DELTA_METRICS.map((metric) => (
                  <tr key={metric}>
                    <th scope="row" className={cn(TD, STICKY, "text-left text-xs font-normal")}>
                      <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                        {t(`launches.compare.label.${metric}`)}
                        <Info metric={DELTA_INFO[metric]} f={{ ...f, window: view.window }} />
                      </span>
                    </th>
                    {[...view.selected]
                      .sort((a, b) => Number(b.baseline) - Number(a.baseline))
                      .map((s) => {
                        const complete = s.stats?.complete;
                        const d =
                          !s.baseline && complete && base?.stats?.complete
                            ? deltaText(
                                metric,
                                metricValue(s.stats, metric),
                                metricValue(base.stats, metric),
                              )
                            : null;
                        return (
                          <td key={s.launch.id} className={cn(TD, NUM)}>
                            {complete ? (
                              <>
                                <span className="block">{metricText(metric, s.stats, f.unit)}</span>
                                {d && <Delta text={d.text} better={d.better} />}
                              </>
                            ) : (
                              <span className="text-muted-foreground text-xs">
                                {t("launches.noData")}
                              </span>
                            )}
                          </td>
                        );
                      })}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Block>
        </div>
      )}

      {panels.length > 0 && view.selected.length > 0 && (
        <Block
          title={t("launches.compare.multiples")}
          hint={t("launches.compare.multiplesHint")}
          info={<Info metric="listingPct" f={{ ...f, window: view.window }} />}
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {panels.map((p) => (
              <figure
                key={p.panel.key}
                className="flex min-w-0 flex-col gap-1 rounded-xl border p-2"
              >
                <figcaption className="truncate text-xs font-medium" title={p.title}>
                  {p.title}
                </figcaption>
                <LineChart
                  compact
                  yMax={100}
                  format="pct"
                  texts={chartTexts(p.title, "%")}
                  series={view.selected.map((s) => ({
                    key: s.launch.id,
                    label: launchShort(s.launch),
                    color: colorOf(s),
                    dashed: s.baseline,
                    values: p.curves.find((c) => c.id === s.launch.id)?.values ?? [],
                  }))}
                />
                <ul className="flex flex-col gap-0.5 text-[11px]">
                  {view.selected.map((s) => {
                    const values = p.curves.find((c) => c.id === s.launch.id)?.values ?? [];
                    const last = [...values].reverse().find((v) => v !== null) ?? null;
                    return (
                      <li key={s.launch.id} className="flex items-center gap-1">
                        <span
                          className="inline-block h-0.5 w-2.5 shrink-0"
                          style={{ background: colorOf(s) }}
                        />
                        <span className="text-muted-foreground min-w-0 flex-1 truncate">
                          {launchShort(s.launch)}
                        </span>
                        <span className="tabular-nums">
                          {last === null ? NO_DATA : pct(last / 100)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </figure>
            ))}
          </div>
        </Block>
      )}

      {conclusions.length > 0 && (
        <Block
          title={t("launches.compare.conclusionsTitle")}
          hint={t("launches.compare.conclusionsHint")}
        >
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
            {conclusions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}
