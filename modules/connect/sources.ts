import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { isDateString, todayInTimezone } from "@/lib/dates";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { displayName } from "@/modules/core/users/display-name";

// The last file uploaded of each kind, kept as it was: the upload page offers it as the sample a
// person recognises their own export by («Последний загруженный файл»). The bytes are on the
// uploads volume (persisted and backed up), in a folder of Connect's own, under a random name —
// the name it was uploaded under is only stored in the table and given back on download.

const FOLDER = path.join("connect", "sources");
const FILE_NAME = /^[0-9a-f-]{36}\.xlsx$/;
// A file nothing refers to is left alone this long: another upload may be writing it right now.
const ORPHAN_AGE_MS = 10 * 60_000;

const uploadRoot = () => path.resolve(getEnv().UPLOAD_DIR);
const folder = () => path.join(uploadRoot(), FOLDER);

// The day an export was made: the date in its name («…-2026-11-23.xlsx», «…23.11.2026
// 18_01_45.xlsx») when it has one that can be true — not before the file's own latest record
// and not after the day it is uploaded on; otherwise that upload day.
export function exportDayOf(name: string, latestRecordDay: string | null, uploadDay: string) {
  const found = [
    ...[...name.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)].map((m) => `${m[1]}-${m[2]}-${m[3]}`),
    ...[...name.matchAll(/(\d{2})\.(\d{2})\.(\d{4})/g)].map((m) => `${m[3]}-${m[2]}-${m[1]}`),
  ].filter(
    (day) => isDateString(day) && day <= uploadDay && (!latestRecordDay || day >= latestRecordDay),
  );
  return found.sort().at(-1) ?? uploadDay;
}

export type SourceKind = {
  kind: ConnectKind;
  rows: number;
  from: string | null;
  to: string | null;
  // The file's records of this kind are older than what was loaded before it (an export of
  // last month put in after this month's).
  older: boolean;
};

// Keeps an uploaded file for the kinds it wrote rows of (the caller says which), in place of
// what was kept for them before; the files no kind points to any more are removed.
export async function storeConnectSources(
  userId: string,
  file: { name: string; buffer: Buffer },
  kinds: SourceKind[],
  // The latest record time in the file, "YYYY-MM-DDTHH:mm" (null: its rows have no times).
  latest: string | null,
) {
  if (!kinds.length) return;
  const relative = path.join(FOLDER, `${randomUUID()}.xlsx`);
  await mkdir(folder(), { recursive: true });
  await writeFile(path.join(uploadRoot(), relative), file.buffer);
  const before = await db.connectSource.findMany({
    where: { kind: { in: kinds.map((k) => k.kind) } },
  });
  const made = exportDayOf(
    file.name,
    latest?.slice(0, 10) ?? null,
    todayInTimezone(getEnv().DEFAULT_TIMEZONE),
  );
  const now = new Date();
  await db.$transaction(
    kinds.map(({ kind, rows, from, to, older }) => {
      const was = before.find((b) => b.kind === kind)?.exportDay;
      const data = {
        fileName: file.name.slice(0, 200),
        path: relative,
        sizeBytes: file.buffer.length,
        rows,
        from,
        to,
        // An older export put in afterwards does not make the kind's data older.
        exportDay: older && was ? was : made,
        userId,
        createdAt: now,
      };
      return db.connectSource.upsert({ where: { kind }, create: { kind, ...data }, update: data });
    }),
  );
  await removeUnused(before.map((b) => b.path));
}

// Removes the stored files no row refers to: those just replaced, and any older leftover.
async function removeUnused(replaced: string[] = []) {
  const used = new Set(
    (await db.connectSource.findMany({ select: { path: true } })).map((s) => s.path),
  );
  const names = await readdir(folder()).catch(() => [] as string[]);
  for (const name of names) {
    if (!FILE_NAME.test(name)) continue;
    const relative = path.join(FOLDER, name);
    if (used.has(relative)) continue;
    const absolute = path.join(folder(), name);
    const old = await stat(absolute)
      .then((s) => Date.now() - s.mtimeMs > ORPHAN_AGE_MS)
      .catch(() => false);
    if (replaced.includes(relative) || old) await rm(absolute, { force: true });
  }
}

// The files kept, by kind, with who uploaded each.
export async function connectSources() {
  const rows = await db.connectSource.findMany();
  const ids = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
  const users = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, displayName(u)]));
  return new Map(
    rows.map((r) => [r.kind, { ...r, user: (r.userId && nameOf.get(r.userId)) || null }]),
  );
}

// The file kept for a kind and where it is on the disk (null: none). The path comes from the
// table only, and only a file of this folder is ever given.
export async function connectSourceFile(kind: ConnectKind) {
  const source = await db.connectSource.findUnique({ where: { kind } });
  if (!source) return null;
  const name = path.basename(source.path);
  if (!FILE_NAME.test(name) || source.path !== path.join(FOLDER, name)) return null;
  return { source, absolutePath: path.join(folder(), name) };
}

// With «Удалить все загруженные данные»: the rows and the files.
export async function removeConnectSources() {
  await db.connectSource.deleteMany();
  await rm(folder(), { recursive: true, force: true });
}
