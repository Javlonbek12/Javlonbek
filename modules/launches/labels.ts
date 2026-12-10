import { t, type TranslationKey } from "@/lib/i18n";

import { activeNarrowing, type LaunchFilters, type Narrowing } from "./filters";
import { isNotGiven } from "./rules";

// The names of the filters' values, for the chips and the downloads' header.

export const naText = (value: string) => (isNotGiven(value) ? t("launches.na") : value);

export function filterValueLabel(key: Narrowing, value: string) {
  switch (key) {
    case "channel":
      return t(`launches.channel.${value}` as TranslationKey);
    case "grade":
      return value === "na" ? t("launches.na") : value;
    case "bw":
      return t(value === "yes" ? "launches.filters.bwYes" : "launches.filters.bwNo");
    case "eq":
      return t(`launches.equipment.${value}` as TranslationKey);
    case "promo":
      return t(`launches.mechanic.${value}` as TranslationKey);
    case "family":
      return value === "other" ? t("launches.family.other") : value;
    default:
      return naText(value);
  }
}

// «Канал: Розница; Регион: …» for the downloads' header.
export function describeFilters(f: LaunchFilters) {
  const list = activeNarrowing(f).map(
    (k) => `${t(`launches.filters.${k}` as TranslationKey)}: ${filterValueLabel(k, String(f[k]))}`,
  );
  if (f.sub) list.push(t("launches.filters.sub"));
  if (f.cens) list.push(t("launches.filters.cens"));
  return list.length ? list.join("; ") : t("launches.export.none");
}
