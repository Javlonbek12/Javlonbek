import { TriangleAlert } from "lucide-react";
import Link from "next/link";

import { t } from "@/lib/i18n";
import type { Gap } from "@/modules/connect/date-gaps";
import { gapText } from "@/modules/connect/upload-text";

// The notice on the analytics page: for the period on the screen, which data lacks which days
// and which blocks are incomplete because of it. Nothing when the dates match. It is printed
// with the page («PDF (A4)»): the numbers under it are read with it in mind.
export function DateNotice({
  gaps,
  today,
  canUpload,
}: {
  // The gaps of the period (periodGaps).
  gaps: Gap[];
  today: string;
  // The viewer uploads data: the link to the upload page.
  canUpload: boolean;
}) {
  if (!gaps.length) return null;
  return (
    <div
      role="note"
      className="flex break-inside-avoid flex-col gap-1.5 rounded-xl border border-amber-500/50 bg-amber-400/10 px-3 py-2.5 text-sm"
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        {t("connectData.notice.title")}
      </p>
      <ul className="flex flex-col gap-1 text-[13px] leading-snug">
        {gaps.map((gap, i) => {
          const text = gapText(gap, today);
          return (
            <li key={i}>
              {t("connectData.notice.item", {
                what: text.title,
                blocks: text.blocks.join(" · "),
              })}
            </li>
          );
        })}
      </ul>
      {canUpload ? (
        <Link
          href="/connect/import#dates"
          className="text-primary self-start text-[13px] underline underline-offset-2 print:hidden"
        >
          {t("connectData.notice.link")}
        </Link>
      ) : (
        <p className="text-muted-foreground text-xs print:hidden">{t("connectData.notice.ask")}</p>
      )}
    </div>
  );
}
