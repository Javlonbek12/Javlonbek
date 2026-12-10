import { LaunchesEmpty } from "@/components/launches/empty";
import { ExecutionView } from "@/components/launches/execution";
import { FilterBar } from "@/components/launches/filter-bar";
import { LaunchPicker } from "@/components/launches/launch-picker";
import { Card, CardDescription } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { one } from "@/modules/launches/filters";
import { executionView, launchRow } from "@/modules/launches/views";

import { launchPage, pickerGroups, pickLaunch } from "../data";

// «Исполнение»: regions × metrics and the TSM / DR rankings of one launch.
export default async function LaunchExecutionPage({
  searchParams,
}: PageProps<"/launches/execution">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const launch = pickLaunch(ctx, params);
  const row = launch ? launchRow(ctx, launch) : null;
  const picker = pickerGroups(ctx);
  const absolute = one(params, "abs") === "1";
  const allParam = one(params, "all");
  const all = allParam === "tsm" || allParam === "dr" ? allParam : null;
  const keep = { abs: absolute ? "1" : null, all };
  return (
    <>
      <FilterBar
        path="/launches/execution"
        f={f}
        ds={ds}
        query={query}
        keep={{ l: launch?.id ?? null, ...keep }}
      />
      {launch && row?.series ? (
        <>
          <LaunchPicker
            path="/launches/execution"
            f={f}
            current={launch.id}
            launches={picker.groups}
            dayOf={picker.dayOf}
            query={query}
            keep={keep}
          />
          <ExecutionView
            ds={ds}
            f={f}
            row={row}
            data={executionView(ctx, row.series, f.window)}
            absolute={absolute}
            all={all}
          />
        </>
      ) : (
        <Card>
          <CardDescription>{t("launches.empty.noLaunches")}</CardDescription>
        </Card>
      )}
    </>
  );
}
