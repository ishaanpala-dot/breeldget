import { NextResponse } from "next/server";
import { updateProjectInputSchema } from "@/features/projects/schema";
import { getProjectService } from "@/server/container";
import { readJson, respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string }> };

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    const service = await getProjectService();
    return NextResponse.json({ project: service.get(projectId) });
  });
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    const input = await readJson(request, updateProjectInputSchema);
    const service = await getProjectService();
    return NextResponse.json({ project: service.update(projectId, input) });
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId } = await params;
    const service = await getProjectService();
    return NextResponse.json(await service.delete(projectId));
  });
}
