import { CardView } from "@/components/launches/card";
import { LaunchesEmpty } from "@/components/launches/empty";
import { FilterBar } from "@/components/launches/filter-bar";
import { LaunchPicker } from "@/components/launches/launch-picker";
import { Card, CardDescription } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import {
  CUT_DIMS,
  cuts,
  findLaunch,
  ROW,
  rowsOf,
  windowStats,
  type CutDim,
} from "@/modules/launches/compute";
import { one } from "@/modules/launches/filters";
import { launchName } from "@/modules/launches/texts";
import {
  average,
  cannibalisation,
  launchRow,
  launchRows,
  promoStats,
  weekly,
  weightedDistribution,
} from "@/modules/launches/views";

import { launchPage, pickerGroups, pickLaunch } from "../data";

// «Карточка запуска»: one SKU or wave in every metric of the window.
export default async function LaunchCardPage({ searchParams }: PageProps<"/launches/card">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const launch = pickLaunch(ctx, params);
  const cutParam = one(params, "cut");
  const cut = (CUT_DIMS as readonly string[]).includes(cutParam ?? "")
    ? (cutParam as CutDim)
    : "region";
  const picker = pickerGroups(ctx);
  const bar = (
    <FilterBar
      path="/launches/card"
      f={f}
      ds={ds}
      query={query}
      keep={{ l: launch?.id ?? null, cut: cut === "region" ? null : cut }}
    />
  );
  const row = launch ? launchRow(ctx, launch) : null;
  if (!launch || !row?.series)
    return (
      <>
        {bar}
        <Card>
          <CardDescription>{t("launches.empty.noLaunches")}</CardDescription>
        </Card>
      </>
    );
  const series = row.series;
  const stats = windowStats(ctx, series, f.window);
  // Returns in the window: rows of the launch with a minus.
  let negatives = 0;
  const rows = rowsOf(ds, launch.skus);
  const n = Math.min(f.window, series.available);
  for (let r = 0; r < rows.length; r++) {
    const i = rows[r]!;
    const k = ds.cols.day[i]! - series.d0;
    if (k >= 0 && k < n && ctx.rowClass[i] === ROW.retail && ds.cols.qty[i]! < 0) negatives++;
  }
  const cutRows = cuts(ctx, series, f.window, cut);
  const wave = launch.kind === "sku" && launch.wave ? findLaunch(ds, launch.wave) : null;
  return (
    <>
      {bar}
      <LaunchPicker
        path="/launches/card"
        f={f}
        current={launch.id}
        launches={picker.groups}
        dayOf={picker.dayOf}
        query={query}
        keep={{ cut: cut === "region" ? null : cut }}
      />
      <CardView
        ds={ds}
        f={f}
        data={{
          row,
          stats,
          average: average(launchRows(ctx, launch.kind === "cohort" ? "cohort" : "sku")),
          weeks: weekly(series, f.window),
          weighted: weightedDistribution(ctx, series, f.window),
          cannibal: cannibalisation(ctx, series, f.window),
          promo: promoStats(ctx, series, f.window),
          cut,
          cuts: cutRows,
          regions: cut === "region" ? cutRows : cuts(ctx, series, f.window, "region"),
          stores: stats.listed,
          negatives,
          waveName: wave ? launchName(wave) : null,
          waveId: wave?.id ?? null,
        }}
      />
    </>
  );
}
