import { NextResponse } from "next/server";
import { getTranscriptService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; assetId: string }> };

export function POST(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, assetId } = await params;
    const transcript = (await getTranscriptService()).start(projectId, assetId);
    return NextResponse.json({ transcript }, { status: 202 });
  });
}

/** Stops recognising speech that isn't finished. */
export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, assetId } = await params;
    await (await getTranscriptService()).cancel(projectId, assetId);
    return NextResponse.json({ cancelled: true });
  });
}
