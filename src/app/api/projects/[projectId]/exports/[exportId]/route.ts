import { NextResponse } from "next/server";
import { getExportService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; exportId: string }> };

/** Cancels an unfinished export, or deletes a finished one. */
export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, exportId } = await params;
    await (await getExportService()).delete(projectId, exportId);
    return NextResponse.json({ deleted: true });
  });
}
