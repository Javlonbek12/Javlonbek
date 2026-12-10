import { LaunchTabs } from "@/components/launches/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { t } from "@/lib/i18n";
import { requireModule } from "@/modules/core/access/guard";
import { launchDataset } from "@/modules/launches/load";
import { canUploadLaunches } from "@/modules/launches/service";
import { shortDate } from "@/modules/launches/texts";

// «Запуски SKU»: the title, the days the data covers and the tabs. For whoever has «Аналитика
// Connect».
export default async function LaunchesLayout({ children }: LayoutProps<"/launches">) {
  const user = await requireModule("connect");
  const ds = await launchDataset();
  const monthEnd = ds
    ? new Date(Date.UTC(+ds.lastDay.slice(0, 4), +ds.lastDay.slice(5, 7), 0))
        .toISOString()
        .slice(0, 10)
    : null;
  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <PageHeader title={t("launches.title")} hint={t("launches.intro")} hintClassName="max-w-3xl">
        {ds && (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {t("launches.dataRange", { from: shortDate(ds.firstDay), to: shortDate(ds.lastDay) })}
            {monthEnd && ds.lastDay < monthEnd && (
              <span className="inline-flex rounded border border-amber-500 px-1.5 py-px text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {t("launches.status.incomplete")}
              </span>
            )}
          </span>
        )}
      </PageHeader>
      <LaunchTabs canUpload={canUploadLaunches(user)} />
      {children}
    </div>
  );
}
