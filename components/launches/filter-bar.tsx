import { X } from "lucide-react";
import Link from "next/link";

import { AutoSubmitForm } from "@/components/ui/auto-submit-form";
import { NativeSelect } from "@/components/ui/native-select";
import { t, type TranslationKey } from "@/lib/i18n";
import { filterValueLabel, naText } from "@/modules/launches/labels";
import type { Dataset } from "@/modules/launches/dataset";
import {
  activeNarrowing,
  DEFAULT_FILTERS,
  launchesHref,
  PARAM,
  type LaunchFilters,
} from "@/modules/launches/filters";
import {
  EQUIPMENT_CLASSES,
  FAMILIES,
  GRADES,
  isNotGiven,
  isSellInOrg,
  MECHANICS,
  PACKS_PER_BOX,
  RETAIL_GROUPS,
  WINDOWS,
} from "@/modules/launches/rules";

// The filters of every page, in the address: the window and day 0 first, then the points
// (channel, region, grade, backwall), then the rest under «Ещё фильтры и настройки» (open by
// itself while one of them is set). A choice applies at once. The chosen filters are chips with
// «×» under the bar, with «Сбросить».

type Keep = Record<string, string | string[] | null | undefined>;

const label = "flex min-w-0 flex-col gap-1 text-xs";
const caption = "text-muted-foreground";
const select = "w-full min-w-0 md:w-auto md:max-w-56";

const sorted = (values: string[]) =>
  [...values].sort(
    (a, b) => Number(isNotGiven(a)) - Number(isNotGiven(b)) || a.localeCompare(b, "ru"),
  );

