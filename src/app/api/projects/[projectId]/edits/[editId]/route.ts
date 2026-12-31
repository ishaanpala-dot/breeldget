import { NextResponse } from "next/server";
import { saveTimelineInputSchema } from "@/features/timeline/schema";
import { getEditService } from "@/server/container";
import { readJson, respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; editId: string }> };

export function PUT(request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, editId } = await params;
    const input = await readJson(request, saveTimelineInputSchema);
    return NextResponse.json({
      edit: (await getEditService()).saveTimeline(projectId, editId, input),
    });
  });
}
