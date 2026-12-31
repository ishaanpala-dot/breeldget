import { NextResponse } from "next/server";
import { getAssetService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; assetId: string }> };

export function POST(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, assetId } = await params;
    return NextResponse.json({ asset: (await getAssetService()).retry(projectId, assetId) });
  });
}
