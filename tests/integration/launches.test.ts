// @vitest-environment node
import { readdir, rm } from "node:fs/promises";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { GET as exportGrid } from "@/app/api/launches/export/route";
import { GET as sourceDownload } from "@/app/api/launches/source/route";
import { GET as storesDownload } from "@/app/api/launches/stores/route";
import { db } from "@/lib/db";
import { importConnectFiles } from "@/modules/connect/service";
import { withAccess } from "@/modules/core/access/actor";
import { createSessionToken, SESSION_COOKIE } from "@/modules/core/auth/session";
import { DEFAULT_FILTERS } from "@/modules/launches/filters";
import { launchContext, launchDataset } from "@/modules/launches/load";
import { LaunchError } from "@/modules/launches/parse";
import {
  rowsOfMonth,
  SAMPLE_MONTHS,
  SAMPLE_ROWS,
  sampleWorkbook,
} from "@/modules/launches/samples";
import { deleteLaunchMonth, launchMonths, uploadLaunchMonth } from "@/modules/launches/service";
import { launchRows } from "@/modules/launches/views";
import { createTestUser, resetDb } from "@/tests/helpers/db";

// Upload → storage → the pages' numbers, on the synthetic months (modules/launches/samples.ts).
// The section keeps its own tables: Connect's records are never touched, and Connect's upload of
// the same export never writes the section's months.

const SECRET = "test-session-secret-test-session-secret";
const FOLDER = path.resolve(".test-uploads", "launches", "sources");
const request = (url: string, userId: string) =>
  new Request(`http://localhost${url}`, {
    headers: { cookie: `${SESSION_COOKIE}=${createSessionToken(userId, SECRET)}` },
  });

async function uploadAll(actor: Awaited<ReturnType<typeof withAccess>>) {
  for (const month of SAMPLE_MONTHS)
    await uploadLaunchMonth(actor, {
      name: `Тест ${month}.xlsx`,
      buffer: await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, month)),
    });
}

describe("«Запуски SKU»: upload and storage", () => {
  beforeEach(async () => {
    await resetDb();
    await rm(FOLDER, { recursive: true, force: true });
  });

  it("stores each month, counts the pages from them, and leaves Connect alone", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await uploadAll(owner);
    const months = await launchMonths();
    expect(months.map((m) => m.month)).toEqual([...SAMPLE_MONTHS].reverse());
    expect(months.reduce((a, m) => a + m.rows, 0)).toBe(SAMPLE_ROWS.length);
    expect(months.find((m) => m.month === "2026-02")).toMatchObject({ negatives: 1, sellIn: 1500 });
    expect(await db.connectRecord.count()).toBe(0);
    expect(await db.connectSource.count()).toBe(0);

    const ds = (await launchDataset())!;
    const rows = launchRows(launchContext(ds, DEFAULT_FILTERS), "sku");
    const launch = rows.find((r) => r.launch.name === "ESSE Test New")!;
    expect(launch.stats).toMatchObject({ listed: 2, base: 4, volume: 42, sellIn: 1000 });

    // Only the last file is kept, and given back as it was uploaded.
    expect(await readdir(FOLDER)).toHaveLength(1);
    const download = await sourceDownload(request("/api/launches/source", owner.id));
    expect(download.status).toBe(200);
    expect(decodeURIComponent(download.headers.get("content-disposition") ?? "")).toContain(
      "Тест 2026-03.xlsx",
    );
  });

  it("uploading a month again replaces it; deleting a month removes it", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await uploadAll(owner);
    const before = (await launchDataset())!;
    const again = await uploadLaunchMonth(owner, {
      name: "Тест февраль 2026.xlsx",
      buffer: await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, "2026-02").slice(0, 3)),
    });
    expect(again).toMatchObject({
      month: "2026-02",
      replaced: true,
      rows: 3,
      nameMonth: "2026-02",
    });
    expect(await db.launchMonth.count()).toBe(3);
    const after = (await launchDataset())!;
    expect(after).not.toBe(before);
    expect(after.rows).toBe(SAMPLE_ROWS.length - rowsOfMonth(SAMPLE_ROWS, "2026-02").length + 3);

    await deleteLaunchMonth(owner, "2026-03");
    expect((await launchMonths()).map((m) => m.month)).toEqual(["2026-02", "2026-01"]);
  });

  it("only the owner, managers and Connect's leads upload; everyone with Connect sees", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const member = await withAccess(await createTestUser("MEMBER"));
    const book = await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, "2026-02"));
    await expect(
      uploadLaunchMonth(member, { name: "x.xlsx", buffer: book }),
    ).rejects.toBeInstanceOf(LaunchError);
    const manager = await withAccess(await createTestUser("MANAGER"));
    await uploadLaunchMonth(manager, { name: "x.xlsx", buffer: book });
    expect(await db.launchMonth.count()).toBe(1);
    // A member without «Аналитика Connect» (the default) gets nothing from the downloads.
    const denied = await exportGrid(request("/api/launches/export?format=csv", member.id));
    expect(denied.status).toBe(403);
    const csv = await exportGrid(request("/api/launches/export?format=csv&w=14", owner.id));
    expect(csv.status).toBe(200);
    const text = await csv.text();
    // Only February is loaded: «ESSE Test New» starts on its first day (cut on the left).
    expect(text).toContain("Pine Test A");
    expect(text).not.toContain("ESSE Test New");
    expect(text).toContain("D+14");
  });

  it("names the missing columns of a wrong file", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const book = await sampleWorkbook(SAMPLE_ROWS.slice(0, 3), { leave: ["date"] });
    await expect(uploadLaunchMonth(owner, { name: "x.xlsx", buffer: book })).rejects.toMatchObject({
      code: "columns",
      details: ["Дата доставки"],
    });
    expect(await db.launchMonth.count()).toBe(0);
  });

  it("Connect's upload of the same export does not write the section's months", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const book = await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, "2026-02"));
    await importConnectFiles(owner, [{ name: "Продажи.xlsx", buffer: book }]);
    expect(await db.connectRecord.count()).toBeGreaterThan(0);
    expect(await db.launchMonth.count()).toBe(0);
    expect(await launchDataset()).toBeNull();
  });

  it("gives the listed points of a launch as CSV", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await uploadAll(owner);
    const response = await storesDownload(
      request(`/api/launches/stores?l=${encodeURIComponent("s:ESSE Test New")}`, owner.id),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain("900001");
    expect(text).toContain("900002");
    expect(text).not.toContain("900003");
  });
});
