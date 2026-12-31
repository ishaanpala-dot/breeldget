import { NextResponse } from "next/server";
import { getTranscriptService } from "@/server/container";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    return NextResponse.json({ transcripts: (await getTranscriptService()).list(projectId) });
  });
}
