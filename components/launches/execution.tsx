import Link from "next/link";

import { Segmented } from "@/components/ui/segmented";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CutRow } from "@/modules/launches/compute";
import type { Dataset } from "@/modules/launches/dataset";
import { launchesHref, type LaunchFilters } from "@/modules/launches/filters";
import { REGION_COVERAGE_PCT } from "@/modules/launches/rules";
import { dec, int, launchName, pct, unitLabel, vol } from "@/modules/launches/texts";
import type { executionView, LaunchRow } from "@/modules/launches/views";

import { cutLabel } from "./card";
import { Block, heat, Info, NUM, STICKY, Table, TD, TH } from "./parts";

const TOP = 20;

const place = (rows: CutRow[], value: (r: CutRow) => number | null) => {
  const values = rows.map(value).filter((v): v is number => v !== null);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (r: CutRow) => {
    const v = value(r);
    return v === null || max === min ? null : (v - min) / (max - min);
  };
};

function Ranking({
  ds,
  f,
  dim,
  rows,
  absolute,
  showAll,
  hrefAll,
}: {
  ds: Dataset;
  f: LaunchFilters;
  dim: "tsm" | "dr";
  rows: CutRow[];
  absolute: boolean;
  showAll: boolean;
  hrefAll: string;
}) {
  const sorted = [...rows].sort((a, b) =>
    absolute ? b.listed - a.listed : (b.listingPct ?? -1) - (a.listingPct ?? -1) || b.base - a.base,
  );
  const shown = showAll ? sorted : sorted.slice(0, TOP);
  const max = Math.max(1, ...rows.map((r) => r.listed));
  return (
    <Block
      title={t(`launches.execution.${dim}`)}
      info={<Info metric="ranking" f={f} />}
      hint={t("launches.execution.top", { shown: shown.length, total: rows.length })}
    >
      <ol className="flex flex-col gap-2">
        {shown.map((r, i) => {
          const share = absolute ? r.listed / max : (r.listingPct ?? 0);
          return (
            <li
              key={r.code}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-2 text-sm"
            >
              <span className="text-muted-foreground text-xs tabular-nums">{i + 1}</span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="truncate">{cutLabel(ds, dim, r.code)}</span>
                  <span className="text-muted-foreground shrink-0 text-[11px]">
                    {t("launches.execution.points", { count: int(r.base) })}
                  </span>
                </span>
                <span className="bg-muted block h-1.5 overflow-hidden rounded-full" aria-hidden>
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${share * 100}%`, background: "var(--series-1)" }}
                  />
                </span>
              </span>
              <span className="text-right text-xs tabular-nums">
                <span className="block font-medium">
                  {absolute ? int(r.listed) : pct(r.listingPct)}
                </span>
                <span className="text-muted-foreground">
                  {absolute ? pct(r.listingPct) : `${int(r.listed)} / ${int(r.base)}`} · R{" "}
                  {pct(r.repeatPct)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {!showAll && rows.length > TOP && (
        <Link
          href={hrefAll}
          replace
          scroll={false}
          className="text-primary w-fit text-sm underline underline-offset-2"
        >
          {t("launches.execution.showAll", { count: rows.length })}
        </Link>
      )}
    </Block>
  );
}

export function ExecutionView({
  ds,
  f,
  row,
  data,
  absolute,
  all,
}: {
  ds: Dataset;
  f: LaunchFilters;
  row: LaunchRow;
  data: ReturnType<typeof executionView>;
  absolute: boolean;
  all: string | null;
}) {
  const keep = { l: row.launch.id, abs: absolute ? "1" : null, all };
  const pctPlace = place(data.regions, (r) => r.listingPct);
  const repeatPlace = place(data.regions, (r) => r.repeatPct);
  const perStore = (r: CutRow) => (r.listed ? r.volume / r.listed : null);
  const perStorePlace = place(data.regions, perStore);
  const gap =
    data.best && data.worst && data.best !== data.worst
      ? t("launches.execution.gap", {
          value: t("launches.delta.pp", {
            value: dec(((data.best.listingPct ?? 0) - (data.worst.listingPct ?? 0)) * 100),
          }),
          best: cutLabel(ds, "region", data.best.code),
          worst: cutLabel(ds, "region", data.worst.code),
        })
      : null;
  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <p className="text-muted-foreground max-w-3xl text-sm">
        {launchName(row.launch)} · {t("launches.execution.intro")}
      </p>
      <Block
        title={t("launches.execution.matrix", { window: f.window })}
        info={<Info metric="regionCoverage" f={f} />}
        hint={[
          t("launches.execution.coverage", {
            pct: `${REGION_COVERAGE_PCT} %`,
            count: data.covered,
            total: data.regions.length,
          }),
          gap,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <Table label={t("launches.execution.matrix", { window: f.window })}>
          <thead>
            <tr>
              <th className={cn(TH, STICKY, "z-30 text-left")}>
                {t("launches.execution.columns.region")}
              </th>
              <th className={cn(TH, "text-right")}>{t("launches.execution.columns.pct")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.execution.columns.listed")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.execution.columns.base")}</th>
              <th className={cn(TH, "text-right")}>{t("launches.execution.columns.repeat")}</th>
              <th
                className={cn(TH, "text-right")}
              >{`${t("launches.execution.columns.volume")}, ${unitLabel(f.unit)}`}</th>
              <th className={cn(TH, "text-right")}>{t("launches.execution.columns.perStore")}</th>
            </tr>
          </thead>
          <tbody>
            {[...data.regions]
              .sort((a, b) => (b.listingPct ?? -1) - (a.listingPct ?? -1))
              .map((r) => (
                <tr key={r.code}>
                  <th scope="row" className={cn(TD, STICKY, "text-left font-normal")}>
                    {cutLabel(ds, "region", r.code)}
                  </th>
                  <td className={cn(TD, NUM)} style={heat(pctPlace(r))}>
                    {pct(r.listingPct)}
                  </td>
                  <td className={cn(TD, NUM)}>{int(r.listed)}</td>
                  <td className={cn(TD, NUM)}>{int(r.base)}</td>
                  <td className={cn(TD, NUM)} style={heat(repeatPlace(r))}>
                    {pct(r.repeatPct)}
                  </td>
                  <td className={cn(TD, NUM)}>{vol(r.volume, f.unit)}</td>
                  <td className={cn(TD, NUM)} style={heat(perStorePlace(r))}>
                    {vol(perStore(r), f.unit)}
                  </td>
                </tr>
              ))}
          </tbody>
        </Table>
      </Block>
      <Segmented
        className="self-start"
        label={t("launches.execution.tsm")}
        items={[
          {
            key: "norm",
            label: t("launches.execution.normalized"),
            href: launchesHref("/launches/execution", f, { ...keep, abs: null }),
            active: !absolute,
          },
          {
            key: "abs",
            label: t("launches.execution.absolute"),
            href: launchesHref("/launches/execution", f, { ...keep, abs: "1" }),
            active: absolute,
          },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {(["tsm", "dr"] as const).map((dim) => (
          <Ranking
            key={dim}
            ds={ds}
            f={f}
            dim={dim}
            rows={data[dim]}
            absolute={absolute}
            showAll={all === dim}
            hrefAll={launchesHref("/launches/execution", f, { ...keep, all: dim })}
          />
        ))}
      </div>
    </div>
  );
}
