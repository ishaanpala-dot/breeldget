import { z } from "zod";
import { type EditVersion, editVersionSchema, type Timeline } from "@/features/timeline/schema";
import { request } from "./request";

export async function saveTimeline(
  edit: Pick<EditVersion, "id" | "projectId">,
  input: { revision: number; timeline: Timeline },
): Promise<EditVersion> {
  const path = `/api/projects/${edit.projectId}/edits/${edit.id}`;
  return (await request("PUT", path, z.object({ edit: editVersionSchema }), input)).edit;
}
