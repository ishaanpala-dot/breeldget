import { z } from "zod";
import { type EditVersion, editVersionSchema, type Timeline } from "@/features/timeline/schema";
import { request } from "./request";

const pathTo = (edit: Pick<EditVersion, "id" | "projectId">) =>
  `/api/projects/${edit.projectId}/edits/${edit.id}`;

export async function deleteEdit(edit: Pick<EditVersion, "id" | "projectId">): Promise<void> {
  await request("DELETE", pathTo(edit), z.object({ deleted: z.literal(true) }));
}

export async function saveTimeline(
  edit: Pick<EditVersion, "id" | "projectId">,
  input: { revision: number; timeline: Timeline },
): Promise<EditVersion> {
  return (await request("PUT", pathTo(edit), z.object({ edit: editVersionSchema }), input)).edit;
}
