"use client";

import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

import { remember, useRemembered } from "@/lib/session-memory";

export const detailsKey = (pathname: string, block: string) => `details:${pathname}:${block}`;

// A <details> block found as the user left it after «Назад»: opened or closed, per page and
// block (`remember`), for this tab. Only a choice that differs from the page's own (`open`) is
// kept. For blocks opened to read (a chart, «Подробнее», a list in a report), not for menus and
// forms built on <details>.
export function RememberedDetails({
  remember: block,
  open,
  onToggle,
  ...props
}: ComponentProps<"details"> & { remember: string }) {
  const key = detailsKey(usePathname(), block);
  const saved = useRemembered(key);
  const usual = Boolean(open);
  const shown = saved === null ? usual : saved === "open";
  return (
    <details
      {...props}
      open={shown}
      onToggle={(event) => {
        const now = event.currentTarget.open;
        remember(key, now === usual ? null : now ? "open" : "closed");
        onToggle?.(event);
      }}
    />
  );
}
