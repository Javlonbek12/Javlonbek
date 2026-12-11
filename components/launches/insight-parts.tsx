import { ArrowRight, Equal, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Verdict } from "@/modules/launches/insights";

// Building blocks of «Главное»: a question card, the verdict chip, a hover tooltip, the shop and
// pack pictograms and the «Показать цифрами» table. Colour: the launch looked at is the
// section's first series colour, everything else a quiet grey (checked with the dataviz
// validator against the card in both themes); a verdict always has its icon and its word.

export const HIGHLIGHT = "var(--series-1)";
export const QUIET = "color-mix(in oklch, var(--muted-foreground) 55%, var(--card))";
// A sequential fill for a share 0…1, one hue: from near the card to the full colour at a half,
// then on towards the text colour (darker in the light theme, lighter in the dark one), so the
// step from 60 to 95 reads as clearly as the one from 10 to 45.
export const seqFill = (share: number) => {
  const v = Math.max(0, Math.min(1, share));
  return v <= 0.5
    ? `color-mix(in oklch, var(--series-1) ${Math.round(10 + v * 180)}%, var(--card))`
    : `color-mix(in oklch, var(--series-1), var(--foreground) ${Math.round((v - 0.5) * 90)}%)`;
};

const VERDICT: Record<Verdict, { icon: typeof ThumbsUp; className: string }> = {
  good: {
    icon: ThumbsUp,
    className: "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  },
  usual: { icon: Equal, className: "bg-muted text-muted-foreground" },
  weak: { icon: ThumbsDown, className: "bg-red-600/10 text-red-800 dark:text-red-300" },
};

export function VerdictChip({ verdict }: { verdict: Verdict }) {
  const { icon: Icon, className } = VERDICT[verdict];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap",
        className,
      )}
    >
      <Icon className="size-4" aria-hidden />
      {t(`launches.insights.verdict.${verdict}`)}
    </span>
  );
}

// A tooltip on hover (and on keyboard focus with `focus`), drawn by CSS: no script needed. The
// same numbers are always in the block's table.
export function Tip({
  text,
  children,
  className,
  style,
  focus = false,
  align = "center",
}: {
  text: string;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  focus?: boolean;
  align?: "start" | "center" | "end";
}) {
  return (
    <span
      className={cn(
        "group/tip focus-visible:ring-ring relative rounded focus-visible:ring-2 focus-visible:outline-none",
        className,
      )}
      style={style}
      tabIndex={focus ? 0 : undefined}
      aria-label={focus ? text : undefined}
    >
      {children}
      <span
        role="tooltip"
        className={cn(
          "bg-popover text-popover-foreground pointer-events-none absolute bottom-full z-30 mb-1.5 hidden w-max max-w-60 rounded-md border px-2 py-1 text-left text-xs leading-snug font-normal shadow-md group-hover/tip:block group-focus-visible/tip:block",
          align === "center" && "left-1/2 -translate-x-1/2",
          align === "start" && "left-0",
          align === "end" && "right-0",
        )}
      >
        {text}
      </span>
    </span>
  );
}

// The pictograms, defined once per page and drawn with <use>: a shop (an awning over a house with
// a door) and a pack.
export function Glyphs() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <defs>
        <symbol id="insight-shop" viewBox="0 0 16 16">
          <path d="M1.5 6.5 3 2h10l1.5 4.5z" />
          <path d="M2.5 8h11v6.5h-4V11h-3v3.5h-4z" />
        </symbol>
        <symbol id="insight-pack" viewBox="0 0 16 16">
          <path d="M4 1.5h8v13H4z" />
          <path d="M4 5.5h8" />
        </symbol>
      </defs>
    </svg>
  );
}

export function Glyph({
  name,
  filled,
  className,
}: {
  name: "shop" | "pack";
  filled: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className={className}
      style={{ color: filled ? HIGHLIGHT : QUIET }}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? 0.6 : 1.2}
      strokeLinejoin="round"
    >
      <use href={`#insight-${name}`} />
    </svg>
  );
}

export function NumbersTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="text-xs">
      <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer underline underline-offset-2">
        {t("launches.insights.showNumbers")}
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="border-separate border-spacing-0">
          <thead>
            <tr>
              {head.map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={cn(
                    "text-muted-foreground border-b px-2 py-1 font-normal",
                    i ? "text-right" : "text-left",
                  )}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td
                    key={i}
                    className={cn(
                      "border-b px-2 py-1",
                      i ? "text-right whitespace-nowrap tabular-nums" : "text-left",
                    )}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// One question: the title and the verdict, the answer in one sentence, the picture, then the
// report's term (small, grey, with its ⓘ), «Подробнее →» and the numbers.
export function Question({
  title,
  verdict,
  sentence,
  children,
  term,
  info,
  more,
  table,
  skip,
  className,
}: {
  title: string;
  verdict?: Verdict | null;
  sentence?: ReactNode;
  children?: ReactNode;
  term?: string;
  info?: ReactNode;
  more?: string;
  table?: ReactNode;
  // Instead of the answer: why there is none.
  skip?: string | null;
  className?: string;
}) {
  return (
    <Card className={cn("min-w-0 gap-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-display min-w-0 text-lg leading-tight font-semibold md:text-xl">
          {title}
        </h2>
        {!skip && verdict && <VerdictChip verdict={verdict} />}
      </div>
      {skip ? (
        <p className="text-muted-foreground text-sm">{skip}</p>
      ) : (
        <>
          {sentence && <p className="text-base leading-snug font-medium md:text-lg">{sentence}</p>}
          {children}
          {(term || more) && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              {term ? (
                <span className="text-muted-foreground flex min-w-0 items-center gap-0.5 text-xs">
                  <span className="min-w-0">{t("launches.insights.inReports", { term })}</span>
                  {info}
                </span>
              ) : (
                <span />
              )}
              {more && (
                <Link
                  href={more}
                  className="text-primary inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
                >
                  {t("launches.insights.more")}
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              )}
            </div>
          )}
          {table}
        </>
      )}
    </Card>
  );
}
