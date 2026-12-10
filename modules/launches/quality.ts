import { dayIso, launchSeries, listLaunches, type Context } from "./compute";
import { TEXT_COLUMNS, type TextColumn } from "./rules";
import type { LaunchMonthRow } from "./service";

// «Качество данных» (spec §9): what the uploaded files hold and what in them needs a look.

const monthEnd = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
const nextMonth = (month: string) => {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 1));
  return d.toISOString().slice(0, 7);
};

export function qualityView(ctx: Context | null, months: LaunchMonthRow[]) {
  const ordered = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const total = ordered.reduce(
    (t, m) => ({
      rows: t.rows + m.rows,
      qty: t.qty + m.qty,
      sellIn: t.sellIn + m.sellIn,
      badDates: t.badDates + m.badDates,
      badQty: t.badQty + m.badQty,
      otherMonth: t.otherMonth + m.otherMonth,
      negatives: t.negatives + m.negatives,
    }),
    { rows: 0, qty: 0, sellIn: 0, badDates: 0, badQty: 0, otherMonth: 0, negatives: 0 },
  );
  const notGiven = TEXT_COLUMNS.map((column) => {
    const count = ordered.reduce((t, m) => t + (m.notGiven[column as TextColumn] ?? 0), 0);
    return { column, count, share: total.rows ? count / total.rows : 0 };
  });
  // Months missing between the first and the last.
  const gaps: string[] = [];
  for (let i = 1; i < ordered.length; i++)
    for (let m = nextMonth(ordered[i - 1]!.month); m < ordered[i]!.month; m = nextMonth(m))
      gaps.push(m);
  const last = ordered.at(-1);
  const incomplete = last && last.lastDay < monthEnd(last.month) ? last : null;
  if (!ctx) return { months: ordered, total, notGiven, gaps, incomplete, data: null };
  const { ds } = ctx;
  const { skus, censored } = listLaunches(ds);
  return {
    months: ordered,
    total,
    notGiven,
    gaps,
    incomplete,
    data: {
      firstDay: ds.firstDay,
      lastDay: ds.lastDay,
      stores: ds.dims.store.length,
      skus: ds.dims.sku.length,
      sellInOnly: ds.skus.filter((s) => s.sellIn !== 0 && s.sellOut === 0).map((s) => s.name),
      sellOutOnly: ds.skus.filter((s) => s.sellOut !== 0 && s.sellIn === 0).map((s) => s.name),
      censored: censored.map((l) => l.name),
      inFlight: skus
        .map((l) => ({ launch: l, series: launchSeries(ctx, l) }))
        .filter(({ series }) => !series || series.available < ctx.f.window)
        .map(({ launch, series }) => ({
          name: launch.name,
          d0: dayIso(ds, launch.d0All),
          days: series?.available ?? 0,
        })),
      unknownChannels: ds.quality.unknownChannels,
      storesWithNames: ds.quality.storesWithNames,
      namesWithStores: ds.quality.namesWithStores,
    },
  };
}
