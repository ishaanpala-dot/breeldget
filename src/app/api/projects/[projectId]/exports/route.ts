import { NextResponse } from "next/server";
import { getExportService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    return NextResponse.json({ exports: (await getExportService()).list(projectId) });
  });
}
