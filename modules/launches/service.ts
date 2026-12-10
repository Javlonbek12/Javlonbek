import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { Prisma } from "@/lib/generated/prisma/client";
import { canLeadConnect, canSeeConnect } from "@/modules/connect/service";
import { logActivity } from "@/modules/core/activity/service";
import type { Actor } from "@/modules/core/permissions";
import { displayName } from "@/modules/core/users/display-name";

import { encodeMonth } from "./codec";
import { forgetLaunchData } from "./load";
import { LaunchError, parseLaunchWorkbook, type MonthStats } from "./parse";

// Uploading the months of the export and what is stored of them. The section's own tables
// (LaunchMonth, LaunchSource): nothing here reads or writes Connect's records, and Connect's
// uploads never touch these.

type Viewer = Parameters<typeof canSeeConnect>[0];

// The same people as «Аналитика Connect»: whoever has the section sees it; the owner, managers
// and the people named in «Роли и доступ» upload.
export const canSeeLaunches = (user: Viewer) => canSeeConnect(user);
export const canUploadLaunches = (user: Viewer) => canLeadConnect(user);

// The server takes a file of up to this size (the request limit is 51 MB, next.config.ts).
export const MAX_FILE_MB = 50;

export type UploadSummary = {
  month: string;
  nameMonth: string | null;
  replaced: boolean;
  rows: number;
  qty: number;
  badDates: number;
  badDateRows: number[];
  badQty: number;
  otherMonth: number;
  negatives: number;
};

const FOLDER = path.join("launches", "sources");
const FILE_NAME = /^[0-9a-f-]{36}\.xlsx$/;
const uploadRoot = () => path.resolve(getEnv().UPLOAD_DIR);
const folder = () => path.join(uploadRoot(), FOLDER);
const SOURCE_ID = "last";

export async function uploadLaunchMonth(
  actor: Actor,
  file: { name: string; buffer: Buffer },
): Promise<UploadSummary> {
  if (!canUploadLaunches(actor)) throw new LaunchError("forbidden");
  if (!file.buffer.length) throw new LaunchError("empty");
  if (file.buffer.length > MAX_FILE_MB * 1024 * 1024) throw new LaunchError("tooBig");
  const parsed = await parseLaunchWorkbook(file.buffer, file.name);
  const data = encodeMonth(parsed);
  const s: MonthStats = parsed.stats;
  const before = await db.launchMonth.findUnique({
    where: { month: parsed.month },
    select: { month: true },
  });
  const row = {
    fileName: file.name.slice(0, 200),
    nameMonth: parsed.nameMonth,
    rows: s.rows,
    qty: s.qty,
    sellIn: s.sellIn,
    negatives: s.negatives,
    badDates: s.badDates,
    badQty: s.badQty,
    otherMonth: s.otherMonth,
    firstDay: s.firstDay,
    lastDay: s.lastDay,
    skus: s.skus,
    stores: s.stores,
    notGiven: s.notGiven as Prisma.InputJsonValue,
    data: new Uint8Array(data),
    dataSize: data.length,
    fileSize: file.buffer.length,
    userId: actor.id,
    createdAt: new Date(),
  };
  await db.launchMonth.upsert({
    where: { month: parsed.month },
    create: { month: parsed.month, ...row },
    update: row,
  });
  await keepSource(actor.id, file, parsed.month);
  forgetLaunchData();
  await logActivity({
    actorId: actor.id,
    action: "launches.uploaded",
    entityType: "LaunchMonth",
    entityId: parsed.month,
    details: { fileName: row.fileName, rows: s.rows, replaced: Boolean(before) },
  });
  return {
    month: parsed.month,
    nameMonth: parsed.nameMonth,
    replaced: Boolean(before),
    rows: s.rows,
    qty: s.qty,
    badDates: s.badDates,
    badDateRows: s.badDateRows,
    badQty: s.badQty,
    otherMonth: s.otherMonth,
    negatives: s.negatives,
  };
}

export async function deleteLaunchMonth(actor: Actor, month: string) {
  if (!canUploadLaunches(actor)) throw new LaunchError("forbidden");
  const { count } = await db.launchMonth.deleteMany({ where: { month } });
  forgetLaunchData();
  if (count)
    await logActivity({
      actorId: actor.id,
      action: "launches.deleted",
      entityType: "LaunchMonth",
      entityId: month,
    });
  return count > 0;
}

// The months loaded (without their rows), the latest first, with who uploaded each.
export async function launchMonths() {
  const rows = await db.launchMonth.findMany({
    omit: { data: true },
    orderBy: { month: "desc" },
  });
  const ids = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
  const users = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, displayName(u)]));
  return rows.map((r) => ({
    ...r,
    notGiven: (r.notGiven ?? {}) as MonthStats["notGiven"],
    user: (r.userId && nameOf.get(r.userId)) || null,
  }));
}
export type LaunchMonthRow = Awaited<ReturnType<typeof launchMonths>>[number];

// The last uploaded file is kept on the disk; the one it replaces is removed.
async function keepSource(userId: string, file: { name: string; buffer: Buffer }, month: string) {
  const relative = path.join(FOLDER, `${randomUUID()}.xlsx`);
  await mkdir(folder(), { recursive: true });
  await writeFile(path.join(uploadRoot(), relative), file.buffer);
  const data = {
    fileName: file.name.slice(0, 200),
    path: relative,
    sizeBytes: file.buffer.length,
    month,
    userId,
    createdAt: new Date(),
  };
  await db.launchSource.upsert({
    where: { id: SOURCE_ID },
    create: { id: SOURCE_ID, ...data },
    update: data,
  });
  for (const name of await readdir(folder()).catch(() => [] as string[]))
    if (FILE_NAME.test(name) && path.join(FOLDER, name) !== relative)
      await rm(path.join(folder(), name), { force: true });
}

export async function launchSource() {
  const source = await db.launchSource.findUnique({ where: { id: SOURCE_ID } });
  if (!source) return null;
  const name = path.basename(source.path);
  if (!FILE_NAME.test(name) || source.path !== path.join(FOLDER, name)) return null;
  return { source, absolutePath: path.join(folder(), name) };
}
