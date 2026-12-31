import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { EditorShell } from "@/components/editor/EditorShell";
import { getEnv } from "@/lib/config/env";
import {
  getAssetService,
  getDraftService,
  getEditService,
  getExportService,
  getProjectService,
  getTranscriptService,
} from "@/server/container";
import { AppError } from "@/server/errors";

type Props = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ edit?: string | string[] }>;
};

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

export default async function ProjectPage({ params, searchParams }: Props) {
  const project = await loadProject((await params).projectId);
  if (!project) notFound();
  const { edit: asked } = await searchParams;
  const assets = (await getAssetService()).list(project.id);
  const transcripts = (await getTranscriptService()).list(project.id);
  const exports = (await getExportService()).list(project.id);
  const draft = (await getDraftService()).get(project.id);
  const editService = await getEditService();
  const edits = editService.list(project.id);
  const wanted = edits.find((item) => item.id === asked);
  if (!wanted) {
    // Naming the edit in the address keeps it open while newer ones are made beside it.
    redirect(`/projects/${project.id}?edit=${editService.getCurrent(project.id).id}`);
  }
  const edit = editService.get(project.id, wanted.id);
  return (
    <EditorShell
      key={edit.id}
      initialProject={project}
      initialAssets={assets}
      initialEdit={edit}
      edits={edits}
      initialDraft={draft}
      initialTranscripts={transcripts}
      initialExports={exports}
      maxUploadBytes={getEnv().MAX_UPLOAD_MB * 1024 ** 2}
    />
  );
}
