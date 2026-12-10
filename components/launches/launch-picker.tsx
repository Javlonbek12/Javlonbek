import { AutoSubmitForm } from "@/components/ui/auto-submit-form";
import { NativeSelect } from "@/components/ui/native-select";
import { t } from "@/lib/i18n";
import type { Launch } from "@/modules/launches/compute";
import { filterPairs, type LaunchFilters } from "@/modules/launches/filters";
import { launchName, shortDate } from "@/modules/launches/texts";

// The launch a page of one launch is about (the card, the channels, the execution): a list of
// the waves and the SKUs; the filters go along.
export function LaunchPicker({
  path,
  f,
  current,
  launches,
  query,
  keep = {},
  dayOf,
}: {
  path: string;
  f: LaunchFilters;
  current: string;
  launches: { group: string; items: Launch[] }[];
  query: string;
  keep?: Record<string, string | null>;
  dayOf: (launch: Launch) => string | null;
}) {
  return (
    <AutoSubmitForm
      action={path}
      query={query}
      className="flex flex-wrap items-end gap-2 print:hidden"
    >
      {filterPairs(f).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {Object.entries(keep).map(([name, value]) =>
        value === null ? null : <input key={name} type="hidden" name={name} value={value} />,
      )}
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="text-muted-foreground">{t("launches.card.choose")}</span>
        <NativeSelect name="l" defaultValue={current} className="w-full max-w-[min(32rem,85vw)]">
          {launches
            .filter((g) => g.items.length)
            .map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((l) => {
                  const day = dayOf(l);
                  return (
                    <option key={l.id} value={l.id}>
                      {launchName(l)}
                      {day && l.kind === "sku" ? ` · ${shortDate(day)}` : ""}
                    </option>
                  );
                })}
              </optgroup>
            ))}
        </NativeSelect>
      </label>
    </AutoSubmitForm>
  );
}
