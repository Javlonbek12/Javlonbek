// @vitest-environment node
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as sourceDownload } from "@/app/api/connect/source/route";
import { todayInTimezone } from "@/lib/dates";
import { db } from "@/lib/db";
import { findGaps } from "@/modules/connect/date-gaps";
import { CONNECT_SAMPLES, connectSampleWorkbook, SAMPLE_MARK } from "@/modules/connect/samples";
import {
  clearConnectData,
  connectCoverage,
  connectHowTo,
  connectLoaded,
  connectUploaders,
  HOWTO_MAX,
  importConnectFiles,
  saveConnectHowTo,
} from "@/modules/connect/service";
import { connectSources, exportDayOf } from "@/modules/connect/sources";
import { withAccess } from "@/modules/core/access/actor";
import { createSessionToken, SESSION_COOKIE } from "@/modules/core/auth/session";
import { createTestUser, resetDb } from "@/tests/helpers/db";

// The upload page's real samples: the last uploaded file of each kind is kept on the disk and
// given back to those who upload; the owner's own steps; what the page reads about what is
// loaded. All the data is the synthetic samples with their mark taken off.

const SECRET = "test-session-secret-test-session-secret";
const FOLDER = path.resolve(".test-uploads", "connect", "sources");
const request = (url: string, userId?: string) =>
  new Request(
    `http://localhost${url}`,
    userId
      ? { headers: { cookie: `${SESSION_COOKIE}=${createSessionToken(userId, SECRET)}` } }
      : undefined,
  );
// The samples with the mark taken off for these kinds (rows a person would put in themselves),
// their texts changed by `edit`; the other sheets stay samples.
const own = (kinds: string[], edit: (text: string) => string = (text) => text) =>
  CONNECT_SAMPLES.map((sample) =>
    kinds.includes(sample.kind)
      ? {
          ...sample,
          rows: sample.rows.map((row) =>
            row.map((cell) =>
              typeof cell === "string" ? edit(cell.replace(SAMPLE_MARK, "").trim()) : cell,
            ),
          ),
        }
      : sample,
  );
const ALL = CONNECT_SAMPLES.map((s) => s.kind);
const book = (kinds: string[], edit?: (text: string) => string) =>
  connectSampleWorkbook({ samples: own(kinds, edit) });
const files = async () => (await readdir(FOLDER).catch(() => [])).sort();

