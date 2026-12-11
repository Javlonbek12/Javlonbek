"use client";

import {
  GitCompare,
  IdCard,
  Layers,
  ShieldCheck,
  Sparkles,
  Table2,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { useT } from "@/components/locale-provider";
import { cn } from "@/lib/utils";
import { PARAM } from "@/modules/launches/filters";

const TABS = [
  { href: "/launches/insights", key: "launches.tabs.insights", icon: Sparkles, launch: true },
  { href: "/launches", key: "launches.tabs.overview", icon: Table2 },
  { href: "/launches/compare", key: "launches.tabs.compare", icon: GitCompare },
  { href: "/launches/card", key: "launches.tabs.card", icon: IdCard, launch: true },
  { href: "/launches/channels", key: "launches.tabs.channels", icon: Layers, launch: true },
  { href: "/launches/execution", key: "launches.tabs.execution", icon: Users, launch: true },
  { href: "/launches/quality", key: "launches.tabs.quality", icon: ShieldCheck },
  { href: "/launches/upload", key: "launches.tabs.upload", icon: Upload },
] as const;

const FILTER_NAMES = new Set(Object.values(PARAM));

// The section's tabs. Going from one to another keeps the filters (and the launch chosen, for
// the pages of one launch), so the same question is looked at from another side.
export function LaunchTabs({ canUpload }: { canUpload: boolean }) {
  const t = useT();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = [...params].filter(([name]) => FILTER_NAMES.has(name));
  const launch = params.get("l");
  return (
    <nav
      aria-label={t("launches.title")}
      className="-mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0 print:hidden"
    >
      <ul className="bg-card shadow-card inline-flex w-max items-center gap-1 rounded-2xl border p-1 md:w-auto md:flex-wrap">
        {TABS.filter((tab) => canUpload || tab.href !== "/launches/upload").map((tab) => {
          const active =
            tab.href === "/launches" ? pathname === "/launches" : pathname.startsWith(tab.href);
          const query = new URLSearchParams(filters);
          if ("launch" in tab && launch) query.set("l", launch);
          const text = query.toString();
          const Icon = tab.icon;
          return (
            <li key={tab.href}>
              <Link
                href={text ? `${tab.href}?${text}` : tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3 py-2 text-sm whitespace-nowrap transition-colors",
                  active
                    ? "bg-secondary text-primary font-semibold"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                )}
              >
                <Icon className="size-4" />
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
