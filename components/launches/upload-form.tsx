"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { LaunchUploadResult } from "@/app/(app)/launches/actions";
import { useLocale, useT } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { intlLocale, type TranslationKey } from "@/lib/i18n";

type Line = { file: string; ok: boolean; text: string; notes: string[] };

// Sends the chosen months one per request («Загружено 3 из 13…»): together they are far bigger
// than a request may carry. A file that cannot be loaded is named with why and does not stop the
// others. A file over the limit is refused here, before anything is sent.
export function LaunchUploadForm({
  action,
  maxMb,
}: {
  action: (form: FormData) => Promise<LaunchUploadResult>;
  maxMb: number;
}) {
  const t = useT();
  const locale = intlLocale(useLocale());
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const month = (value: string) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${value}-01T00:00:00Z`),
    );
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const files = [...(input.current?.files ?? [])];
    if (!files.length) return setError(t("launches.upload.errors.empty"));
    const big = files.filter((f) => f.size > maxMb * 1024 * 1024);
    if (big.length)
      return setError(
        t("launches.upload.errors.fileTooBig", {
          mb: maxMb,
          names: big.map((f) => f.name).join(", "),
        }),
      );
    setError(null);
    const done: Line[] = [];
    setLines([]);
    for (const [i, file] of files.entries()) {
      setProgress({ n: i, total: files.length });
      const form = new FormData();
      form.set("file", file);
      const result: LaunchUploadResult = await action(form).catch(() => ({
        ok: false as const,
        error: "failed",
        details: [],
      }));
      if (!result.ok) {
        done.push({
          file: file.name,
          ok: false,
          text: t(`launches.upload.errors.${result.error}` as TranslationKey, {
            names: result.details.join(", "),
          }),
          notes: [],
        });
      } else {
        const s = result.summary;
        const notes: string[] = [];
        if (s.nameMonth && s.nameMonth !== s.month)
          notes.push(
            t("launches.upload.warnName", { name: month(s.nameMonth), month: month(s.month) }),
          );
        if (s.badDates)
          notes.push(
            t("launches.upload.warnBadDates", {
              count: number(s.badDates),
              rows: s.badDateRows.join(", "),
            }),
          );
        if (s.badQty) notes.push(t("launches.upload.warnBadQty", { count: number(s.badQty) }));
        if (s.otherMonth)
          notes.push(t("launches.upload.warnOtherMonth", { count: number(s.otherMonth) }));
        if (s.negatives) notes.push(t("launches.upload.negatives", { count: number(s.negatives) }));
        done.push({
          file: file.name,
          ok: true,
          text: t("launches.upload.line", {
            file: file.name,
            month: month(s.month),
            rows: number(s.rows),
            replaced: s.replaced ? t("launches.upload.replaced") : "",
          }),
          notes,
        });
      }
      setLines([...done]);
      setProgress({ n: i + 1, total: files.length });
    }
    setProgress(null);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <form onSubmit={upload} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("launches.upload.files")}
        <Input
          ref={input}
          type="file"
          name="file"
          multiple
          required
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="h-auto py-1.5 font-normal"
          onChange={() => setError(null)}
        />
      </label>
      {error && (
        <p role="alert" className="text-destructive text-sm whitespace-pre-line">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={progress !== null}>
          {progress
            ? t("launches.upload.progress", { n: progress.n, total: progress.total })
            : t("launches.upload.submit")}
        </Button>
        {progress && (
          <progress
            max={progress.total}
            value={progress.n}
            aria-label={t("launches.upload.progress", { n: progress.n, total: progress.total })}
            className="h-2 w-40"
          />
        )}
      </div>
      {lines.length > 0 && (
        <ul role="status" className="flex flex-col gap-1.5 text-sm">
          {lines.map((line, i) => (
            <li
              key={i}
              className={
                line.ok
                  ? "rounded-md bg-emerald-500/10 p-2"
                  : "bg-destructive/10 text-destructive rounded-md p-2"
              }
            >
              {line.ok ? line.text : `${line.file}: ${line.text}`}
              {line.notes.length > 0 && (
                <ul className="text-muted-foreground mt-1 list-disc pl-5 text-xs">
                  {line.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
