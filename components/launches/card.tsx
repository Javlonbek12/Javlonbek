import { Download } from "lucide-react";
import Link from "next/link";

import { Segmented } from "@/components/ui/segmented";
import { t, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  CUT_DIMS,
  cutValue,
  type CutDim,
  type CutRow,
  type WindowStats,
} from "@/modules/launches/compute";
import type { Dataset } from "@/modules/launches/dataset";
import { filterPairs, launchesHref, type LaunchFilters } from "@/modules/launches/filters";
import { naText } from "@/modules/launches/labels";
import { REGION_COVERAGE_PCT } from "@/modules/launches/rules";
import {
  dec,
  deltaText,
  int,
  launchName,
  NO_DATA,
  pct,
  shortDate,
  unitLabel,
  vol,
} from "@/modules/launches/texts";
import type {
  Average,
  cannibalisation,
  DeltaMetric,
  LaunchRow,
  promoStats,
  weekly,
  weightedDistribution,
} from "@/modules/launches/views";

import {
  Block,
  Delta,
  EstimateBadge,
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

export type CardData = {
  row: LaunchRow;
  stats: WindowStats;
  average: Average;
  weeks: ReturnType<typeof weekly>;
  weighted: ReturnType<typeof weightedDistribution>;
  cannibal: ReturnType<typeof cannibalisation>;
  promo: ReturnType<typeof promoStats>;
  cut: CutDim;
  cuts: CutRow[];
  regions: CutRow[];
  stores: number;
  negatives: number;
  waveName: string | null;
  waveId: string | null;
};

const Bar = ({ share, color = "var(--series-1)" }: { share: number | null; color?: string }) => (
  <span
    className="bg-muted relative block h-1.5 w-full min-w-12 overflow-hidden rounded-full"
    aria-hidden
  >
    <span
      className="absolute inset-y-0 left-0 rounded-full"
      style={{ width: `${Math.max(0, Math.min(1, share ?? 0)) * 100}%`, background: color }}
    />
  </span>
);

export function cutLabel(ds: Dataset, dim: CutDim, code: number) {
  const value = cutValue(ds, dim, code);
  switch (dim) {
    case "channel":
      return t(`launches.channel.${value}` as TranslationKey);
    case "grade":
      return value === "na" ? t("launches.na") : value;
    case "bw":
      return t(value === "yes" ? "launches.filters.bwYes" : "launches.filters.bwNo");
    case "eq":
      return t(`launches.equipment.${value}` as TranslationKey);
    default:
      return naText(value);
  }
}

// «Карточка запуска»: one SKU or wave in every metric of the window.
export function CardView({ ds, f, data }: { ds: Dataset; f: LaunchFilters; data: CardData }) {
  const { row, stats: s, average } = data;
  const launch = row.launch;
  const complete = s.complete;
  const vsAverage = (
    metric: DeltaMetric,
    value: number | null,
    base: number | null,
    text: string,
  ) => {
    if (!complete || average.count === 0) return undefined;
    const d = deltaText(metric, value, base);
    return (
      <span className="flex flex-wrap items-center gap-1">
        {d && <Delta text={d.text} better={d.better} />}
        <span className="text-muted-foreground">
          {t("launches.card.vsAverage", { value: text })}
        </span>
      </span>
    );
  };
  const partial = complete ? null : t("launches.card.partial", { days: s.days });
  const tt50 = s.tt.find((x) => x.level === 50)?.day ?? null;
  const rapid14 = s.rapid[0]!;
  const funnel = [
    { key: "base", value: s.base },
    { key: "listed", value: s.listed },
    { key: "repeated", value: s.repeat2 },
    { key: "thrice", value: s.repeat3 },
  ] as const;
  const coverage = data.regions.filter(
    (r) => (r.listingPct ?? 0) * 100 >= REGION_COVERAGE_PCT,
  ).length;
  const rankedRegions = data.regions
    .filter((r) => r.listingPct !== null)
    .sort((a, b) => b.listingPct! - a.listingPct!);
  const storesHref = `/api/launches/stores?${new URLSearchParams([...filterPairs(f), ["l", launch.id]])}`;

  const metricRows: {
    group: string;
    rows: { metric: MetricKey; label?: string; value: string; note?: string; estimate?: boolean }[];
  }[] = [
    {
      group: t("launches.card.groups.listing"),
      rows: [
        {
          metric: "listingPct",
          value: pct(s.listingPct),
          note: t("launches.card.ofBase", { listed: int(s.listed), base: int(s.base) }),
        },
        {
          metric: "tt",
          value: s.tt.map((x) => (x.day === null ? "—" : int(x.day))).join(" / "),
          note: s.tt.some((x) => x.day === null) ? t("launches.card.notReached") : undefined,
        },
        {
          metric: "listingAt",
          value: s.listingAt.map((l) => (l.pct === null ? "—" : pct(l.pct))).join(" · "),
          note: s.listingAt
            .map((l) => `D+${l.day}: ${l.stores === null ? "—" : int(l.stores)}`)
            .join(" · "),
        },
        {
          metric: "peak",
          value: s.peak ? pct(s.peak.pct) : NO_DATA,
          note: s.peak ? t("launches.dayN", { n: s.peak.day }) : undefined,
        },
        {
          metric: "weighted",
          value: pct(data.weighted.pct),
          estimate: true,
          note: `${vol(data.weighted.listed, f.unit)} / ${vol(data.weighted.total, f.unit)}`,
        },
        {
          metric: "daysToStores",
          value: s.daysToStores.map((x) => (x.day === null ? "—" : int(x.day))).join(" / "),
        },
      ],
    },
    {
      group: t("launches.card.groups.repeat"),
      rows: [
        {
          metric: "repeat",
          value: pct(s.repeatPct),
          note: t("launches.card.ofListed", { count: int(s.repeat2), listed: int(s.listed) }),
        },
        ...s.rapid.map((r) => ({
          metric: "rapid" as const,
          label: `${t("launches.metric.rapid.name").split("(")[0]!.trim()} ≤${r.days}`,
          value: pct(r.pct),
          note: t("launches.card.ofEligible", { count: int(r.count), of: int(r.of) }),
        })),
        {
          metric: "medianToSecond",
          value:
            s.medianToSecond === null
              ? NO_DATA
              : t("launches.daysShort", { days: dec(s.medianToSecond) }),
        },
        { metric: "orderFrequency", value: dec(s.orderFrequency, 2) },
        {
          metric: "depth",
          value: `${vol(s.firstOrderMean, f.unit)} / ${vol(s.firstOrderMedian, f.unit)}`,
          note: `${t("launches.metric.volumePerStore.name")}: ${vol(s.volumePerStore, f.unit)}`,
        },
        {
          metric: "retention",
          value: s.retention.map((r) => pct(r.pct)).join(" / "),
          note: s.retention.map((r) => `M+${r.month}: ${int(r.count)} / ${int(r.of)}`).join(" · "),
        },
        {
          metric: "churn",
          value: pct(s.churn.pct),
          note: t("launches.card.ofEligible", { count: int(s.churn.count), of: int(s.churn.of) }),
        },
      ],
    },
    {
      group: t("launches.card.groups.volume"),
      rows: [
        { metric: "sellIn", value: vol(s.sellIn, f.unit) },
        { metric: "volume", value: vol(s.volume, f.unit) },
        ...(f.sub ? [] : [{ metric: "subDealer" as const, value: vol(s.subDealer, f.unit) }]),
        { metric: "passThrough", value: pct(s.passThrough) },
        { metric: "stockInTrade", value: vol(s.stockInTrade, f.unit), estimate: true },
        { metric: "volumePerStore", value: vol(s.volumePerStore, f.unit) },
        {
          metric: "runRate",
          value: s.runRate ? vol(s.runRate.month, f.unit) : NO_DATA,
          note: s.runRate
            ? `${vol(s.runRate.volume, f.unit)} / ${t("launches.daysShort", { days: s.runRate.days })}`
            : undefined,
        },
        {
          metric: "portfolioShare",
          value: pct(s.portfolioShare),
          note: `${vol(s.volume, f.unit)} / ${vol(s.market, f.unit)}`,
        },
        {
          metric: "familyShare",
          value: pct(s.familyShare),
          note: `${vol(s.volume, f.unit)} / ${vol(s.familyVolume, f.unit)}`,
        },
        {
          metric: "cannibalisation",
          estimate: true,
          value:
            data.cannibal?.did === null || !data.cannibal
              ? NO_DATA
              : t("launches.delta.pp", {
                  value: `${data.cannibal.did >= 0 ? "+" : "−"}${dec(Math.abs(data.cannibal.did * 100))}`,
                }),
          note: data.cannibal
            ? `${data.cannibal.related.length} SKU · P = ${t("launches.daysShort", { days: data.cannibal.days })} · ${pct(data.cannibal.listedGrowth)} vs ${pct(data.cannibal.otherGrowth)}`
            : t("launches.card.noRelated"),
        },
      ],
    },
    {
      group: t("launches.card.groups.execution"),
      rows: [
        {
          metric: "leadTime",
          value: row.leadTime === null ? NO_DATA : t("launches.daysShort", { days: row.leadTime }),
        },
        {
          metric: "regionCoverage",
          value: `${coverage} / ${data.regions.length}`,
          note:
            rankedRegions.length >= 2
              ? `${naText(cutValue(ds, "region", rankedRegions[0]!.code))} ${pct(rankedRegions[0]!.listingPct)} — ${naText(cutValue(ds, "region", rankedRegions.at(-1)!.code))} ${pct(rankedRegions.at(-1)!.listingPct)}`
              : undefined,
        },
      ],
    },
  ];

  const flags: string[] = [];
  if (row.status === "censored")
    flags.push(t("launches.card.flag.censored", { date: shortDate(ds.firstDay) }));
  if (row.status === "inFlight")
    flags.push(t("launches.card.flag.inFlight", { days: s.days, window: f.window }));
  if (launch.d0In < 0) flags.push(t("launches.card.flag.noSellIn"));
  if (launch.d0Out < 0) flags.push(t("launches.card.flag.noSellOut"));
  if (data.negatives) flags.push(t("launches.card.flag.negative", { count: data.negatives }));
  if (f.promo)
    flags.push(t("launches.card.flag.promoFilter", { name: t(`launches.mechanic.${f.promo}`) }));
  if (f.region || f.channel || f.grade || f.bw || f.eq || f.tsm || f.dr)
    flags.push(t("launches.card.flag.pointFilters"));

  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <header className="flex flex-col gap-1">
        <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
          {launchName(launch)}
          <StatusBadge
            status={row.status}
            days={row.series?.available ?? 0}
            window={f.window}
            firstDay={ds.firstDay}
          />
        </h2>
        <p className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {row.d0 && <span>{t("launches.card.d0", { date: shortDate(row.d0) })}</span>}
          {row.d0In && <span>{t("launches.card.d0In", { date: shortDate(row.d0In) })}</span>}
          {row.d0Out && <span>{t("launches.card.d0Out", { date: shortDate(row.d0Out) })}</span>}
          {row.leadTime !== null && (
            <span className="inline-flex items-center gap-0.5">
              {t("launches.card.lead", { days: row.leadTime })}
              <Info metric="leadTime" f={f} />
            </span>
          )}
        </p>
        {data.waveName && data.waveId && (
          <p className="text-sm">
            <Link
              className="text-primary underline underline-offset-2"
              href={launchesHref("/launches/card", f, { l: data.waveId })}
            >
              {t("launches.card.wave", { name: data.waveName })}
            </Link>
          </p>
        )}
        {launch.kind !== "sku" && (
          <p className="text-muted-foreground text-xs">
            {t("launches.card.skus", { list: launch.skus.map((c) => ds.skus[c]!.name).join(", ") })}
          </p>
        )}
      </header>

      <KpiRow>
        <Kpi
          label={t("launches.overview.columns.listing", { n: f.window })}
          info={<Info metric="listingPct" f={f} />}
          value={pct(s.listingPct)}
          absolute={[
            t("launches.card.ofBase", { listed: int(s.listed), base: int(s.base) }),
            partial,
          ]
            .filter(Boolean)
            .join(" · ")}
          compare={vsAverage(
            "listingPct",
            s.listingPct,
            average.listingPct,
            pct(average.listingPct),
          )}
        />
        <Kpi
          label={t("launches.compare.label.tt50")}
          info={<Info metric="tt" f={f} />}
          value={
            tt50 === null ? t("launches.card.notReached") : t("launches.daysShort", { days: tt50 })
          }
          absolute={partial ?? undefined}
          compare={vsAverage(
            "tt50",
            tt50,
            average.tt50,
            average.tt50 === null ? NO_DATA : t("launches.daysShort", { days: dec(average.tt50) }),
          )}
        />
        <Kpi
          label={t("launches.compare.label.repeatPct")}
          info={<Info metric="repeat" f={f} />}
          value={pct(s.repeatPct)}
          absolute={[
            t("launches.card.ofListed", { count: int(s.repeat2), listed: int(s.listed) }),
            partial,
          ]
            .filter(Boolean)
            .join(" · ")}
          compare={vsAverage("repeatPct", s.repeatPct, average.repeatPct, pct(average.repeatPct))}
        />
        <Kpi
          label={t("launches.compare.label.rapid14")}
          info={<Info metric="rapid" f={f} />}
          value={pct(rapid14.pct)}
          absolute={t("launches.card.ofEligible", {
            count: int(rapid14.count),
            of: int(rapid14.of),
          })}
          compare={vsAverage("rapid14", rapid14.pct, average.rapid14, pct(average.rapid14))}
        />
        <Kpi
          label={`${t("launches.compare.label.volumePerStore")}, ${unitLabel(f.unit)}`}
          info={<Info metric="volumePerStore" f={f} />}
          value={vol(s.volumePerStore, f.unit)}
          absolute={`${vol(s.volume, f.unit)} / ${int(s.listed)}`}
          compare={vsAverage(
            "volumePerStore",
            s.volumePerStore,
            average.volumePerStore,
            vol(average.volumePerStore, f.unit),
          )}
        />
        <Kpi
          label={t("launches.compare.label.passThrough")}
          info={<Info metric="passThrough" f={f} />}
          value={pct(s.passThrough)}
          absolute={`${vol(s.volume, f.unit)} / ${vol(s.sellIn, f.unit)}`}
          compare={vsAverage(
            "passThrough",
            s.passThrough,
            average.passThrough,
            pct(average.passThrough),
          )}
        />
      </KpiRow>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Block title={t("launches.card.weekly")} hint={t("launches.card.weeklyHint")}>
          <Table label={t("launches.card.weekly")}>
            <thead>
              <tr>
                <th className={cn(TH, STICKY, "z-30 text-left")}>
                  {t("launches.card.weekColumn")}
                </th>
                <th className={cn(TH, "text-right")}>{t("launches.compare.label.listingPct")}</th>
                <th className={cn(TH, "text-right")}>{t("launches.compare.label.listed")}</th>
                <th className={cn(TH, "text-right")}>
                  {t("launches.channels.levels.sellThrough")}
                </th>
                <th className={cn(TH, "text-right")}>{t("launches.channels.levels.sellIn")}</th>
              </tr>
            </thead>
            <tbody>
              {data.weeks.map((w) => (
                <tr key={w.week}>
                  <th
                    scope="row"
                    className={cn(TD, STICKY, "text-left font-normal whitespace-nowrap")}
                  >
                    {t("launches.card.week", { n: w.week })}
                    {w.days < 7 && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {t("launches.daysShort", { days: w.days })}
                      </span>
                    )}
                  </th>
                  <td className={cn(TD, NUM)}>
                    <span className="flex items-center justify-end gap-2">
                      <span className="w-16">
                        <Bar share={w.listingPct} />
                      </span>
                      {pct(w.listingPct)}
                    </span>
                  </td>
                  <td className={cn(TD, NUM)}>{int(w.listed)}</td>
                  <td className={cn(TD, NUM)}>{vol(w.volume, f.unit)}</td>
                  <td className={cn(TD, NUM)}>{vol(w.sellIn, f.unit)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Block>

        <Block
          title={t("launches.card.funnel", { window: f.window })}
          info={<Info metric="repeat" f={f} />}
        >
          <ol className="flex flex-col gap-3">
            {funnel.map((step, i) => {
              const prev = i ? funnel[i - 1]!.value : null;
              return (
                <li key={step.key} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span>{t(`launches.card.funnelSteps.${step.key}`)}</span>
                    <span className="font-semibold tabular-nums">{int(step.value)}</span>
                  </div>
                  <Bar share={s.base ? step.value / s.base : null} />
                  {i > 0 && (
                    <div className="text-muted-foreground flex justify-between text-[11px]">
                      <span>
                        {t("launches.card.ofPrev", { pct: pct(prev ? step.value / prev : null) })}
                      </span>
                      <span>
                        {t("launches.card.ofBaseShort", {
                          pct: pct(s.base ? step.value / s.base : null),
                        })}
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="text-muted-foreground text-xs">
            {t(f.sub ? "launches.metric.footnoteSub" : "launches.metric.footnote")}
          </p>
        </Block>
      </div>

      <Block title={t("launches.card.all", { window: f.window })}>
        <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
          {metricRows.map((g) => (
            <section key={g.group} className="flex min-w-0 flex-col gap-1">
              <h3 className="text-muted-foreground text-xs font-medium">{g.group}</h3>
              <dl className="divide-y">
                {g.rows.map((r, i) => (
                  <div
                    key={`${r.metric}${i}`}
                    className="flex items-start justify-between gap-3 py-1.5 text-sm"
                  >
                    <dt className="flex min-w-0 items-center gap-1">
                      <span>
                        {r.label ?? t(`launches.metric.${r.metric}.name` as TranslationKey)}
                      </span>
                      {r.estimate && <EstimateBadge />}
                      <Info metric={r.metric} f={f} />
                    </dt>
                    <dd className="text-right">
                      <span className="font-medium tabular-nums">{r.value}</span>
                      {r.note && (
                        <span className="text-muted-foreground block text-[11px]">{r.note}</span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Block>

      <Block
        title={t("launches.card.cuts", { window: f.window })}
        info={<Info metric="listingPct" f={f} />}
        actions={
          <Segmented
            label={t("launches.card.cutDim")}
            className="flex-wrap rounded-2xl"
            items={CUT_DIMS.map((dim) => ({
              key: dim,
              label: t(`launches.card.dims.${dim}`),
              href: launchesHref("/launches/card", f, {
                l: launch.id,
                cut: dim === "region" ? null : dim,
              }),
              active: data.cut === dim,
            }))}
          />
        }
      >
        <Table label={t("launches.card.cuts", { window: f.window })}>
          <thead>
            <tr>
              <th className={cn(TH, STICKY, "z-30 text-left")}>
                {t("launches.card.cutColumns.group")}
              </th>
              <th className={cn(TH, "text-right")}>{t("launches.card.cutColumns.pct")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.card.cutColumns.listed")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.card.cutColumns.base")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.card.cutColumns.repeat")}</th>
              <th
                className={cn(TH, "text-right")}
              >{`${t("launches.card.cutColumns.volume")}, ${unitLabel(f.unit)}`}</th>
            </tr>
          </thead>
          <tbody>
            {data.cuts.map((c) => (
              <tr key={c.code}>
                <th
                  scope="row"
                  className={cn(TD, STICKY, "max-w-56 truncate text-left font-normal")}
                >
                  {cutLabel(ds, data.cut, c.code)}
                </th>
                <td className={cn(TD, NUM)}>
                  <span className="flex items-center justify-end gap-2">
                    <span className="w-16">
                      <Bar share={c.listingPct} />
                    </span>
                    {pct(c.listingPct)}
                  </span>
                </td>
                <td className={cn(TD, NUM)}>{int(c.listed)}</td>
                <td className={cn(TD, NUM)}>{int(c.base)}</td>
                <td className={cn(TD, NUM)}>{pct(c.repeatPct)}</td>
                <td className={cn(TD, NUM)}>{vol(c.volume, f.unit)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Block>

      <div className="grid gap-4 lg:grid-cols-2">
        <Block
          title={t("launches.card.promo", { window: f.window })}
          hint={t("launches.card.promoHint")}
        >
          <p className="text-sm">
            {t("launches.card.promoShare", { pct: pct(data.promo.promoShare) })}
          </p>
          <ul className="flex flex-col gap-2">
            {data.promo.mechanics
              .sort((a, b) => b.volume - a.volume)
              .map((m) => (
                <li key={m.mechanic} className="flex flex-col gap-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <span>{t(`launches.mechanic.${m.mechanic}`)}</span>
                    <span className="tabular-nums">
                      {vol(m.volume, f.unit)}{" "}
                      <span className="text-muted-foreground">
                        ({pct(data.promo.total ? m.volume / data.promo.total : null)})
                      </span>
                    </span>
                  </div>
                  <Bar
                    share={data.promo.total ? m.volume / data.promo.total : null}
                    color={m.mechanic === "none" ? "var(--muted-foreground)" : undefined}
                  />
                </li>
              ))}
          </ul>
          <div className="grid grid-cols-2 gap-3 border-t pt-3">
            {(["via", "other"] as const).map((key) => {
              const g = data.promo[key];
              return (
                <div key={key} className="flex flex-col gap-0.5 text-sm">
                  <span className="text-muted-foreground text-xs">{t(`launches.card.${key}`)}</span>
                  <span className="font-semibold tabular-nums">{int(g.stores)}</span>
                  <span className="text-xs">
                    {t("launches.card.viaRepeat", {
                      pct: pct(g.stores ? g.repeat / g.stores : null),
                      count: int(g.repeat),
                      stores: int(g.stores),
                    })}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {t("launches.card.viaBw", { pct: pct(g.stores ? g.bw / g.stores : null) })}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-muted-foreground text-xs">{t("launches.card.viaHint")}</p>
        </Block>

        <div className="flex flex-col gap-4">
          <Block title={t("launches.card.stores")} hint={t("launches.card.storesHint")}>
            <p>
              <a
                href={storesHref}
                download
                className="text-primary inline-flex items-center gap-1.5 text-sm underline underline-offset-2"
              >
                <Download className="size-4" />
                {t("launches.card.storesDownload", { count: int(data.stores) })}
              </a>
            </p>
          </Block>
          <Block title={t("launches.card.flags")}>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {(flags.length ? flags : [t("launches.card.flag.none")]).map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          </Block>
        </div>
      </div>
    </div>
  );
}
