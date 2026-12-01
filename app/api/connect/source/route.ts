import { stat } from "node:fs/promises";

import { attachmentDisposition } from "@/lib/content-disposition";
import { fileStream } from "@/lib/file-stream";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { UPLOAD_KINDS } from "@/modules/connect/coverage";
import { canLeadConnect } from "@/modules/connect/service";
import { connectSourceFile } from "@/modules/connect/sources";
import { getUserFromRequest } from "@/modules/core/auth/request-user";

// GET /api/connect/source?kind=SALE — the last file uploaded of a kind, as it was uploaded and
// under the name it had: the real sample of the upload page. For those who upload. The request
// names only the kind; where the file is comes from the table.
export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!canLeadConnect(user)) return Response.json({ error: "forbidden" }, { status: 403 });
  const asked = new URL(request.url).searchParams.get("kind");
  const kind = UPLOAD_KINDS.find((k): k is ConnectKind => k === asked);
  if (!kind) return Response.json({ error: "kind" }, { status: 400 });
  const found = await connectSourceFile(kind);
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
