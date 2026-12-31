import { NextResponse } from "next/server";
import { draftInputSchema } from "@/features/ai/schema";
import { getDraftService } from "@/server/container";
import { readJson, respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    return NextResponse.json({ draft: (await getDraftService()).get(projectId) });
  });
}

/** Starts making an AI edit. */
export function POST(request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    const input = await readJson(request, draftInputSchema);
    const draft = await (await getDraftService()).start(projectId, input);
    return NextResponse.json({ draft }, { status: 202 });
  });
}

/** Stops an AI edit that isn't finished. */
export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    await (await getDraftService()).cancel(projectId);
    return NextResponse.json({ cancelled: true });
  });
}
