import { LaunchesEmpty } from "@/components/launches/empty";
import { Block, NUM, STICKY, Table, TD, TH } from "@/components/launches/parts";
import { dateFormat, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { COLUMNS } from "@/modules/launches/rules";
import { launchMonths } from "@/modules/launches/service";
import { int, pct, shortDate, vol } from "@/modules/launches/texts";
import { qualityView } from "@/modules/launches/quality";

import { launchPage } from "../data";

const LIST = 30;

function Names({ items }: { items: string[] }) {
  if (!items.length)
    return <p className="text-muted-foreground text-sm">{t("launches.quality.none")}</p>;
  return (
    <ul className="flex flex-col gap-0.5 text-sm">
      {items.slice(0, LIST).map((item) => (
        <li key={item}>{item}</li>
      ))}
      {items.length > LIST && (
        <li className="text-muted-foreground text-xs">
          {t("launches.quality.more", { count: items.length - LIST })}
        </li>
      )}
    </ul>
  );
}

// «Качество данных» (spec §9): what the uploaded files hold and what in them needs a look.
export default async function LaunchQualityPage({ searchParams }: PageProps<"/launches/quality">) {
  const { f, ds, ctx, canUpload } = await launchPage(searchParams);
  const months = await launchMonths();
  if (!months.length) return <LaunchesEmpty canUpload={canUpload} />;
  const q = qualityView(ds ? ctx : null, months);
  const monthName = (m: string) =>
    dateFormat({ month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${m}-01T00:00:00Z`),
    );
  const columns = [
    "month",
    "file",
    "rows",
    "qty",
    "sellIn",
    "badDates",
    "otherMonth",
    "negatives",
    "days",
  ] as const;
  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <p className="text-muted-foreground max-w-3xl text-sm">{t("launches.quality.intro")}</p>
      <Block
        title={t("launches.quality.files")}
        hint={[
          q.data ? t("launches.quality.lastDay", { date: shortDate(q.data.lastDay) }) : null,
          q.incomplete
            ? `${t("launches.status.incomplete")}: ${t("launches.incomplete", { month: monthName(q.incomplete.month), day: shortDate(q.incomplete.lastDay) })}`
            : null,
          q.gaps.length
            ? t("launches.quality.gaps", { list: q.gaps.map(monthName).join(", ") })
            : t("launches.quality.noGaps"),
          t("launches.quality.moneyNote"),
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <Table label={t("launches.quality.files")}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c}
                  className={cn(
                    TH,
                    c === "month"
                      ? cn(STICKY, "z-30 text-left")
                      : c === "file"
                        ? "text-left"
                        : "text-right",
                  )}
                >
                  {t(`launches.quality.columns.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.months.map((m) => (
              <tr key={m.month}>
                <th
                  scope="row"
                  className={cn(TD, STICKY, "text-left font-medium whitespace-nowrap")}
                >
                  {monthName(m.month)}
                  {q.incomplete?.month === m.month && (
                    <span className="ml-1.5 rounded border border-amber-500 px-1 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                      {t("launches.status.incomplete")}
                    </span>
                  )}
                </th>
                <td className={cn(TD, "max-w-56 truncate")} title={m.fileName}>
                  {m.fileName}
                </td>
                <td className={cn(TD, NUM)}>{int(m.rows)}</td>
                <td className={cn(TD, NUM)}>{vol(m.qty, "pack")}</td>
                <td className={cn(TD, NUM)}>{vol(m.sellIn, "pack")}</td>
                <td className={cn(TD, NUM, m.badDates > 0 && "text-amber-700 dark:text-amber-300")}>
                  {int(m.badDates)}
                </td>
                <td className={cn(TD, NUM)}>{int(m.otherMonth)}</td>
                <td className={cn(TD, NUM)}>{int(m.negatives)}</td>
                <td className={cn(TD, NUM)}>
                  {shortDate(m.firstDay)} – {shortDate(m.lastDay)}
                </td>
              </tr>
            ))}
            <tr>
              <th scope="row" className={cn(TD, STICKY, "text-left font-semibold")}>
                {t("launches.quality.total")}
              </th>
              <td className={TD} />
              <td className={cn(TD, NUM, "font-semibold")}>{int(q.total.rows)}</td>
              <td className={cn(TD, NUM, "font-semibold")}>{vol(q.total.qty, "pack")}</td>
              <td className={cn(TD, NUM, "font-semibold")}>{vol(q.total.sellIn, "pack")}</td>
              <td className={cn(TD, NUM, "font-semibold")}>{int(q.total.badDates)}</td>
              <td className={cn(TD, NUM, "font-semibold")}>{int(q.total.otherMonth)}</td>
              <td className={cn(TD, NUM, "font-semibold")}>{int(q.total.negatives)}</td>
              <td className={cn(TD, NUM)}>
                {q.data ? `${shortDate(q.data.firstDay)} – ${shortDate(q.data.lastDay)}` : ""}
              </td>
            </tr>
          </tbody>
        </Table>
      </Block>

      <Block title={t("launches.quality.notGiven")} hint={t("launches.quality.notGivenHint")}>
        <ul className="grid gap-x-8 gap-y-1.5 text-sm md:grid-cols-2">
          {q.notGiven.map((n) => (
            <li key={n.column} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate" title={COLUMNS[n.column]}>
                {COLUMNS[n.column]}
              </span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">
                <span
                  className="bg-muted block h-1.5 w-20 overflow-hidden rounded-full"
                  aria-hidden
                >
                  <span
                    className="block h-full rounded-full bg-[var(--series-1)]"
                    style={{ width: `${n.share * 100}%` }}
                  />
                </span>
                <span className="w-16 text-right">{pct(n.share)}</span>
                <span className="text-muted-foreground w-20 text-right text-xs">
                  {int(n.count)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Block>

      {q.data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Block title={t("launches.quality.names")}>
            <Names
              items={q.data.storesWithNames.map((s) => `${s.store}: ${s.names.join(" / ")}`)}
            />
          </Block>
          <Block title={t("launches.quality.namesOther")}>
            <Names items={q.data.namesWithStores.map((s) => `${s.name}: ${s.stores.join(", ")}`)} />
          </Block>
          <Block title={t("launches.quality.sellInOnly")}>
            <Names items={q.data.sellInOnly} />
          </Block>
          <Block title={t("launches.quality.sellOutOnly")}>
            <Names items={q.data.sellOutOnly} />
          </Block>
          <Block title={t("launches.quality.inFlight", { window: f.window })}>
            <Names
              items={q.data.inFlight.map(
                (l) =>
                  `${l.name} · ${shortDate(l.d0)} · ${t("launches.daysShort", { days: l.days })}`,
              )}
            />
          </Block>
          <Block title={t("launches.quality.unknownChannels")}>
            <Names items={q.data.unknownChannels.map((c) => `${c.value || "—"}: ${int(c.rows)}`)} />
          </Block>
          <Block title={t("launches.quality.censored")} className="lg:col-span-2">
            <p className="text-sm">{q.data.censored.join(", ") || t("launches.quality.none")}</p>
          </Block>
        </div>
      )}
    </div>
  );
}
