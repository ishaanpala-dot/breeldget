import { z } from "zod";
import { type TranscriptView, transcriptViewSchema } from "@/features/speech/schema";
import { request } from "./request";

const forAsset = (projectId: string, assetId: string) =>
  `/api/projects/${projectId}/assets/${assetId}/transcript`;

export async function listTranscripts(projectId: string): Promise<TranscriptView[]> {
  const schema = z.object({ transcripts: z.array(transcriptViewSchema) });
  return (await request("GET", `/api/projects/${projectId}/transcripts`, schema)).transcripts;
}

export async function startTranscript(projectId: string, assetId: string) {
  const schema = z.object({ transcript: transcriptViewSchema });
  return (await request("POST", forAsset(projectId, assetId), schema)).transcript;
}

export async function cancelTranscript(projectId: string, assetId: string): Promise<void> {
  await request("DELETE", forAsset(projectId, assetId), z.object({ cancelled: z.literal(true) }));
}
