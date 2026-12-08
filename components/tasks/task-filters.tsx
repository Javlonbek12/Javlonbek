"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useT } from "@/components/locale-provider";
import { UrlForm } from "@/components/ui/url-form";
import { cn } from "@/lib/utils";

const SEARCH_DELAY_MS = 400;

// The filters above the task list, in one row: the search, «Чьи» and the employee (`main`), and
// «Ещё фильтры · N» that opens the rarer ones (`children`: status, importance, project, label,
// sorting). Search works as you type (after a short pause); a filter applies as soon as it is
// chosen — no «Показать» button. «Ещё фильтры» opens by itself while one of them is set, so
// after «Назад» the panel is as the user left it.
export function TaskFilterForm({
  query,
  q,
  activeCount,
  hidden,
  main,
  children,
}: {
  // The page's query, sorted (lib/url-query.ts): the fields are drawn anew when it changes from
  // elsewhere (see UrlForm).
  query: string;
  q: string;
  // How many of the rarer filters are set (on «Ещё фильтры»).
  activeCount: number;
  // Values kept from outside the form (the quick filter chips, «Чьи»).
  hidden: Record<string, string>;
  // Next to the search: «Чьи» and the employee.
  main: ReactNode;
  // Behind «Ещё фильтры».
  children: ReactNode;
}) {
  const t = useT();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(activeCount > 0);
  // A filter of the panel set from elsewhere (a link, «Назад» inside the page): show the panel.
  const [count, setCount] = useState(activeCount);
  if (activeCount !== count) {
    setCount(activeCount);
    if (activeCount > 0) setOpen(true);
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const submit = () => form.current?.requestSubmit();
  const onChange = (event: React.FormEvent<HTMLFormElement>) => {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (timer.current) clearTimeout(timer.current);
    if (target.name === "q") timer.current = setTimeout(submit, SEARCH_DELAY_MS);
    else submit();
  };

  return (
    <UrlForm
      ref={form}
      action="/tasks"
      query={query}
      onChange={onChange}
      className="flex flex-col gap-2"
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <label className="bg-card shadow-card flex min-w-0 flex-[1_1_14rem] items-center gap-2 rounded-2xl border px-4">
          <Search className="text-muted-foreground size-[18px] shrink-0" aria-hidden />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t("tasks.filters.search")}
            aria-label={t("tasks.filters.search")}
            enterKeyHint="search"
            className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        {main}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className={cn(
            "bg-card shadow-card flex h-11 shrink-0 items-center gap-1.5 rounded-2xl border px-3.5 text-sm font-medium",
            open && "border-primary text-primary",
          )}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          {t("tasks.filters.more")}
          {activeCount > 0 && (
            <span className="bg-primary text-primary-foreground rounded-full px-1.5 text-xs tabular-nums">
              {activeCount}
            </span>
          )}
        </button>
      </div>
      <div
        className={cn(
          "grid-cols-1 gap-2 sm:grid-cols-2 md:flex md:flex-wrap md:items-center",
          open ? "grid" : "hidden",
        )}
      >
        {children}
      </div>
    </UrlForm>
  );
}
