import { NextResponse } from "next/server";
import { getAssetService } from "@/server/container";
import { respond } from "@/server/http";

export function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  return respond(async () => {
    const { projectId } = await params;
    return NextResponse.json({ assets: (await getAssetService()).list(projectId) });
  });
}
