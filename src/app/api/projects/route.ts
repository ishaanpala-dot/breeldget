import { NextResponse } from "next/server";
import { createProjectInputSchema } from "@/features/projects/schema";
import { getProjectService } from "@/server/container";
import { readJson, respond } from "@/server/http";

export function GET(request: Request) {
  return respond(async () => {
    const archived = new URL(request.url).searchParams.get("archived") === "true";
    const service = await getProjectService();
    return NextResponse.json({ projects: service.list({ archived }) });
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const input = await readJson(request, createProjectInputSchema);
    const service = await getProjectService();
    return NextResponse.json({ project: await service.create(input) }, { status: 201 });
  });
}
