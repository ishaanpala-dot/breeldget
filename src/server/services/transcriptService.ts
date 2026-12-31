import "server-only";
import type { Asset } from "@/features/media/schema";
import type { Transcript, TranscriptView } from "@/features/speech/schema";
import { ProcessError } from "@/lib/ffmpeg/runProcess";
import type { AssetStorage } from "@/lib/filesystem/assetStorage";
import type { Transcriber } from "@/lib/speech/whisper";
import { AppError } from "@/server/errors";
import type { JobQueue } from "@/server/jobs/jobQueue";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { TranscriptRepository } from "@/server/repositories/transcriptRepository";
import type { ProjectService } from "./projectService";

const jobKey = (assetId: string) => `speech ${assetId}`;

export function createTranscriptService({
  repository,
  assets,
  projects,
  storage,
  transcriber,
  jobs,
  now = () => new Date(),
}: {
  repository: TranscriptRepository;
  assets: Pick<AssetRepository, "find">;
  projects: Pick<ProjectService, "get">;
  storage: Pick<AssetStorage, "resolve" | "withWorkFolder">;
  transcriber: Transcriber;
  jobs: JobQueue;
  now?: () => Date;
}) {
  const progress = new Map<string, number>();

  const toView = (transcript: Transcript): TranscriptView => ({
    ...transcript,
    progress: transcript.status === "ready" ? 1 : (progress.get(transcript.assetId) ?? 0),
  });

  function getAsset(projectId: string, assetId: string): Asset {
    projects.get(projectId);
    const asset = assets.find(assetId);
    if (!asset || asset.projectId !== projectId) {
      throw new AppError("not_found", "This file isn’t in the project any more.");
    }
    return asset;
  }

  function startWork({ id, projectId, proxyPath, durationMs }: Asset) {
    if (!proxyPath || !durationMs) return;
    jobs.add(jobKey(id), projectId, async (signal) => {
      repository.update(id, { status: "processing", error: null });
      try {
        const { language, segments } = await storage.withWorkFolder((workFolder) =>
          transcriber.transcribe({
            assetId: id,
            audioPath: storage.resolve(proxyPath),
            durationMs,
            workFolder,
            signal,
            onProgress: (value) => progress.set(id, value),
          }),
        );
        signal.throwIfAborted();
        repository.update(id, { status: "ready", language, segments });
      } catch (error) {
        // Cancelled work is either being deleted or will be started again.
        if (signal.aborted) return;
        // Never log what was said, only what went wrong.
        console.error(
          "Couldn't recognise speech.",
          error instanceof ProcessError ? error.details : error,
        );
        repository.update(id, {
          status: "failed",
          error:
            error instanceof AppError
              ? error.message
              : "Speech recognition stopped unexpectedly. Try again.",
        });
      } finally {
        progress.delete(id);
      }
    });
  }

  return {
    list(projectId: string): TranscriptView[] {
      projects.get(projectId);
      return repository.listByProject(projectId).map(toView);
    },

    /** Starts listening to a file. Does nothing if that is done or under way. */
    start(projectId: string, assetId: string): TranscriptView {
      const asset = getAsset(projectId, assetId);
      if (asset.kind !== "video" && asset.kind !== "audio") {
        throw new AppError("unsupported", "Only footage and audio can be captioned.");
      }
      if (!asset.audioPresent) throw new AppError("unsupported", "This file has no sound.");
      if (asset.status !== "ready") {
        throw new AppError("conflict", "This file is still being prepared. Try again shortly.");
      }
      const existing = repository.find(assetId);
      if (existing && existing.status !== "failed") return toView(existing);
      const transcript: Transcript = {
        assetId,
        status: "pending",
        error: null,
        language: null,
        segments: [],
        createdAt: now().toISOString(),
      };
      repository.put(transcript);
      startWork(asset);
      return toView(repository.find(assetId) ?? transcript);
    },

    /** Stops listening. A finished transcript is kept. */
    async cancel(projectId: string, assetId: string): Promise<void> {
      getAsset(projectId, assetId);
      await jobs.cancel(jobKey(assetId));
      if (repository.find(assetId)?.status !== "ready") repository.delete(assetId);
    },

    /** Waits until nothing is reading this file. */
    release: (assetId: string) => jobs.cancel(jobKey(assetId)),

    resumeWork(projectId?: string) {
      for (const { assetId } of repository.listUnfinished()) {
        const asset = assets.find(assetId);
        if (asset && (!projectId || asset.projectId === projectId)) startWork(asset);
      }
    },
  };
}

export type TranscriptService = ReturnType<typeof createTranscriptService>;
