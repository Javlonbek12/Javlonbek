import { ChannelsView } from "@/components/launches/channels";
import { LaunchesEmpty } from "@/components/launches/empty";
import { FilterBar } from "@/components/launches/filter-bar";
import { LaunchPicker } from "@/components/launches/launch-picker";
import { Card, CardDescription } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { channelView, launchRow } from "@/modules/launches/views";

import { launchPage, pickerGroups, pickLaunch } from "../data";

// «Каналы и уровни»: sell-in → sub-dealer → sell-through → stock in trade of one launch.
export default async function LaunchChannelsPage({
  searchParams,
}: PageProps<"/launches/channels">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const launch = pickLaunch(ctx, params);
  const row = launch ? launchRow(ctx, launch) : null;
  const picker = pickerGroups(ctx);
  return (
    <>
      <FilterBar
        path="/launches/channels"
        f={f}
        ds={ds}
        query={query}
        keep={{ l: launch?.id ?? null }}
      />
      {launch && row?.series ? (
        <>
          <LaunchPicker
            path="/launches/channels"
            f={f}
            current={launch.id}
            launches={picker.groups}
            dayOf={picker.dayOf}
            query={query}
          />
          <ChannelsView f={f} row={row} data={channelView(ctx, row.series, f.window)} />
        </>
      ) : (
        <Card>
          <CardDescription>{t("launches.empty.noLaunches")}</CardDescription>
        </Card>
      )}
    </>
  );
}
