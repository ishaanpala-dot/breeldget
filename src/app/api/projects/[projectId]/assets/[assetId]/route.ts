import { NextResponse } from "next/server";
import { getAssetService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; assetId: string }> };

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, assetId } = await params;
    await (await getAssetService()).delete(projectId, assetId);
    return NextResponse.json({ deleted: true });
  });
}
