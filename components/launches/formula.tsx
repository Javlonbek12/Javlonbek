"use client";

import { Info, X } from "lucide-react";
import { useId } from "react";

import { useT } from "@/components/locale-provider";

// «ⓘ» next to a metric: opens a panel on the right (360 px, the whole height; on a phone the
// whole width) with the metric's name, its formula with the numerator and the denominator, the
// window and how to read it. A native popover: Esc and a click outside close it.
export function Formula({
  name,
  formula,
  read,
  window,
  note,
}: {
  name: string;
  formula: string;
  read: string;
  // «Окно: D+30 (…)»; what is left out (sub-dealer, sell-in).
  window?: string;
  note?: string;
}) {
  const t = useT();
  const id = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={name}
        title={name}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle focus-visible:ring-2 focus-visible:outline-none print:hidden"
      >
        <Info className="size-3.5" />
      </button>
      <span
        id={id}
        popover="auto"
        className="bg-card text-card-foreground fixed inset-y-0 right-0 left-auto m-0 h-full max-h-none w-full max-w-[360px] overflow-y-auto border-l p-5 text-sm shadow-xl"
      >
        <span className="flex items-start justify-between gap-3">
          <span role="heading" aria-level={2} className="text-base font-semibold">
            {name}
          </span>
          <button
            type="button"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label={t("launches.metric.drawerClose")}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -m-1 rounded-full p-1 focus-visible:ring-2 focus-visible:outline-none"
          >
            <X className="size-4" />
          </button>
        </span>
        <span
          role="heading"
          aria-level={3}
          className="text-muted-foreground mt-4 block text-xs font-medium"
        >
          {t("launches.metric.formula")}
        </span>
        <span className="mt-1 block">{formula}</span>
        {window && <span className="text-muted-foreground mt-2 block text-xs">{window}</span>}
        {note && <span className="text-muted-foreground mt-1 block text-xs">{note}</span>}
        <span
          role="heading"
          aria-level={3}
          className="text-muted-foreground mt-4 block text-xs font-medium"
        >
          {t("launches.metric.howToRead")}
        </span>
        <span className="mt-1 block">{read}</span>
      </span>
    </>
  );
}
