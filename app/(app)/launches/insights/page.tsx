import { LaunchesEmpty } from "@/components/launches/empty";
import { FilterBar } from "@/components/launches/filter-bar";
import { InsightsControls, InsightsHeader, InsightsView } from "@/components/launches/insights";
import { Card, CardDescription } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import {
  dayIso,
  findLaunch,
  launchD0,
  launchSeries,
  listLaunches,
} from "@/modules/launches/compute";
import { activeNarrowing, DEFAULT_FILTERS, one } from "@/modules/launches/filters";
import { defaultInsightLaunch, insightsOf } from "@/modules/launches/insights";

import { launchPage } from "../data";

// «Главное»: one launch in a few big pictures, each answering one plain question.
export default async function LaunchInsightsPage({
  searchParams,
}: PageProps<"/launches/insights">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const asked = one(params, "l");
  const launch = (asked ? findLaunch(ds, asked) : null) ?? defaultInsightLaunch(ctx);
  if (!launch)
    return (
      <Card>
        <CardDescription>{t("launches.empty.noLaunches")}</CardDescription>
      </Card>
    );
  const { skus, cohorts } = listLaunches(ds);
  const data = insightsOf(ctx, launch);
  const d0 = launchD0(launch, f.d0);
  const more = (["d0", "unit", "cens", "sub"] as const).filter((k) => f[k] !== DEFAULT_FILTERS[k]);
  return (
    <>
      <InsightsControls
        f={f}
        launch={launch}
        waves={cohorts}
        skus={skus}
        available={(l) => launchSeries(ctx, l)?.available ?? 0}
        filtersSet={activeNarrowing(f).length + more.length}
        filters={
          <FilterBar
            path="/launches/insights"
            f={f}
            ds={ds}
            query={query}
            keep={{ l: launch.id }}
            hideWindow
          />
        }
      />
      <InsightsHeader data={data} d0={d0 >= 0 ? dayIso(ds, d0) : null} />
      <InsightsView f={f} data={data} />
    </>
  );
}