describe("the last uploaded file of each kind", () => {
  beforeEach(async () => {
    await resetDb();
    await rm(FOLDER, { recursive: true, force: true });
  });

  it("is kept for every kind the upload wrote rows of, under a name of the app's own", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const name = "Тестовая выгрузка's 23.11.2026 18_01_45.xlsx";
    const buffer = await book(ALL);
    await importConnectFiles(owner, [{ name, buffer }]);

    const sources = await db.connectSource.findMany();
    expect(sources.map((s) => s.kind).sort()).toEqual([...ALL].sort());
    // One workbook serves all its kinds: stored once.
    expect(new Set(sources.map((s) => s.path)).size).toBe(1);
    const [stored] = await files();
    expect(await files()).toHaveLength(1);
    expect(sources[0]!.path).toBe(path.join("connect", "sources", stored!));
    // Nothing of the uploaded name is in the path.
    expect(stored).toMatch(/^[0-9a-f-]{36}\.xlsx$/);
    expect(Buffer.compare(await readFile(path.join(FOLDER, stored!)), buffer)).toBe(0);
    for (const source of sources) {
      expect(source).toMatchObject({ fileName: name, sizeBytes: buffer.length, userId: owner.id });
      expect(source.rows, source.kind).toBeGreaterThan(0);
    }
    // The days of each kind in the file; the kinds without days have none.
    const oos = sources.find((s) => s.kind === "OOS")!;
    expect(oos).toMatchObject({ from: "2026-11-02", to: "2026-11-07", rows: 4 });
    expect(sources.find((s) => s.kind === "CLIENT")).toMatchObject({ from: null, to: null });
    // The name says when the export was made (after its last record, not after today).
    expect(oos.exportDay).toBe("2026-11-23");
    const listed = await connectSources();
    expect(listed.get("SALE")).toMatchObject({ fileName: name, user: owner.firstName });
  });

  it("only the latest per kind stays; a file nothing points to is removed", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await importConnectFiles(owner, [{ name: "all.xlsx", buffer: await book(ALL) }]);
    const [first] = await files();
    // Sales alone, in the samples file: the sheets left as samples are no upload of their kind.
    await importConnectFiles(owner, [{ name: "sales.xlsx", buffer: await book(["SALE"]) }]);
    expect(await files()).toHaveLength(2);
    const sale = await db.connectSource.findUniqueOrThrow({ where: { kind: "SALE" } });
    expect(sale.fileName).toBe("sales.xlsx");
    expect(sale.path).not.toContain(first!);
    expect((await db.connectSource.findUniqueOrThrow({ where: { kind: "OOS" } })).fileName).toBe(
      "all.xlsx",
    );
    // Everything again: the two files before it are gone from the disk.
    await importConnectFiles(owner, [{ name: "again.xlsx", buffer: await book(ALL) }]);
    const left = await files();
    expect(left).toHaveLength(1);
    expect(left).not.toContain(first);
    expect(new Set((await db.connectSource.findMany()).map((s) => s.fileName))).toEqual(
      new Set(["again.xlsx"]),
    );
  });

  it("the samples file and an export older than what is loaded are not kept", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await expect(
      importConnectFiles(owner, [{ name: "samples.xlsx", buffer: await connectSampleWorkbook() }]),
    ).rejects.toMatchObject({ code: "sample" });
    expect(await db.connectSource.count()).toBe(0);
    expect(await files()).toEqual([]);

    // The same checks exported in December, then the export of November uploaded after it.
    const later = await book(["OOS"], (text) => text.replace(".11.2026", ".12.2026"));
    await importConnectFiles(owner, [{ name: "oos-2026-12-08.xlsx", buffer: later }]);
    const old = await importConnectFiles(owner, [
      { name: "oos-2026-11-08.xlsx", buffer: await book(["OOS"]) },
    ]);
    expect(old[0]!.sheets[0]).toMatchObject({ kind: "OOS", created: 0, updated: 0, kept: 4 });
    const source = await db.connectSource.findUniqueOrThrow({ where: { kind: "OOS" } });
    expect(source.fileName).toBe("oos-2026-12-08.xlsx");
    expect(await files()).toHaveLength(1);
  });

  it("an export of earlier days put in afterwards takes the file, not the day the data is as of", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await importConnectFiles(owner, [{ name: "oos-2026-11-20.xlsx", buffer: await book(["OOS"]) }]);
    const first = await db.connectSource.findUniqueOrThrow({ where: { kind: "OOS" } });
    expect(first.exportDay).toBe("2026-11-20");
    // October's checks — other IDs, earlier times — exported back then and uploaded now.
    const october = CONNECT_SAMPLES.map((sample) =>
      sample.kind !== "OOS"
        ? sample
        : {
            ...sample,
            rows: sample.rows.map((row) =>
              row.map((cell, i) =>
                i === 0 && typeof cell === "number"
                  ? cell + 100
                  : typeof cell === "string"
                    ? cell.replace(SAMPLE_MARK, "").trim().replace(".11.2026", ".10.2026")
                    : cell,
              ),
            ),
          },
    );
    const result = await importConnectFiles(owner, [
      { name: "oos-2026-10-31.xlsx", buffer: await connectSampleWorkbook({ samples: october }) },
    ]);
    expect(result[0]!.sheets[0]).toMatchObject({ kind: "OOS", created: 4, kept: 0 });
    expect(result[0]!.sheets[0]!.newer).not.toBeNull();
    const second = await db.connectSource.findUniqueOrThrow({ where: { kind: "OOS" } });
    expect(second).toMatchObject({
      fileName: "oos-2026-10-31.xlsx",
      from: "2026-10-02",
      to: "2026-10-07",
      exportDay: "2026-11-20",
    });
    // A fresher export without a date in its name: as of the day it is uploaded.
    const fresh = await book(["OOS"], (text) => text.replace("02.11.2026", "24.11.2026"));
    await importConnectFiles(owner, [{ name: "oos.xlsx", buffer: fresh }]);
    expect((await db.connectSource.findUniqueOrThrow({ where: { kind: "OOS" } })).exportDay).toBe(
      todayInTimezone("Asia/Tashkent"),
    );
  });

  it("not being able to keep the file does not fail the upload", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    // The folder cannot be made: a file stands in its place.
    await mkdir(path.dirname(FOLDER), { recursive: true });
    await writeFile(FOLDER, "not a folder");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await importConnectFiles(owner, [
        { name: "all.xlsx", buffer: await book(ALL) },
      ]);
      expect(result[0]!.sheets.every((s) => s.created > 0)).toBe(true);
      expect(await db.connectRecord.count()).toBeGreaterThan(0);
      expect(await db.connectSource.count()).toBe(0);
      expect(logged).toHaveBeenCalledTimes(1);
      // The log says what failed, not the file's name.
      expect(logged.mock.calls[0]!.join(" ")).not.toContain("all.xlsx");
    } finally {
      logged.mockRestore();
      await rm(FOLDER, { force: true });
    }
  });

  it("is downloaded by those who upload, under the name it had", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const member = await createTestUser("MEMBER");
    const name = "Тестовая выгрузка's (копия) 23.11.2026.xlsx";
    const buffer = await book(["SALE"]);

    expect((await sourceDownload(request("/api/connect/source?kind=SALE"))).status).toBe(401);
    expect((await sourceDownload(request("/api/connect/source?kind=SALE", member.id))).status).toBe(
      403,
    );
    expect((await sourceDownload(request("/api/connect/source?kind=NOPE", owner.id))).status).toBe(
      400,
    );
    expect((await sourceDownload(request("/api/connect/source", owner.id))).status).toBe(400);
    // Nothing uploaded yet.
    expect((await sourceDownload(request("/api/connect/source?kind=SALE", owner.id))).status).toBe(
      404,
    );

    await importConnectFiles(owner, [{ name, buffer }]);
    const response = await sourceDownload(request("/api/connect/source?kind=SALE", owner.id));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("spreadsheetml");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const disposition = response.headers.get("Content-Disposition")!;
    expect(disposition).toMatch(/^attachment; /);
    expect(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(disposition)![1]!)).toBe(name);
    expect(Buffer.compare(Buffer.from(await response.arrayBuffer()), buffer)).toBe(0);
    // A kind this file had no rows of has no file.
    expect((await sourceDownload(request("/api/connect/source?kind=OOS", owner.id))).status).toBe(
      404,
    );

    // The path is the table's, and only a file of the folder is ever given.
    await db.connectSource.update({
      where: { kind: "SALE" },
      data: { path: path.join("connect", "sources", "..", "..", "..", "package.json") },
    });
    expect((await sourceDownload(request("/api/connect/source?kind=SALE", owner.id))).status).toBe(
      404,
    );
    // The row is there, the file is gone.
    const [stored] = await files();
    await db.connectSource.update({
      where: { kind: "SALE" },
      data: { path: path.join("connect", "sources", stored!) },
    });
    await rm(path.join(FOLDER, stored!));
    expect((await sourceDownload(request("/api/connect/source?kind=SALE", owner.id))).status).toBe(
      404,
    );
  });

  it("goes with «Удалить все загруженные данные»", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    await importConnectFiles(owner, [{ name: "all.xlsx", buffer: await book(ALL) }]);
    expect(await files()).toHaveLength(1);
    await clearConnectData(owner);
    expect(await db.connectSource.count()).toBe(0);
    expect(await files()).toEqual([]);
    expect(await db.connectRecord.count()).toBe(0);
  });

  it("the day an export was made: the date in its name when it can be true", () => {
    const made = (name: string, latest: string | null = "2026-11-23") =>
      exportDayOf(name, latest, "2026-12-01");
    expect(made("oos-orders-2026-11-23.xlsx")).toBe("2026-11-23");
    expect(made("Тест 24.11.2026 18_01_45.xlsx")).toBe("2026-11-24");
    expect(made("export-2026-11-25_2.xlsx", null)).toBe("2026-11-25");
    // No date, a date before the file's last record, a date after today, not a date.
    expect(made("export.xlsx")).toBe("2026-12-01");
    expect(made("export-2026-11-20.xlsx")).toBe("2026-12-01");
    expect(made("export-2026-12-24.xlsx")).toBe("2026-12-01");
    expect(made("export-2026-13-45.xlsx")).toBe("2026-12-01");
  });
});

