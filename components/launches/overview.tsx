import { Download } from "lucide-react";
import Link from "next/link";

import { Segmented } from "@/components/ui/segmented";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Dataset } from "@/modules/launches/dataset";
import { filterPairs, launchesHref, type LaunchFilters } from "@/modules/launches/filters";
import {
  GRID_COLUMNS,
  gridHeat,
  gridText,
  gridTitle,
  gridValue,
  HEAT_COLUMNS,
  type GridColumn,
} from "@/modules/launches/grid";
import { dec, int, launchName, pct, shortDate, unitLabel } from "@/modules/launches/texts";
import type { Average, LaunchRow } from "@/modules/launches/views";

import {
  Block,
  heat,
  Info,
  Kpi,
  KpiRow,
  NUM,
  STICKY,
  StatusBadge,
  Table,
  TD,
  TH,
  type MetricKey,
} from "./parts";
import { Sparkline } from "./sparkline";

const INFO: Partial<Record<GridColumn, MetricKey>> = {
  l30: "listingPct",
  tt50: "tt",
  repeat: "repeat",
  rapid: "rapid",
  sellIn: "sellIn",
  volume: "volume",
  pass: "passThrough",
  perStore: "volumePerStore",
};

// «Все запуски»: four tiles of the portfolio, then the grid of launches with a heatmap.
export function OverviewView({
  ds,
  f,
  rows,
  view,
  sort,
  dir,
  average,
  mature,
}: {
  ds: Dataset;
  f: LaunchFilters;
  rows: LaunchRow[];
  view: "sku" | "cohort";
  sort: GridColumn | null;
  dir: "asc" | "desc";
  average: Average;
  mature: (Average & { skus: number }) | null;
}) {
  const keep = { view: view === "cohort" ? "cohort" : null, sort, dir: sort ? dir : null };
  const launches = rows.filter((r) => r.status !== "censored");
  const flight = launches.filter((r) => r.status === "inFlight").length;
  const censoredCount = ds.skus.filter((s) => s.censored).length;
  const { place, marks } = gridHeat(rows);
  const exportHref = (format: "xlsx" | "csv") => {
    const query = new URLSearchParams(filterPairs(f));
    query.set("format", format);
    if (view === "cohort") query.set("view", "cohort");
    if (sort) {
      query.set("sort", sort);
      query.set("dir", dir);
    }
    return `/api/launches/export?${query}`;
  };
  const avgNote = average.count
    ? t("launches.overview.tiles.averageOf", { count: average.count })
    : t("launches.overview.tiles.noneComplete");
  const matureNote = (value: string) =>
    mature ? t("launches.overview.tiles.mature", { value }) : undefined;

  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <KpiRow four>
        <Kpi
          label={t("launches.overview.tiles.launches")}
          value={int(launches.length)}
          absolute={t("launches.overview.tiles.launchesNote", {
            complete: launches.length - flight,
            flight,
            window: f.window,
            censored: censoredCount,
          })}
        />
        <Kpi
          label={t("launches.overview.tiles.tt50")}
          info={<Info metric="tt" f={f} />}
          value={average.tt50 === null ? "—" : t("launches.daysShort", { days: dec(average.tt50) })}
          absolute={avgNote}
          compare={
            mature?.tt50 !== null && mature?.tt50 !== undefined
              ? matureNote(t("launches.daysShort", { days: dec(mature.tt50) }))
              : undefined
          }
        />
        <Kpi
          label={t("launches.overview.tiles.listing", { window: f.window })}
          info={<Info metric="listingPct" f={f} />}
          value={pct(average.listingPct)}
          absolute={
            average.listed !== null
              ? `${avgNote}; ${t("launches.card.ofBase", {
                  listed: int(average.listed),
                  base: int(average.listingPct ? average.listed / average.listingPct : null),
                })}`
              : avgNote
          }
          compare={mature ? matureNote(pct(mature.listingPct)) : undefined}
        />
        <Kpi
          label={t("launches.overview.tiles.repeat", { window: f.window })}
          info={<Info metric="repeat" f={f} />}
          value={pct(average.repeatPct)}
          absolute={avgNote}
          compare={mature ? matureNote(pct(mature.repeatPct)) : undefined}
        />
      </KpiRow>

      <Block
        title={t("launches.overview.table")}
        hint={`${t("launches.overview.tableHint")} ${t("launches.overview.unitNote", { unit: unitLabel(f.unit) })}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label={t("launches.overview.view")}
              items={[
                {
                  key: "sku",
                  label: t("launches.overview.viewSku"),
                  href: launchesHref("/launches", f, { ...keep, view: null }),
                  active: view === "sku",
                },
                {
                  key: "cohort",
                  label: t("launches.overview.viewCohort"),
                  href: launchesHref("/launches", f, { ...keep, view: "cohort" }),
                  active: view === "cohort",
                },
              ]}
            />
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              <Download className="size-3.5" />
              {t("launches.overview.export")}:
              <a
                className="text-primary underline underline-offset-2"
                href={exportHref("xlsx")}
                download
              >
                {t("launches.overview.exportXlsx")}
              </a>
              <a
                className="text-primary underline underline-offset-2"
                href={exportHref("csv")}
                download
              >
                {t("launches.overview.exportCsv")}
              </a>
            </span>
          </div>
        }
      >
        <Table label={t("launches.overview.table")}>
          <thead>
            <tr>
              {GRID_COLUMNS.map((column) => {
                const active = sort === column;
                const next = active && dir === "desc" ? "asc" : "desc";
                const title = gridTitle(column, f);
                return (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      TH,
                      column === "launch" ? cn(STICKY, "z-30 min-w-52 text-left") : "text-right",
                      column === "status" && "text-left",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5",
                        column !== "launch" && column !== "status" && "justify-end",
                      )}
                    >
                      <Link
                        href={launchesHref("/launches", f, { ...keep, sort: column, dir: next })}
                        replace
                        scroll={false}
                        title={t("launches.overview.sortBy", { column: title })}
                        className="hover:text-foreground underline-offset-2 hover:underline"
                      >
                        {title}
                        {active && <span aria-hidden>{dir === "asc" ? " ↑" : " ↓"}</span>}
                      </Link>
                      {INFO[column] && <Info metric={INFO[column]!} f={f} />}
                    </span>
                  </th>
                );
              })}
              <th scope="col" className={cn(TH, "text-left")}>
                {t("launches.overview.columns.spark")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = launchesHref("/launches/card", f, { l: row.launch.id });
              const cell = (column: GridColumn) => {
                const key = `${row.launch.id}|${column}`;
                const mark = marks.get(key);
                const value = gridValue(row, column);
                const partial =
                  row.status === "inFlight" &&
                  value === null &&
                  row.stats &&
                  (HEAT_COLUMNS as string[]).includes(column)
                    ? t("launches.status.inFlightHint", {
                        days: row.series?.available ?? 0,
                        window: f.window,
                      })
                    : undefined;
                const listing =
                  column === "l30" || column === "l60" || column === "l90"
                    ? row.stats?.listingAt.find((l) => `l${l.day}` === column)
                    : undefined;
                // A share's count and denominator under it.
                const of =
                  value === null || !row.stats
                    ? null
                    : listing?.stores !== null && listing?.stores !== undefined
                      ? { count: listing.stores, of: listing.base ?? 0 }
                      : column === "repeat"
                        ? { count: row.stats.repeat2, of: row.stats.listed }
                        : column === "rapid"
                          ? { count: row.stats.rapid[0]!.count, of: row.stats.rapid[0]!.of }
                          : null;
                return (
                  <td
                    key={column}
                    className={cn(TD, NUM, value === null && "text-muted-foreground")}
                    style={heat(place.get(key) ?? null)}
                    title={partial}
                  >
                    <Link href={href} tabIndex={-1} className="block">
                      {gridText(row, column, f)}
                      {mark && (
                        <span
                          className="ml-1 text-[10px]"
                          title={t(`launches.overview.${mark}`)}
                          aria-label={t(`launches.overview.${mark}`)}
                        >
                          {mark === "best" ? "▲" : "▼"}
                        </span>
                      )}
                      {of && (
                        <span className="text-muted-foreground block text-[11px] leading-3">
                          {t("launches.overview.ofBase", {
                            listed: int(of.count),
                            base: int(of.of),
                          })}
                        </span>
                      )}
                    </Link>
                  </td>
                );
              };
              return (
                <tr key={row.launch.id} className="hover:bg-muted/60 [&:hover>td]:bg-muted/60">
                  <th scope="row" className={cn(TD, STICKY, "text-left font-normal")}>
                    <Link href={href} className="hover:text-primary flex flex-col gap-0.5">
                      <span className="font-medium">{launchName(row.launch)}</span>
                      {row.launch.kind === "cohort" && (
                        <span className="text-muted-foreground text-[11px]">{row.launch.name}</span>
                      )}
                    </Link>
                  </th>
                  {GRID_COLUMNS.slice(1, -1).map((column) =>
                    column === "d0" ? (
                      <td key={column} className={cn(TD, NUM)}>
                        <Link href={href} tabIndex={-1} className="block">
                          {row.d0 ? shortDate(row.d0) : "—"}
                        </Link>
                      </td>
                    ) : (
                      cell(column)
                    ),
                  )}
                  <td className={cn(TD, "text-left")}>
                    <StatusBadge
                      status={row.status}
                      days={row.series?.available ?? 0}
                      window={f.window}
                      firstDay={ds.firstDay}
                    />
                  </td>
                  <td className={TD}>
                    <Sparkline values={row.spark} label={t("launches.overview.columns.spark")} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="text-muted-foreground text-xs">
          {t(f.sub ? "launches.metric.footnoteSub" : "launches.metric.footnote")}
        </p>
      </Block>
    </div>
  );
}
