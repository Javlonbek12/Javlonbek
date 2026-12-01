"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { ConnectUploadResult } from "@/app/(app)/connect/actions";
import { useT } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TranslationKey } from "@/lib/i18n";
import { isUploadProblem, problemLine } from "@/modules/connect/upload-lines";

// The server takes up to 50 MB per file (the request limit is 51 MB): Smart Up's sales report of
// three months is over 20 MB.
export const MAX_FILE_MB = 50;

// Sends the chosen exports one per request: together they may be far bigger than one request
// may carry. A file over the limit is refused here, with its name, before anything is sent. A
// file the server does not know (no sheet with the columns of an export, or the samples file as
// downloaded) does not stop the others: it is named in the result next to what was loaded —
// and only when nothing at all was loaded is it the error.
export function ConnectUploadForm({
  action,
}: {
  action: (form: FormData) => Promise<ConnectUploadResult>;
}) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const files = [...(input.current?.files ?? [])];
    if (files.length === 0) return setError(t("connect.import.errors.empty"));
    const big = files.filter((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (big.length > 0)
      return setError(
        t("connect.import.errors.fileTooBig", {
          names: big.map((f) => f.name).join(", "),
          mb: MAX_FILE_MB,
        }),
      );
    setError(null);
    const lines: string[] = [];
    // The files not loaded, each with why, and whether any file was.
    const refused: string[] = [];
    let loaded = false;
    const why = (file: File, code: string) =>
      `${file.name}: ${t(`connect.import.errors.${code}` as TranslationKey)}`;
    const show = () =>
      router.push(`/connect/import?${new URLSearchParams({ done: lines.join("\n") })}`);
    for (const [i, file] of files.entries()) {
      setProgress({ n: i + 1, total: files.length });
      const form = new FormData();
      form.set("files", file);
      const result = await action(form).catch(() => ({ error: "failed", lines: [] }));
      if (isUploadProblem(result.error)) {
        // Not an export the server knows: the other files are still loaded.
        lines.push(problemLine(file.name, result.error));
        refused.push(why(file, result.error));
        continue;
      }
      if (result.error) {
        setProgress(null);
        // What was already loaded stays loaded; say which file stopped it.
        if (loaded) show();
        return setError(why(file, result.error));
      }
      loaded = true;
      lines.push(...result.lines);
    }
    setProgress(null);
    // Nothing was loaded: the page has nothing new to show.
    if (!loaded) return setError(refused.join("\n"));
    if (input.current) input.current.value = "";
    show();
  }

  return (
    <form onSubmit={upload} className="flex flex-col gap-3">
      <Input
        ref={input}
        type="file"
        name="files"
        multiple
        required
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        aria-label={t("connect.import.files")}
        className="h-auto py-1.5"
        onChange={() => setError(null)}
      />
      {error && (
        <p role="alert" className="text-destructive text-sm whitespace-pre-line">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={progress !== null}>
          {progress
            ? t("connect.import.progress", { n: progress.n, total: progress.total })
            : t("connect.import.submit")}
        </Button>
      </div>
    </form>
  );
}
