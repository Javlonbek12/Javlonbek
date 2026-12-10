import { CompareViewBlock } from "@/components/launches/compare";
import { LaunchesEmpty } from "@/components/launches/empty";
import { FilterBar } from "@/components/launches/filter-bar";
import { t } from "@/lib/i18n";
import { CURVE_METRICS, type CurveMetric } from "@/modules/launches/compute";
import { one } from "@/modules/launches/filters";
import { MAX_CURVE_DAYS, MAX_COMPARE, WINDOWS } from "@/modules/launches/rules";
import { conclusions } from "@/modules/launches/texts";
import {
  compareView,
  defaultSelection,
  panelCurves,
  panelsOf,
  type Panel,
} from "@/modules/launches/views";

import { launchPage } from "../data";

// «Сравнение»: up to six launches by day of life against a baseline.
export default async function LaunchComparePage({ searchParams }: PageProps<"/launches/compare">) {
  const { f, ds, ctx, params, query, canUpload } = await launchPage(searchParams);
  if (!ds || !ctx) return <LaunchesEmpty canUpload={canUpload} />;
  const given = [params.l ?? []].flat().filter(Boolean).slice(0, MAX_COMPARE);
  const ids = given.length ? given : defaultSelection(ctx);
  const cw = Number(one(params, "cw"));
  const windowParam = (WINDOWS as readonly number[]).includes(cw)
    ? Math.min(cw, MAX_CURVE_DAYS)
    : null;
  const m = one(params, "m");
  const metric = (CURVE_METRICS as readonly string[]).includes(m ?? "")
    ? (m as CurveMetric)
    : "listingPct";
  const view = compareView(ctx, {
    ids,
    baseline: one(params, "base"),
    window: windowParam,
    metric,
  });
  const panelTitle = (p: Panel) =>
    p.kind === "region"
      ? p.value
      : p.kind === "channel"
        ? t("launches.compare.panel.cc")
        : p.kind === "grade"
          ? t("launches.compare.panel.xl")
          : t(p.value === "yes" ? "launches.compare.panel.bwYes" : "launches.compare.panel.bwNo");
  const curves = view.selected.map((s) => ({
    id: s.launch.id,
    panels: s.row.series ? panelCurves(ctx, s.row.series, view.window) : [],
  }));
  const panels = panelsOf(ctx).map((panel, p) => ({
    panel,
    title: panelTitle(panel),
    curves: curves.map((c) => ({ id: c.id, values: c.panels[p] ?? [] })),
  }));
  return (
    <>
      <FilterBar
        path="/launches/compare"
        f={f}
        ds={ds}
        query={query}
        hideWindow
        keep={{
          l: given.length ? given : null,
          base: one(params, "base"),
          cw: windowParam ? String(windowParam) : null,
          m: metric === "listingPct" ? null : metric,
        }}
      />
      <CompareViewBlock
        ds={ds}
        f={f}
        view={view}
        ids={view.selected.map((s) => s.launch.id)}
        windowParam={windowParam}
        panels={panels}
        conclusions={conclusions(view, f.unit)}
        query={query}
      />
    </>
  );
}