export function FilterBar({
  path,
  f,
  ds,
  keep = {},
  query,
  hideWindow = false,
}: {
  path: string;
  f: LaunchFilters;
  ds: Dataset;
  // The page's own values (the launches chosen, the view): sent with the filters.
  keep?: Keep;
  query: string;
  // The page has a window of its own («Сравнение»): the global one is kept in a hidden field.
  hideWindow?: boolean;
}) {
  const active = activeNarrowing(f);
  const more: (keyof LaunchFilters)[] = [
    "eq",
    "tsm",
    "dr",
    "promo",
    "family",
    "unit",
    "cens",
    "sub",
  ];
  const moreSet = more.filter((k) => f[k] !== DEFAULT_FILTERS[k]).length;
  const options = (values: [string, string][]) =>
    values.map(([value, text]) => (
      <option key={value} value={value}>
        {text}
      </option>
    ));
  const all = <option value="">{t("launches.filters.all")}</option>;
  const field = (key: keyof LaunchFilters, children: React.ReactNode) => (
    <label className={label}>
      <span className={caption}>{t(`launches.filters.${key}` as TranslationKey)}</span>
      <NativeSelect name={PARAM[key]} defaultValue={String(f[key] ?? "")} className={select}>
        {children}
      </NativeSelect>
    </label>
  );
  return (
    <section aria-label={t("launches.filters.label")} className="flex flex-col gap-2 print:hidden">
      <AutoSubmitForm action={path} query={query} className="flex flex-col gap-3">
        {Object.entries(keep).flatMap(([name, value]) =>
          value === null || value === undefined
            ? []
            : [value]
                .flat()
                .map((one, i) => (
                  <input key={`${name}${i}`} type="hidden" name={name} value={one} />
                )),
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:flex md:flex-wrap md:items-end">
          {hideWindow
            ? f.window !== DEFAULT_FILTERS.window && (
                <input type="hidden" name={PARAM.window} value={f.window} />
              )
            : field(
                "window",
                options(WINDOWS.map((w) => [String(w), t("launches.dayN", { n: w })])),
              )}
          {field(
            "d0",
            options([
              ["in", t("launches.filters.d0In")],
              ["out", t("launches.filters.d0Out")],
            ]),
          )}
          {field(
            "channel",
            <>
              {all}
              {options(
                [...RETAIL_GROUPS, ...(f.sub ? (["subDealer", "distributor"] as const) : [])].map(
                  (g) => [g, t(`launches.channel.${g}`)],
                ),
              )}
            </>,
          )}
          {field(
            "region",
            <>
              {all}
              {options(
                sorted(ds.dims.org.filter((o) => !isSellInOrg(o))).map((o) => [o, naText(o)]),
              )}
            </>,
          )}
          {field(
            "grade",
            <>
              {all}
              {options([
                ...GRADES.map((g) => [g, g] as [string, string]),
                ["na", t("launches.na")],
              ])}
            </>,
          )}
          {field(
            "bw",
            <>
              {all}
              {options([
                ["yes", t("launches.filters.bwYes")],
                ["no", t("launches.filters.bwNo")],
              ])}
            </>,
          )}
        </div>
        <details open={moreSet > 0} className="group">
          <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer text-xs underline underline-offset-2">
            {moreSet
              ? t("launches.filters.moreCount", { count: moreSet })
              : t("launches.filters.more")}
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:flex md:flex-wrap md:items-end">
            {field(
              "eq",
              <>
                {all}
                {options(EQUIPMENT_CLASSES.map((e) => [e, t(`launches.equipment.${e}`)]))}
              </>,
            )}
            {field(
              "tsm",
              <>
                {all}
                {options(sorted(ds.dims.tsm).map((v) => [v, naText(v)]))}
              </>,
            )}
            {field(
              "dr",
              <>
                {all}
                {options(sorted(ds.dims.dr).map((v) => [v, naText(v)]))}
              </>,
            )}
            {field(
              "promo",
              <>
                {all}
                {options(MECHANICS.map((m) => [m, t(`launches.mechanic.${m}`)]))}
              </>,
            )}
            {field(
              "family",
              <>
                {all}
                {options([
                  ...FAMILIES.map((x) => [x, x] as [string, string]),
                  ["other", t("launches.family.other")],
                ])}
              </>,
            )}
            {field(
              "unit",
              options([
                ["pack", t("launches.unit.pack")],
                ["box", t("launches.unit.box", { packs: PACKS_PER_BOX })],
              ]),
            )}
            <div className="col-span-2 flex flex-col gap-1.5 text-sm sm:col-span-3 md:pb-1.5">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name={PARAM.cens}
                  value="1"
                  defaultChecked={f.cens}
                  className="size-4"
                />
                {t("launches.filters.cens")}
              </label>
              <label className="flex items-start gap-2" title={t("launches.filters.subHint")}>
                <input
                  type="checkbox"
                  name={PARAM.sub}
                  value="1"
                  defaultChecked={f.sub}
                  className="mt-0.5 size-4"
                />
                <span>
                  {t("launches.filters.sub")}
                  <span className="text-muted-foreground block text-xs">
                    {t("launches.filters.subHint")}
                  </span>
                </span>
              </label>
            </div>
          </div>
        </details>
      </AutoSubmitForm>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map((k) => {
            const text = `${t(`launches.filters.${k}` as TranslationKey)}: ${filterValueLabel(k, String(f[k]))}`;
            return (
              <Link
                key={k}
                href={launchesHref(path, { ...f, [k]: null }, keep)}
                replace
                scroll={false}
                aria-label={t("launches.filters.remove", { name: text })}
                className="bg-secondary text-secondary-foreground hover:bg-secondary/80 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"
              >
                {text}
                <X className="size-3" />
              </Link>
            );
          })}
          <Link
            href={launchesHref(
              path,
              Object.fromEntries(
                Object.entries(f).map(([k, v]) => [k, (active as string[]).includes(k) ? null : v]),
              ) as LaunchFilters,
              keep,
            )}
            replace
            scroll={false}
            className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-2"
          >
            {t("launches.filters.reset", { count: active.length })}
          </Link>
          <span className="text-muted-foreground text-xs">{t("launches.filters.pointNote")}</span>
        </div>
      )}
    </section>
  );
}