describe("what the upload page reads", () => {
  beforeEach(async () => {
    await resetDb();
    await rm(FOLDER, { recursive: true, force: true });
  });

  it("what is loaded: rows and days of each kind, the route's months, who uploaded", async () => {
    const owner = await withAccess(
      await createTestUser("OWNER", { firstName: "Тестовый владелец" }),
    );
    await importConnectFiles(owner, [{ name: "export 23.11.2026.xlsx", buffer: await book(ALL) }]);
    const { coverage, rows } = await connectLoaded("Asia/Tashkent");
    const today = todayInTimezone("Asia/Tashkent");
    // The rows as the files have them; the analytics page reads the same facts.
    expect(rows.find((r) => r.kind === "OOS")).toMatchObject({ count: 4, at: expect.any(Date) });
    expect(await connectCoverage("Asia/Tashkent")).toEqual(coverage);
    expect(coverage.kinds.OOS).toMatchObject({
      rows: 4,
      from: "2026-11-02",
      to: "2026-11-07",
      loadedDay: today,
      exportDay: "2026-11-23",
    });
    expect(coverage.days.OOS).toEqual({
      "2026-11-02": 1,
      "2026-11-05": 1,
      "2026-11-06": 1,
      "2026-11-07": 1,
    });
    // Smart Up visits: the days with a visit made, not the plans.
    const made = await db.connectRecord.findMany({ where: { kind: "SU_VISIT" } });
    const factDays = [
      ...new Set(
        made.flatMap((r) => {
          const day = (r.data as { factDay?: string | null }).factDay;
          return day ? [day] : [];
        }),
      ),
    ].sort();
    expect(Object.keys(coverage.days.SU_VISIT ?? {}).sort()).toEqual(factDays);
    expect(coverage.kinds.SU_VISIT).toMatchObject({ from: factDays[0], to: factDays.at(-1) });
    // The tables have no days.
    expect(coverage.kinds.CLIENT).toMatchObject({ from: null, to: null, loadedDay: today });
    // The route analysis: its month and the day its export reaches.
    const route = await db.connectRecord.findFirstOrThrow({ where: { kind: "ROUTE" } });
    expect(coverage.routeMonths).toEqual({ [route.month]: route.day });
    expect(coverage.legacySales).toBeNull();
    expect((await connectUploaders()).get("SALE")).toBe("Тестовый владелец");
    // The findings are made of it without an error (the samples are a few rows of one week).
    expect(Array.isArray(findGaps(coverage, today))).toBe(true);

    // A store's day of sales stored before the rep and the money were read: the upload page
    // finds its days (every sales row is read for it); the analytics page does not look.
    const sale = await db.connectRecord.findFirstOrThrow({ where: { kind: "SALE" } });
    const { blocks, sum, staff, tsm, ...old } = sale.data as Record<string, unknown>;
    expect([blocks, sum, staff, tsm].filter((v) => v !== undefined).length).toBeGreaterThan(0);
    await db.connectRecord.create({
      data: {
        kind: "SALE",
        externalId: `${sale.storeCode}|2026-10-30`,
        storeCode: sale.storeCode,
        storeName: sale.storeName,
        day: "2026-10-30",
        month: "2026-10",
        importId: sale.importId,
        data: { ...old, id: `${sale.storeCode}|2026-10-30`, day: "2026-10-30" } as object,
      },
    });
    expect((await connectLoaded("Asia/Tashkent")).coverage.legacySales).toEqual({
      from: "2026-10-30",
      to: "2026-10-30",
    });
    expect((await connectCoverage("Asia/Tashkent")).legacySales).toBeNull();
  });

  it("the owner's own steps: plain text, a limit, the owner only", async () => {
    const owner = await withAccess(await createTestUser("OWNER"));
    const manager = await withAccess(await createTestUser("MANAGER"));
    expect(await connectHowTo()).toEqual({});
    await expect(saveConnectHowTo(manager, "SALE", "шаги")).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(saveConnectHowTo(owner, "NOPE", "шаги")).rejects.toMatchObject({
      code: "unknown",
    });
    expect(
      await saveConnectHowTo(
        owner,
        "SALE",
        "  Отчёты →   Продажи\r\n\r\n\r\n\r\nКнопка «Excel»\t \n",
      ),
    ).toBe("Отчёты → Продажи\n\nКнопка «Excel»");
    await saveConnectHowTo(owner, "OOS", "я".repeat(HOWTO_MAX + 50));
    const saved = await connectHowTo();
    expect(saved.SALE).toBe("Отчёты → Продажи\n\nКнопка «Excel»");
    expect(saved.OOS).toHaveLength(HOWTO_MAX);
    // An empty text takes the steps away; the other kinds keep theirs.
    expect(await saveConnectHowTo(owner, "SALE", "   ")).toBe("");
    expect(Object.keys(await connectHowTo())).toEqual(["OOS"]);
    // Clearing the data leaves the steps: they are about the exports, not about what is loaded.
    await clearConnectData(owner);
    expect(Object.keys(await connectHowTo())).toEqual(["OOS"]);
  });
});
