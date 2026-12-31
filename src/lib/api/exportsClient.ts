import { z } from "zod";
import {
  type RenderJobView,
  renderJobViewSchema,
  type StartExportInput,
} from "@/features/rendering/schema";
import { request, sendForm } from "./request";

const base = (projectId: string) => `/api/projects/${projectId}/exports`;

export async function listExports(projectId: string): Promise<RenderJobView[]> {
  const schema = z.object({ exports: z.array(renderJobViewSchema) });
  return (await request("GET", base(projectId), schema)).exports;
}

/** `captions` holds a picture of each caption, by its ID. */
export async function startExport(
  projectId: string,
  options: StartExportInput,
  captions: Map<string, Blob>,
): Promise<RenderJobView> {
  const form = new FormData();
  form.set("options", JSON.stringify(options));
  for (const [id, image] of captions) form.set(id, image);
  const schema = z.object({ export: renderJobViewSchema });
  return (await sendForm(`${base(projectId)}/start`, schema, form)).export;
}

/** Cancels an unfinished export, or deletes a finished one. */
export async function deleteExport(projectId: string, id: string): Promise<void> {
  await request("DELETE", `${base(projectId)}/${id}`, z.object({ deleted: z.literal(true) }));
}

export const exportFileUrl = (projectId: string, id: string) => `${base(projectId)}/${id}/file`;
