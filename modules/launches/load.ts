import { db } from "@/lib/db";

import { decodeMonth } from "./codec";
import { makeContext, type Context } from "./compute";
import { buildDataset, type Dataset } from "./dataset";
import { rowsKey, type LaunchFilters } from "./filters";

// The uploaded months, in memory once per version of the data (the months and when each was
// uploaded): every request asks the database only for that version, and builds the dataset again
// when it changed (an upload in this process forgets it at once, see forgetLaunchData). The
// contexts of the last few filter sets are kept too: going from page to page with the same
// filters counts the rows only once.

const CONTEXTS = 4;

let cached: { key: string; dataset: Dataset | null } | null = null;
let building: { key: string; promise: Promise<Dataset | null> } | null = null;
const contexts = new Map<string, Context>();

export function forgetLaunchData() {
  cached = null;
  building = null;
  contexts.clear();
}

async function version() {
  const months = await db.launchMonth.findMany({
    select: { month: true, rows: true, createdAt: true },
    orderBy: { month: "asc" },
  });
  return {
    key: months.map((m) => `${m.month}@${m.createdAt.getTime()}`).join(","),
    months,
  };
}

export async function launchDataset(): Promise<Dataset | null> {
  const { key, months } = await version();
  if (cached?.key === key) return cached.dataset;
  if (building?.key !== key) {
    const promise = buildDataset(key, months, async (month) => {
      const row = await db.launchMonth.findUniqueOrThrow({
        where: { month },
        select: { data: true },
      });
      return decodeMonth(row.data);
    });
    building = { key, promise };
  }
  const current = building;
  const dataset = await current.promise;
  if (building === current) {
    building = null;
    cached = { key, dataset };
    contexts.clear();
  }
  return dataset;
}

// The context of a request: the rows counted for its filters.
export function launchContext(dataset: Dataset, f: LaunchFilters): Context {
  const key = `${dataset.key}#${rowsKey(f)}`;
  const found = contexts.get(key);
  if (found) {
    // Most recently used last.
    contexts.delete(key);
    contexts.set(key, found);
    return { ...found, f };
  }
  const context = makeContext(dataset, f);
  contexts.set(key, context);
  while (contexts.size > CONTEXTS) contexts.delete(contexts.keys().next().value!);
  return context;
}
