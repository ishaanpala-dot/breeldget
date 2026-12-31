import { z } from "zod";
import { type DraftInput, type DraftView, draftViewSchema } from "@/features/ai/schema";
import { request } from "./request";

const pathTo = (projectId: string) => `/api/projects/${projectId}/draft`;

export async function getDraft(projectId: string): Promise<DraftView | null> {
  const schema = z.object({ draft: draftViewSchema.nullable() });
  return (await request("GET", pathTo(projectId), schema)).draft;
}

export async function startDraft(projectId: string, input: DraftInput): Promise<DraftView> {
  const schema = z.object({ draft: draftViewSchema });
  return (await request("POST", pathTo(projectId), schema, input)).draft;
}

export async function cancelDraft(projectId: string): Promise<void> {
  await request("DELETE", pathTo(projectId), z.object({ cancelled: z.literal(true) }));
}
