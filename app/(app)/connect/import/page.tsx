import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ConnectUploadForm } from "@/components/connect/upload-form";
import { DatesCard, UploadGuide } from "@/components/connect/upload-guide";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { todayInTimezone } from "@/lib/dates";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { dateFormat, t } from "@/lib/i18n";
import { UPLOAD_KINDS } from "@/modules/connect/coverage";
import { findGaps, matchedThrough } from "@/modules/connect/date-gaps";
import {
  canLeadConnect,
  canSetConnectRules,
  connectHowTo,
  connectLoaded,
  connectUploaders,
  HOWTO_MAX,
  lastImports,
} from "@/modules/connect/service";
import { connectSources } from "@/modules/connect/sources";
import { lineProblem } from "@/modules/connect/upload-lines";
import { uploadAdvice } from "@/modules/connect/upload-advice";
import { requireUser } from "@/modules/core/auth/current-user";
import { getSettings } from "@/modules/core/settings/service";
import { formatRange, plural } from "@/modules/reports/format";

import { clearConnectAction, importConnectFileAction, saveConnectHowToAction } from "../actions";

const ERRORS = ["forbidden", "empty", "unknown", "tooBig", "sample"] as const;

// Upload the Connect bot's and Smart Up's Excel exports (and the CRM's employee info and sales):
// whether the dates of what is loaded match, the upload form, what to upload — every kind of
// data with the period to take now and its sample files — recent uploads and (for the owner) a
// full reset.
export default async function ConnectImportPage({ searchParams }: PageProps<"/connect/import">) {
  const user = await requireUser();
  if (!canLeadConnect(user)) redirect("/connect");
  const params = await searchParams;
  const error = ERRORS.find((e) => e === params.error);
  const done = typeof params.done === "string" ? params.done.split("\n").filter(Boolean) : [];
  // The files of the upload that were not loaded (the others were).
  const notLoaded = done.filter((line) => lineProblem(line.split("|")[1] ?? "")).length;
  const { timezone } = await getSettings(user.id);
  const [imports, { rows: loaded, coverage }, sources, uploaders, steps] = await Promise.all([
    lastImports(),
    connectLoaded(timezone),
    connectSources(),
    connectUploaders(),
    connectHowTo(),
  ]);
  // The rows as the files have them: sales are stored a store's day per row but counted in the
  // report's lines, so the total is the sum of what is listed, not the rows of the table.
  const total = loaded.reduce((sum, l) => sum + l.count, 0);
  // Times in the viewer's time zone, not the server's.
  const when = dateFormat({ dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  const today = todayInTimezone(timezone);
  // Which period of each kind to export now, and the dates that do not match — from what is
  // loaded at this moment, so right after an upload both show its effect.
  const advice = uploadAdvice(coverage, today);
  const gaps = findGaps(coverage, today);
  // The kinds a finding of this or last month is about: a file just uploaded that is one of
  // them is pointed at the card.
  const mismatched = new Set(
    gaps
      .filter((g) => g.recent && g.type !== "tableOld" && g.type !== "legacy")
      .flatMap((g) => [g.kind, ...g.against]),
  );
  // The bot's own times are Tashkent time (UTC+5, no summer time).
  const stamp = (value: string) => when.format(new Date(`${value}:00+05:00`));
  const kindName = (kind: string) =>
    UPLOAD_KINDS.includes(kind as ConnectKind) ? t(`connect.kinds.${kind as ConnectKind}`) : kind;

  return (
    <div className="flex max-w-3xl flex-col gap-5 [&>*]:min-w-0">
      <Link
        href="/connect"
        className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" />
        {t("connect.import.back")}
      </Link>
      <PageHeader title={t("connect.import.title")} />

      {error && (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
          {t(`connect.import.errors.${error}`)}
        </p>
      )}
      {done.length > 0 && (
        <div role="status" className="rounded-md bg-emerald-500/10 p-3 text-sm">
          <p className="font-medium">
            {notLoaded
              ? t("connect.import.donePartly", { count: notLoaded })
              : t("connect.import.done")}
          </p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {done.map((line) => {
              const [
                file = "",
                kind = "",
                created = "0",
                updated = "0",
                skipped = "0",
                kept = "0",
                newer = "",
                from = "",
                to = "",
                test = "0",
                replaced = "",
                samples = "0",
              ] = line.split("|");
              const problem = lineProblem(kind);
              if (problem)
                return (
                  <li key={line} className="font-medium text-amber-700 dark:text-amber-300">
                    {t("connect.import.notLoaded", {
                      file,
                      why: t(`connect.import.problems.${problem}`),
                    })}
                  </li>
                );
              const range = from && to ? formatRange(from, to, today) : null;
              // Under the line: the days (sales have them in the line), the rows replaced, test
              // stores left out.
              const notes = [
                range &&
                  kind !== "SALE" &&
                  (replaced
                    ? t("connect.import.replaced", { range })
                    : t("connect.import.range", { range })),
                replaced &&
                  replaced !== "0" &&
                  t("connect.import.replacedRows", { count: replaced }),
                test !== "0" && t("connect.import.testRows", { count: test }),
                samples !== "0" && t("connect.samples.rowsLeft", { count: samples }),
              ].filter(Boolean);
              return (
                <li key={line}>
                  {kind === "SU_POSITION"
                    ? t("connect.import.resultPositions", {
                        file,
                        count: plural("connect.words.positions", Number(created)),
                      })
                    : kind === "SALE"
                      ? t("connect.import.resultSales", {
                          file,
                          count: plural("connect.words.rows", Number(created)),
                          range: range ?? "—",
                        })
                      : kind === "SU_VISIT" ||
                          kind === "SU_VISIT_TIME" ||
                          kind === "ROUTE" ||
                          kind === "CLIENT"
                        ? t("connect.import.resultSmartUp", { file, kind: kindName(kind), created })
                        : t("connect.import.result", {
                            file,
                            kind: kindName(kind),
                            created,
                            updated,
                          })}
                  {skipped !== "0" && `; ${t("connect.import.skipped", { count: skipped })}`}
                  {notes.length > 0 && (
                    <span className="text-muted-foreground block text-xs">{notes.join(" · ")}</span>
                  )}
                  {newer && (
                    <span className="mt-0.5 block font-medium text-amber-700 dark:text-amber-300">
                      {t("connect.import.older", { date: stamp(newer), count: kept })}
                    </span>
                  )}
                  {mismatched.has(kind as ConnectKind) && (
                    <a
                      href="#dates"
                      className="mt-0.5 block font-medium text-amber-700 underline underline-offset-2 dark:text-amber-300"
                    >
                      {t("connectData.dates.afterUpload")}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
          <Button asChild size="sm" className="mt-3">
            <Link href="/connect">{t("connect.import.open")}</Link>
          </Button>
        </div>
      )}
      {params.cleared && (
        <p role="status" className="rounded-md bg-emerald-500/10 p-3 text-sm">
          {t("connect.import.cleared")}
        </p>
      )}
      {(params.howto === "saved" || params.howto === "removed") && (
        <p role="status" className="rounded-md bg-emerald-500/10 p-3 text-sm">
          {t(`connectData.howto.${params.howto}`)}
        </p>
      )}

      <DatesCard
        gaps={gaps}
        matched={matchedThrough(coverage, today)}
        today={today}
        empty={total === 0}
      />

      <Card className="gap-3">
        <CardDescription>{t("connect.import.hint")}</CardDescription>
        <ConnectUploadForm action={importConnectFileAction} />
      </Card>

      <UploadGuide
        advice={advice}
        gaps={gaps}
        loaded={new Map(loaded.map((l) => [l.kind, l]))}
        coverage={coverage}
        files={sources}
        uploaders={uploaders}
        steps={steps}
        today={today}
        when={(date) => when.format(date)}
        saveSteps={canSetConnectRules(user) ? saveConnectHowToAction : undefined}
        stepsMax={HOWTO_MAX}
      />

      <Card className="gap-3">
        <CardTitle>{t("connect.import.history")}</CardTitle>
        <CardDescription>{t("connect.import.total", { count: total })}</CardDescription>
        {imports.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("connect.import.none")}</p>
        ) : (
          <ul className="flex flex-col divide-y text-sm">
            {imports.map((i) => (
              <li key={i.id} className="flex flex-col gap-0.5 py-2">
                <span className="break-all">{i.fileName}</span>
                <span className="text-muted-foreground text-xs">
                  {when.format(i.createdAt)} · {i.kinds.split(",").map(kindName).join(", ")} ·{" "}
                  {t("connect.import.historyRow", { created: i.created, updated: i.updated })}
                  {i.kept > 0 && ` · ${t("connect.import.historyKept", { count: i.kept })}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {user.role === "OWNER" && total > 0 && (
        <Card className="gap-3">
          <CardTitle>{t("connect.import.clear")}</CardTitle>
          <CardDescription>{t("connect.import.clearHint")}</CardDescription>
          <ConfirmAction
            label={t("connect.import.clearConfirm")}
            title={t("connect.import.clearQuestion", { count: total })}
            hint={t("connect.import.clearHint")}
            confirm={t("connect.import.clearYes")}
            action={clearConnectAction}
          />
        </Card>
      )}
    </div>
  );
}
