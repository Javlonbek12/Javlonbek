import { attachmentDisposition } from "@/lib/content-disposition";
import { t, type TranslationKey } from "@/lib/i18n";
import { withLocale } from "@/lib/i18n/server";
import { getUserFromRequest } from "@/modules/core/auth/request-user";
import { getUserToday } from "@/modules/core/settings/service";
import { findLaunch, launchSeries } from "@/modules/launches/compute";
import { storesCsv } from "@/modules/launches/export";
import { readFilters } from "@/modules/launches/filters";
import { describeFilters } from "@/modules/launches/labels";
import { launchContext, launchDataset } from "@/modules/launches/load";
import { canSeeLaunches } from "@/modules/launches/service";
import { launchName, shortDate, unitLabel } from "@/modules/launches/texts";
import { storeList } from "@/modules/launches/views";

// GET /api/launches/stores?l=<launch>&<filters> — every point that listed the launch in the
// window, as CSV, with a header naming the launch, the filters and the date.
export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!canSeeLaunches(user)) return Response.json({ error: "forbidden" }, { status: 403 });
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  return withLocale(user.locale, async () => {
    const ds = await launchDataset();
    if (!ds) return Response.json({ error: "empty" }, { status: 404 });
    const launch = params.l ? findLaunch(ds, params.l) : null;
    if (!launch) return Response.json({ error: "launch" }, { status: 404 });
    const f = readFilters(params);
    const ctx = launchContext(ds, f);
    const series = launchSeries(ctx, launch);
    if (!series) return Response.json({ error: "no data" }, { status: 404 });
    const today = await getUserToday(user.id);
    const header = [
      t("launches.export.storesTitle", { name: launchName(launch), window: f.window }),
      t("launches.export.filters", { list: describeFilters(f) }),
      t("launches.export.unit", { unit: unitLabel(f.unit) }),
      t("launches.export.date", {
        date: shortDate(today),
        from: shortDate(ds.firstDay),
        to: shortDate(ds.lastDay),
      }),
    ];
    const body = storesCsv(storeList(ctx, series, f.window), f, header, {
      channel: (group) => t(`launches.channel.${group}` as TranslationKey),
    });
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": attachmentDisposition(
          `${launchName(launch)} D+${f.window} ${today}.csv`,
        ),
        "Cache-Control": "private, no-store",
      },
    });
  });
}
