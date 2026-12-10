import { stat } from "node:fs/promises";

import { attachmentDisposition } from "@/lib/content-disposition";
import { fileStream } from "@/lib/file-stream";
import { getUserFromRequest } from "@/modules/core/auth/request-user";
import { canUploadLaunches, launchSource } from "@/modules/launches/service";

// GET /api/launches/source — the last file uploaded to «Запуски SKU», as it was uploaded and
// under the name it had: the sample of the upload page. For those who upload.
export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!canUploadLaunches(user)) return Response.json({ error: "forbidden" }, { status: 403 });
  const found = await launchSource();
  if (!found) return Response.json({ error: "not found" }, { status: 404 });
  let size: number;
  try {
    size = (await stat(found.absolutePath)).size;
  } catch {
    return Response.json({ error: "file is missing" }, { status: 404 });
  }
  return new Response(fileStream(found.absolutePath), {
    headers: {
      "Content-Length": String(size),
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": attachmentDisposition(found.source.fileName),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
