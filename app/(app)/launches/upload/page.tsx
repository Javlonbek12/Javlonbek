import { Download } from "lucide-react";

import { Block, NUM, STICKY, Table, TD, TH } from "@/components/launches/parts";
import { LaunchUploadForm } from "@/components/launches/upload-form";
import { Card, CardDescription } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { dateFormat, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { requireModule } from "@/modules/core/access/guard";
import { getSettings } from "@/modules/core/settings/service";
import { COLUMNS } from "@/modules/launches/rules";
import {
  canUploadLaunches,
  launchMonths,
  launchSource,
  MAX_FILE_MB,
} from "@/modules/launches/service";
import { int, shortDate } from "@/modules/launches/texts";

import { deleteLaunchMonthAction, uploadLaunchFileAction } from "../actions";

// «Загрузка данных»: which export, the form (several months at once, sent one by one), the
// months loaded and the last file as it was uploaded.
export default async function LaunchUploadPage({ searchParams }: PageProps<"/launches/upload">) {
  const user = await requireModule("connect");
  const [params, months, source, { timezone }] = await Promise.all([
    searchParams,
    launchMonths(),
    launchSource(),
    getSettings(user.id),
  ]);
  const canUpload = canUploadLaunches(user);
  const when = dateFormat({
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  const monthName = (m: string) =>
    dateFormat({ month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${m}-01T00:00:00Z`),
    );
  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <Block title={t("launches.upload.title")} hint={t("launches.upload.intro")}>
        {params.deleted && (
          <p role="status" className="rounded-md bg-emerald-500/10 p-2 text-sm">
            {t("launches.upload.deleted")}
          </p>
        )}
        {canUpload ? (
          <LaunchUploadForm action={uploadLaunchFileAction} maxMb={MAX_FILE_MB} />
        ) : (
          <CardDescription>{t("launches.upload.readonly")}</CardDescription>
        )}
        <details className="text-sm">
          <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer text-xs underline underline-offset-2">
            {t("launches.upload.columnsTitle")}
          </summary>
          <ul className="text-muted-foreground mt-2 grid gap-x-6 text-xs sm:grid-cols-2">
            {Object.values(COLUMNS).map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </details>
        {source && canUpload && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Download className="text-muted-foreground size-4" />
            <a
              className="text-primary underline underline-offset-2"
              href="/api/launches/source"
              download
            >
              {t("launches.upload.last")}: {source.source.fileName}
            </a>
            <span className="text-muted-foreground text-xs">{t("launches.upload.lastHint")}</span>
          </p>
        )}
      </Block>

      <Block title={t("launches.upload.months")}>
        {months.length === 0 ? (
          <Card className="border-none p-0 shadow-none md:p-0">
            <CardDescription>{t("launches.upload.noMonths")}</CardDescription>
          </Card>
        ) : (
          <Table label={t("launches.upload.months")}>
            <thead>
              <tr>
                <th className={cn(TH, STICKY, "z-30 text-left")}>
                  {t("launches.quality.columns.month")}
                </th>
                <th className={cn(TH, "text-left")}>{t("launches.quality.columns.file")}</th>
                <th className={cn(TH, "text-right")}>{t("launches.quality.columns.rows")}</th>
                <th className={cn(TH, "text-right")}>{t("launches.quality.columns.days")}</th>
                <th className={cn(TH, "text-right")}>{t("launches.quality.columns.badDates")}</th>
                <th className={cn(TH, "text-left")}>{t("launches.quality.columns.uploaded")}</th>
                {canUpload && <th className={TH} />}
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}>
                  <th
                    scope="row"
                    className={cn(TD, STICKY, "text-left font-medium whitespace-nowrap")}
                  >
                    {monthName(m.month)}
                  </th>
                  <td className={cn(TD, "max-w-64 truncate")} title={m.fileName}>
                    {m.fileName}
                  </td>
                  <td className={cn(TD, NUM)}>{int(m.rows)}</td>
                  <td className={cn(TD, NUM)}>
                    {shortDate(m.firstDay)} – {shortDate(m.lastDay)}
                  </td>
                  <td className={cn(TD, NUM)}>{int(m.badDates)}</td>
                  <td className={cn(TD, "text-muted-foreground text-xs whitespace-nowrap")}>
                    {[when.format(m.createdAt), m.user].filter(Boolean).join(" · ")}
                  </td>
                  {canUpload && (
                    <td className={cn(TD, "text-right")}>
                      <ConfirmAction
                        label={t("launches.upload.delete")}
                        title={t("launches.upload.deleteConfirm", { month: monthName(m.month) })}
                        confirm={t("launches.upload.delete")}
                        action={deleteLaunchMonthAction}
                        hidden={{ month: m.month }}
                        align="right"
                        floating
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Block>
    </div>
  );
}
