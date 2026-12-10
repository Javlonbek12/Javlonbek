// The e2e accounts (run by the global setup with tsx, before `prisma db seed`, which needs an owner
// for the demo planograms), the synthetic Connect samples (2–8.11.2026) loaded as data, so
// «Аналитика Connect» has its levels and blocks, and the synthetic months of «Запуски SKU».
import { db } from "@/lib/db";
import { CONNECT_SAMPLES, connectSampleWorkbook, SAMPLE_MARK } from "@/modules/connect/samples";
import { importConnectFiles } from "@/modules/connect/service";
import { withAccess } from "@/modules/core/access/actor";
import {
  rowsOfMonth,
  SAMPLE_MONTHS,
  SAMPLE_ROWS,
  sampleWorkbook,
} from "@/modules/launches/samples";
import { uploadLaunchMonth } from "@/modules/launches/service";

import { ACCOUNTS, assertTestDatabase } from "./env";

async function main() {
  assertTestDatabase(process.env.DATABASE_URL);
  for (const account of Object.values(ACCOUNTS)) {
    await db.user.create({
      data: {
        telegramId: BigInt(account.telegramId),
        firstName: account.firstName,
        role: "OWNER",
      },
    });
  }
  // The samples with their mark taken off: rows as a person would load them.
  const samples = CONNECT_SAMPLES.map((sample) => ({
    ...sample,
    rows: sample.rows.map((row) =>
      row.map((cell) => (typeof cell === "string" ? cell.replace(SAMPLE_MARK, "").trim() : cell)),
    ),
  }));
  const owner = await db.user.findUniqueOrThrow({
    where: { telegramId: BigInt(ACCOUNTS.desktop.telegramId) },
  });
  await importConnectFiles(await withAccess(owner), [
    { name: "connect.xlsx", buffer: await connectSampleWorkbook({ samples }) },
  ]);
  for (const month of SAMPLE_MONTHS)
    await uploadLaunchMonth(await withAccess(owner), {
      name: `${month}.xlsx`,
      buffer: await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, month)),
    });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
