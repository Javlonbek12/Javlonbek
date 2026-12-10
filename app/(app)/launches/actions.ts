"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/modules/core/auth/current-user";
import { LaunchError } from "@/modules/launches/parse";
import {
  deleteLaunchMonth,
  uploadLaunchMonth,
  type UploadSummary,
} from "@/modules/launches/service";

export type LaunchUploadResult =
  { ok: true; summary: UploadSummary } | { ok: false; error: string; details: string[] };

// Uploads one month (the page sends the chosen files one by one: together they are far bigger
// than a request may carry).
export async function uploadLaunchFileAction(form: FormData): Promise<LaunchUploadResult> {
  const actor = await requireUser();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "empty", details: [] };
  try {
    const summary = await uploadLaunchMonth(actor, {
      name: file.name,
      buffer: Buffer.from(await file.arrayBuffer()),
    });
    revalidatePath("/launches", "layout");
    return { ok: true, summary };
  } catch (error) {
    if (!(error instanceof LaunchError)) throw error;
    return { ok: false, error: error.code, details: error.details };
  }
}

export async function deleteLaunchMonthAction(form: FormData) {
  const actor = await requireUser();
  const month = String(form.get("month") ?? "");
  let target = "/launches/upload?deleted=1";
  try {
    await deleteLaunchMonth(actor, month);
  } catch (error) {
    if (!(error instanceof LaunchError)) throw error;
    target = `/launches/upload?error=${error.code}`;
  }
  revalidatePath("/launches", "layout");
  redirect(target);
}
