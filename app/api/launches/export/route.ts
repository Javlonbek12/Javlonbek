import { describeFilters } from "@/modules/launches/labels";
import { attachmentDisposition } from "@/lib/content-disposition";
import { t } from "@/lib/i18n";
import { withLocale } from "@/lib/i18n/server";
import { getUserFromRequest } from "@/modules/core/auth/request-user";
import { getUserToday } from "@/modules/core/settings/service";
import { gridCsv, gridXlsx } from "@/modules/launches/export";
import { readFilters } from "@/modules/launches/filters";
import { GRID_COLUMNS, sortGrid, type GridColumn } from "@/modules/launches/grid";
import { launchContext, launchDataset } from "@/modules/launches/load";
import { canSeeLaunches } from "@/modules/launches/service";
import { shortDate, unitLabel } from "@/modules/launches/texts";
import { launchRows } from "@/modules/launches/views";

// GET /api/launches/export?format=xlsx|csv&view=cohort&sort=…&dir=…&<filters> — the launch grid
// of «Все запуски» as shown, with a header naming the filters and the date.
export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!canSeeLaunches(user)) return Response.json({ error: "forbidden" }, { status: 403 });
  const search = new URL(request.url).searchParams;
  const params = Object.fromEntries(search.entries());
  return withLocale(user.locale, async () => {
    const ds = await launchDataset();
    if (!ds) return Response.json({ error: "empty" }, { status: 404 });
    const f = readFilters(params);
    const ctx = launchContext(ds, f);
    const view = params.view === "cohort" ? "cohort" : "sku";
    const sort = (GRID_COLUMNS as readonly string[]).includes(params.sort ?? "")
      ? (params.sort as GridColumn)
      : null;
    const rows = sortGrid(launchRows(ctx, view), sort, params.dir === "asc" ? "asc" : "desc");
    const today = await getUserToday(user.id);
    const header = [
      t("launches.export.title"),
      t("launches.export.filters", { list: describeFilters(f) }),
      t("launches.export.window", {
        window: f.window,
        d0: t(f.d0 === "out" ? "launches.filters.d0Out" : "launches.filters.d0In"),
      }),
      t("launches.export.unit", { unit: unitLabel(f.unit) }),
      t("launches.export.date", {
        date: shortDate(today),
        from: shortDate(ds.firstDay),
        to: shortDate(ds.lastDay),
      }),
    ];
    const name = `${t("launches.export.title")} ${today}`;
    if (params.format === "csv")
      return new Response(gridCsv(rows, f, header), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": attachmentDisposition(`${name}.csv`),
          "Cache-Control": "private, no-store",
        },
      });
    return new Response(new Uint8Array(await gridXlsx(rows, f, header)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": attachmentDisposition(`${name}.xlsx`),
        "Cache-Control": "private, no-store",
      },
    });
  });
}
