import { t } from "@/lib/i18n";
import { sortedQuery } from "@/lib/url-query";
import { requireModule } from "@/modules/core/access/guard";
import {
  dayIso,
  findLaunch,
  launchD0,
  launchSeries,
  listLaunches,
  type Context,
  type Launch,
} from "@/modules/launches/compute";
import { one, readFilters, type Params } from "@/modules/launches/filters";
import { launchContext, launchDataset } from "@/modules/launches/load";
import { canUploadLaunches } from "@/modules/launches/service";

// What every page of «Запуски SKU» starts from: the person (the section comes with «Аналитика
// Connect»), the filters of the address, the data in memory and the context counted for them.
export async function launchPage(searchParams: Promise<Params>) {
  const user = await requireModule("connect");
  const params = await searchParams;
  const f = readFilters(params);
  const ds = await launchDataset();
  return {
    user,
    params,
    f,
    ds,
    ctx: ds ? launchContext(ds, f) : null,
    query: sortedQuery(params),
    canUpload: canUploadLaunches(user),
  };
}

// The launch of a page of one launch: the one in the address, else the latest launch whose
// window is complete (else the latest).
export function pickLaunch(ctx: Context, params: Params): Launch | null {
  const asked = one(params, "l");
  const found = asked ? findLaunch(ctx.ds, asked) : null;
  if (found) return found;
  const { skus } = listLaunches(ctx.ds);
  const done = [...skus]
    .reverse()
    .find((l) => (launchSeries(ctx, l)?.available ?? 0) >= ctx.f.window);
  return done ?? skus.at(-1) ?? null;
}

export function pickerGroups(ctx: Context) {
  const { skus, cohorts, censored } = listLaunches(ctx.ds);
  return {
    groups: [
      { group: t("launches.card.groupWaves"), items: cohorts },
      { group: t("launches.card.groupSkus"), items: skus },
      { group: t("launches.card.groupMature"), items: censored },
    ],
    dayOf: (l: Launch) => {
      const d0 = launchD0(l, ctx.f.d0);
      return d0 >= 0 ? dayIso(ctx.ds, d0) : null;
    },
  };
}
