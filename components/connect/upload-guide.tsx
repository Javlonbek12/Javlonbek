import { CircleCheck, Download, FileSpreadsheet, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { RememberedDetails } from "@/components/ui/remembered-details";
import { Textarea } from "@/components/ui/textarea";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { formatNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  KIND_GROUPS,
  PERIOD_RULE,
  targetDay,
  UNUSED_KINDS,
  type ConnectCoverage,
  type KindSource,
} from "@/modules/connect/coverage";
import type { Gap } from "@/modules/connect/date-gaps";
import { SAMPLE_EFFECT } from "@/modules/connect/sample-guide";
import type { Advice } from "@/modules/connect/upload-advice";
import { adviceText, dayText, gapText, isOptional, monthText } from "@/modules/connect/upload-text";
import { formatRange } from "@/modules/reports/format";

// The upload page's two blocks about what to upload: «Сходятся ли даты» (the days one kind of
// data has and another has not) and «Что загружать» (every kind: what it is, where it comes
// from, which period to take now, what is loaded, and the two sample files).

// What only tells, without a date being wrong: an old table, sales stored before the update.
const isNote = (gap: Gap) => gap.type === "tableOld" || gap.type === "legacy";

function GapItem({ gap, today, note }: { gap: Gap; today: string; note?: boolean }) {
  const text = gapText(gap, today);
  return (
    <li
      className={cn(
        "flex flex-col gap-1 rounded-lg border-l-4 px-3 py-2 text-sm",
        note ? "border-l-border bg-muted/50" : "border-l-amber-400 bg-amber-400/10",
      )}
    >
      <span className="font-medium">{text.title}</span>
      <span>{text.detail}</span>
      {text.blocks.length > 0 && (
        <span className="text-muted-foreground text-xs">
          {t("connectData.dates.blocks")} {text.blocks.join(" · ")}
        </span>
      )}
      <span>
        <span className="font-medium">{t("connectData.dates.fix")}</span> {text.fix}
      </span>
    </li>
  );
}

// The card at the top of the upload page: the dates that do not match, or that all of them do.
export function DatesCard({
  gaps,
  matched,
  today,
  empty,
}: {
  gaps: Gap[];
  // The day everything loaded reaches (null: nothing loaded day by day).
  matched: string | null;
  today: string;
  // Nothing is loaded at all.
  empty: boolean;
}) {
  const recent = gaps.filter((g) => g.recent);
  const wrong = recent.filter((g) => !isNote(g));
  const notes = recent.filter(isNote);
  const older = gaps.filter((g) => !g.recent);
  const target = targetDay(today);
  return (
    <Card
      id="dates"
      className={cn("scroll-mt-20 gap-3", wrong.length > 0 && "border-amber-500/60")}
    >
      {empty ? (
        <>
          <CardTitle>{t("connectData.dates.title")}</CardTitle>
          <CardDescription>{t("connectData.dates.empty")}</CardDescription>
        </>
      ) : wrong.length > 0 ? (
        <>
          <CardTitle className="flex items-center gap-2">
            <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            {t("connectData.dates.found")}
          </CardTitle>
          <CardDescription>{t("connectData.dates.foundHint")}</CardDescription>
          <ul className="flex flex-col gap-2">
            {wrong.map((gap, i) => (
              <GapItem key={i} gap={gap} today={today} />
            ))}
          </ul>
        </>
      ) : (
        <>
          <CardTitle>{t("connectData.dates.title")}</CardTitle>
          {matched && (
            <p className="flex items-start gap-2 text-sm font-medium">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {t("connectData.dates.ok", { day: dayText(matched, today) })}
            </p>
          )}
          {matched && matched < target && (
            <CardDescription>
              {t("connectData.dates.behind", { target: dayText(target, today) })}
            </CardDescription>
          )}
        </>
      )}
      {!empty && notes.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-xs font-medium">
            {t("connectData.dates.notes")}
          </p>
          <ul className="flex flex-col gap-2">
            {notes.map((gap, i) => (
              <GapItem key={i} gap={gap} today={today} note />
            ))}
          </ul>
        </div>
      )}
      {!empty && older.length > 0 && (
        <RememberedDetails remember="older-dates" className="text-sm">
          <summary className="text-muted-foreground cursor-pointer text-xs">
            {t("connectData.dates.older", { count: older.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {older.map((gap, i) => (
              <GapItem key={i} gap={gap} today={today} note />
            ))}
          </ul>
        </RememberedDetails>
      )}
    </Card>
  );
}

export type KindStatus = Advice["status"] | "mismatch" | "optional";

// A kind's status on the list: not needed now (the other report about the visits is the one
// in use), its dates do not match (a recent finding names it), else what the advice says.
export function kindStatus(advice: Advice, gaps: Gap[]): KindStatus {
  if (isOptional(advice)) return "optional";
  if (advice.status === "none") return "none";
  return gaps.some((g) => g.kind === advice.kind && g.recent && !isNote(g))
    ? "mismatch"
    : advice.status;
}

const STATUS_STYLE: Record<KindStatus, string> = {
  fresh: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  due: "border-transparent bg-secondary text-secondary-foreground",
  none: "border-border text-muted-foreground",
  optional: "border-border text-muted-foreground",
  mismatch: "border-amber-500/60 bg-amber-400/20 text-amber-900 dark:text-amber-200",
};

function StatusBadge({ status }: { status: KindStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLE[status],
      )}
    >
      {status === "mismatch" && <TriangleAlert className="size-3" />}
      {t(`connectData.status.${status}`)}
    </span>
  );
}

const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024
    ? t("connectData.file.mb", { count: formatNumber(bytes / (1024 * 1024), 1) })
    : t("connectData.file.kb", { count: formatNumber(Math.max(1, Math.round(bytes / 1024)), 0) });

export type KindLoadedRow = { count: number; at: Date | null };
export type KindFile = {
  fileName: string;
  sizeBytes: number;
  createdAt: Date;
  user: string | null;
};

function KindBlock({
  kind,
  advice,
  gaps,
  loaded,
  coverage,
  file,
  uploader,
  steps,
  today,
  when,
  saveSteps,
  stepsMax,
}: {
  kind: ConnectKind;
  advice: Advice;
  gaps: Gap[];
  loaded: KindLoadedRow | undefined;
  coverage: ConnectCoverage;
  file: KindFile | undefined;
  uploader: string | undefined;
  // The owner's own steps for this kind.
  steps: string | undefined;
  today: string;
  when: (date: Date) => string;
  // The owner's editor (others have none).
  saveSteps?: (form: FormData) => void | Promise<void>;
  stepsMax: number;
}) {
  const name = t(`connect.kinds.${kind}`);
  const status = kindStatus(advice, gaps);
  const period = adviceText(advice, today);
  const of = coverage.kinds[kind];
  const mine = gaps.filter((g) => g.kind === kind && g.recent && !isNote(g));
  const months = Object.entries(coverage.routeMonths).sort();
  const loadedLine = loaded
    ? [
        kind === "SU_POSITION"
          ? t("connect.import.loadedPositions", { count: formatNumber(loaded.count, 0) })
          : t("connect.import.loadedRows", { count: formatNumber(loaded.count, 0) }),
        kind === "ROUTE"
          ? months
              .map(([month, day]) =>
                t("connectData.list.routeMonth", {
                  month: monthText(month, today),
                  day: dayText(day, today),
                }),
              )
              .join("; ")
          : of?.from &&
            of.to &&
            t("connect.import.loadedRange", { range: formatRange(of.from, of.to, today) }),
        PERIOD_RULE[kind] === "rare" &&
          of?.exportDay &&
          t("connectData.list.exportDay", { day: dayText(of.exportDay, today) }),
        loaded.at && t("connect.import.loadedAt", { date: when(loaded.at) }),
        uploader && t("connectData.list.by", { name: uploader }),
      ].filter(Boolean)
    : [];
  return (
    <li
      id={`kind-${kind}`}
      className="flex scroll-mt-20 flex-col gap-2.5 rounded-xl border p-3 md:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <h4 className="min-w-0 text-sm font-semibold">{name}</h4>
        <StatusBadge status={status} />
      </div>
      <p className="text-muted-foreground text-xs">{t(`connect.samples.what.${kind}`)}</p>

      <div className="bg-muted/60 flex flex-col gap-1 rounded-lg px-3 py-2.5">
        <span className="text-muted-foreground text-xs font-medium">
          {t("connectData.list.period")}
        </span>
        <span className="text-[15px] leading-snug font-semibold" data-period={kind}>
          {period.main}
        </span>
        {period.notes.map((note) => (
          <span key={note} className="text-muted-foreground text-xs">
            {note}
          </span>
        ))}
      </div>

      {mine.map((gap, i) => (
        <p key={i} className="text-xs font-medium text-amber-800 dark:text-amber-300">
          {t("connectData.list.mismatch", { what: gapText(gap, today).title })}
        </p>
      ))}

      <dl className="flex flex-col gap-1.5 text-xs">
        <div>
          <dt className="inline font-medium">{t("connect.samples.sourceLabel")}</dt>{" "}
          <dd className="text-muted-foreground inline">{t(`connect.samples.source.${kind}`)}</dd>
        </div>
        {(steps || saveSteps) && (
          <div>
            <dt className="inline font-medium">{t("connectData.list.howto")}</dt>{" "}
            <dd className="text-muted-foreground inline whitespace-pre-line">
              {steps ?? t("connectData.howto.empty")}
            </dd>
            {saveSteps && (
              <details className="mt-1">
                <summary className="text-primary cursor-pointer underline underline-offset-2">
                  {steps ? t("connectData.howto.edit") : t("connectData.howto.add")}
                </summary>
                <form action={saveSteps} className="mt-2 flex flex-col gap-2">
                  <input type="hidden" name="kind" value={kind} />
                  <label className="flex flex-col gap-1">
                    <span className="font-medium">{t("connectData.howto.label")}</span>
                    <Textarea
                      name="text"
                      defaultValue={steps ?? ""}
                      maxLength={stepsMax}
                      rows={4}
                      aria-describedby={`howto-hint-${kind}`}
                    />
                  </label>
                  <span id={`howto-hint-${kind}`} className="text-muted-foreground">
                    {t("connectData.howto.hint", { max: stepsMax })}
                  </span>
                  <div>
                    <Button type="submit" size="sm">
                      {t("connectData.howto.save")}
                    </Button>
                  </div>
                </form>
              </details>
            )}
          </div>
        )}
        <div>
          <dt className="inline font-medium">{t("connectData.list.loaded")}</dt>{" "}
          <dd className="text-muted-foreground inline">
            {loadedLine.length ? loadedLine.join(" · ") : t("connectData.list.nothing")}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium">{t("connect.samples.effectLabel")}</dt>{" "}
          <dd className="text-muted-foreground inline">
            {t(`connect.samples.effect.${SAMPLE_EFFECT[kind]}`)}
          </dd>
        </div>
        {UNUSED_KINDS.includes(kind) && (
          <div className="text-muted-foreground">{t("connectData.list.unused")}</div>
        )}
      </dl>

      <div className="flex flex-col gap-2 border-t pt-2.5 text-xs sm:flex-row sm:items-start sm:gap-6">
        {file ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            <a
              href={`/api/connect/source?kind=${kind}`}
              download
              className="text-primary flex items-center gap-1.5 font-medium underline underline-offset-2"
              aria-label={t("connectData.file.lastAria", { kind: name })}
            >
              <FileSpreadsheet className="size-3.5 shrink-0" />
              {t("connectData.file.last")}
            </a>
            <span className="break-all">{file.fileName}</span>
            <span className="text-muted-foreground">
              {file.user
                ? t("connectData.file.lastBy", {
                    size: sizeText(file.sizeBytes),
                    date: when(file.createdAt),
                    name: file.user,
                  })
                : t("connectData.file.lastMeta", {
                    size: sizeText(file.sizeBytes),
                    date: when(file.createdAt),
                  })}
            </span>
          </div>
        ) : (
          <span className="text-muted-foreground min-w-0">{t("connectData.file.none")}</span>
        )}
        <a
          href={`/api/connect/samples?kind=${kind}`}
          download
          className="text-primary flex shrink-0 items-center gap-1.5 underline underline-offset-2"
          aria-label={t("connectData.file.sampleAria", { kind: name })}
        >
          <Download className="size-3.5 shrink-0" />
          {t("connectData.file.sample")}
        </a>
      </div>
    </li>
  );
}

