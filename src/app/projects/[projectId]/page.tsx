import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { EditorShell } from "@/components/editor/EditorShell";
import { getEnv } from "@/lib/config/env";
import {
  getAssetService,
  getEditService,
  getExportService,
  getProjectService,
  getTranscriptService,
} from "@/server/container";
import { AppError } from "@/server/errors";

type Props = { params: Promise<{ projectId: string }> };

const loadProject = cache(async (id: string) => {
  const service = await getProjectService();
  try {
    return service.get(id);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") return null;
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = await loadProject((await params).projectId);
  return { title: project?.name ?? "Project not found" };
}

export default async function ProjectPage({ params }: Props) {
  const project = await loadProject((await params).projectId);
  if (!project) notFound();
  const assets = (await getAssetService()).list(project.id);
  const transcripts = (await getTranscriptService()).list(project.id);
  const exports = (await getExportService()).list(project.id);
  const edit = (await getEditService()).getCurrent(project.id);
  return (
    <EditorShell
      key={project.id}
      initialProject={project}
      initialAssets={assets}
      initialEdit={edit}
      initialTranscripts={transcripts}
      initialExports={exports}
      maxUploadBytes={getEnv().MAX_UPLOAD_MB * 1024 ** 2}
    />
  );
}
