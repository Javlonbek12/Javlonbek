import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { COLUMNS } from "@/modules/launches/rules";

// Before anything is uploaded: which export to upload, and where.
export function LaunchesEmpty({ canUpload }: { canUpload: boolean }) {
  return (
    <Card className="max-w-3xl gap-3">
      <CardTitle>{t("launches.empty.title")}</CardTitle>
      <CardDescription>{t("launches.empty.text")}</CardDescription>
      <details className="text-sm">
        <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer text-xs underline underline-offset-2">
          {t("launches.upload.columnsTitle")}
        </summary>
        <ul className="text-muted-foreground mt-2 grid gap-x-6 text-xs sm:grid-cols-2">
          {Object.values(COLUMNS).map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
      {canUpload ? (
        <div>
          <Button asChild>
            <Link href="/launches/upload">{t("launches.empty.upload")}</Link>
          </Button>
        </div>
      ) : (
        <CardDescription>{t("launches.empty.noUpload")}</CardDescription>
      )}
    </Card>
  );
}