// «Что загружать»: every kind of data, grouped by where the file comes from.
export function UploadGuide({
  advice,
  gaps,
  loaded,
  coverage,
  files,
  uploaders,
  steps,
  today,
  when,
  saveSteps,
  stepsMax,
}: {
  advice: Record<ConnectKind, Advice>;
  gaps: Gap[];
  loaded: Map<ConnectKind, KindLoadedRow>;
  coverage: ConnectCoverage;
  files: Map<ConnectKind, KindFile>;
  uploaders: Map<ConnectKind, string>;
  steps: Partial<Record<ConnectKind, string>>;
  today: string;
  when: (date: Date) => string;
  saveSteps?: (form: FormData) => void | Promise<void>;
  stepsMax: number;
}) {
  return (
    <Card id="samples" className="scroll-mt-20 gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{t("connectData.list.title")}</CardTitle>
          <CardDescription>{t("connectData.list.hint")}</CardDescription>
        </div>
        <Button asChild variant="outline" className="shrink-0">
          <a href="/api/connect/samples" download>
            <Download />
            {t("connect.samples.all")}
          </a>
        </Button>
      </div>
      {(Object.keys(KIND_GROUPS) as KindSource[]).map((source) => (
        <section key={source} className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-sm font-semibold">{t(`connectData.list.group.${source}`)}</h3>
            <span className="text-muted-foreground text-xs">
              {t(`connectData.list.groupHint.${source}`)}
            </span>
          </div>
          <ul className="flex flex-col gap-2.5">
            {KIND_GROUPS[source].map((kind) => (
              <KindBlock
                key={kind}
                kind={kind}
                advice={advice[kind]}
                gaps={gaps}
                loaded={loaded.get(kind)}
                coverage={coverage}
                file={files.get(kind)}
                uploader={uploaders.get(kind)}
                steps={steps[kind]}
                today={today}
                when={when}
                saveSteps={saveSteps}
                stepsMax={stepsMax}
              />
            ))}
          </ul>
        </section>
      ))}
    </Card>
  );
}
