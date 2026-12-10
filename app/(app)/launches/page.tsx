import { LaunchesEmpty } from "@/components/launches/empty";
import { FilterBar } from "@/components/launches/filter-bar";
import { OverviewView } from "@/components/launches/overview";
import { Card, CardDescription } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { one } from "@/modules/launches/filters";
import { GRID_COLUMNS, sortGrid, type GridColumn } from "@/modules/launches/grid";
import { average, launchRows, matureAverage } from "@/modules/launches/views";

import { launchPage } from "./data";

// «Все запуски»: the portfolio in four tiles and the grid of every launch (SKUs or waves).
export default async function LaunchesPage({ searchParams }: PageProps<"/launches">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const view = one(params, "view") === "cohort" ? "cohort" : "sku";
  const sortParam = one(params, "sort");
  const sort = (GRID_COLUMNS as readonly string[]).includes(sortParam ?? "")
    ? (sortParam as GridColumn)
    : null;
  const dir = one(params, "dir") === "asc" ? "asc" : "desc";
  const rows = launchRows(ctx, view);
  const hasMature = ds.skus.some((s) => s.censored);
  return (
    <>
      <FilterBar
        path="/launches"
        f={f}
        ds={ds}
        query={query}
        keep={{ view: view === "cohort" ? "cohort" : null, sort, dir: sort ? dir : null }}
      />
      {rows.length === 0 ? (
        <Card>
          <CardDescription>
            {ds.waves.length ? t("launches.empty.filtered") : t("launches.empty.noLaunches")}
          </CardDescription>
        </Card>
      ) : (
        <OverviewView
          ds={ds}
          f={f}
          rows={sortGrid(rows, sort, dir)}
          view={view}
          sort={sort}
          dir={dir}
          average={average(rows)}
          mature={hasMature ? matureAverage(ctx) : null}
        />
      )}
    </>
  );
}
