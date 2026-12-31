import "server-only";
import { randomUUID } from "node:crypto";
import { createRenderPlan, getVisibleCaptions } from "@/features/rendering/plan";
import {
  isExporting,
  type RenderJob,
  renderJobSchema,
  type RenderJobView,
  type StartExportInput,
} from "@/features/rendering/schema";
import { findTimelineProblem } from "@/features/timeline/validate";
import { ProcessError } from "@/lib/ffmpeg/runProcess";
import type { AssetStorage } from "@/lib/filesystem/assetStorage";
import type { Renderer } from "@/lib/rendering/renderer";
import { AppError } from "@/server/errors";
import type { JobQueue } from "@/server/jobs/jobQueue";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { RenderJobRepository } from "@/server/repositories/renderJobRepository";
import type { EditService } from "./editService";
import type { ProjectService } from "./projectService";

const jobKey = (id: string) => `export ${id}`;
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const STOPPED = "Breeldget closed before this export finished. Export it again.";

/**
 * The size written at the start of a PNG, or null if it isn't one with 8-bit colour and
 * transparency. Mixing in other kinds would make FFmpeg start its filters again part-way
 * through a clip, which loses the picture.
 */
export function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 26 || PNG_START.some((value, index) => bytes[index] !== value)) return null;
  const [depth, colourType] = bytes.subarray(24, 26);
  if (depth !== 8 || colourType !== 6) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function explain(error: unknown): string {
  if (error instanceof AppError) return error.message;
  const details = error instanceof ProcessError ? error.details : String(error);
  if (/no space left|ENOSPC/i.test(details)) {
    return "There isn’t enough free disk space for this export. Free some up and try again.";
  }
  return "The export stopped unexpectedly. Try again. The terminal window shows the details.";
}

export function createExportService({
  repository,
  assets,
  edits,
  projects,
  storage,
  renderer,
  jobs,
  now = () => new Date(),
}: {
  repository: RenderJobRepository;
  assets: Pick<AssetRepository, "listByProject">;
  edits: Pick<EditService, "getCurrent">;
  projects: Pick<ProjectService, "get">;
  storage: AssetStorage;
  renderer: Renderer;
  jobs: JobQueue;
  now?: () => Date;
}) {
  const progress = new Map<string, number>();
  /** The files each unfinished export reads. The edit may stop using them meanwhile. */
  const reading = new Map<string, Set<string>>();

  const toView = (job: RenderJob): RenderJobView => ({
    ...job,
    progress: job.status === "succeeded" ? 1 : (progress.get(job.id) ?? 0),
  });

  function get(projectId: string, id: string): RenderJob {
    projects.get(projectId);
    const found = repository.find(id);
    if (!found || found.projectId !== projectId) {
      throw new AppError("not_found", "This export doesn’t exist any more.");
    }
    return found.job;
  }

  return {
    list(projectId: string): RenderJobView[] {
      projects.get(projectId);
      return repository.listByProject(projectId).map(toView);
    },

    /**
     * Starts an export of the edit exactly as saved. Later changes don't affect it.
     * `captions` holds a picture of each caption, drawn by the same code as the preview.
     */
    start(
      projectId: string,
      { editId, revision, quality }: StartExportInput,
      captions: Map<string, Uint8Array>,
    ): RenderJobView {
      const edit = edits.getCurrent(projectId);
      if (edit.id !== editId || edit.revision !== revision) {
        throw new AppError(
          "conflict",
          "This edit was changed in another tab. Reload this page, then export again.",
        );
      }
      const { timeline } = edit;
      if (timeline.durationMs === 0) {
        throw new AppError("invalid_input", "Add footage to the timeline before exporting.");
      }
      if (repository.listByProject(projectId).some(isExporting)) {
        throw new AppError("conflict", "This project is already being exported.");
      }
      const projectAssets = assets.listByProject(projectId);
      const problem = findTimelineProblem(timeline, projectAssets);
      if (problem) throw new AppError("invalid_input", problem);

      const images = new Map<string, Uint8Array>();
      for (const { id } of getVisibleCaptions(timeline)) {
        const image = captions.get(id);
        const size = image && readPngSize(image);
        if (!image || size?.width !== timeline.width || size.height !== timeline.height) {
          throw new AppError("invalid_input", "A caption couldn’t be drawn. Reload and try again.");
        }
        images.set(id, image);
      }

      const plan = createRenderPlan(timeline, projectAssets);
      const id = randomUUID();
      const job = renderJobSchema.parse({
        id,
        editVersionId: editId,
        status: "queued",
        quality,
        width: plan.width,
        height: plan.height,
        frameRate: plan.frameRate,
        durationMs: Math.round((plan.frames * 1000) / plan.frameRate),
        outputPath: null,
        sizeBytes: null,
        error: null,
        createdAt: now().toISOString(),
        completedAt: null,
      } satisfies Record<keyof RenderJob, unknown>);
      repository.insert(job);
      const parts = [...plan.segments, ...plan.music];
      reading.set(id, new Set(parts.map((part) => part.source.id)));

      jobs.add(jobKey(id), projectId, async (signal) => {
        repository.update(id, { status: "running" });
        const outputPath = storage.toStore(projectId, "exports", `${id}.mp4`);
        try {
          const sizeBytes = await storage.withWorkFolder(async (workFolder) => {
            const result = await renderer.render({
              plan,
              quality,
              captions: images,
              resolve: storage.resolve,
              workFolder,
              signal,
              onProgress: (value) => progress.set(id, value),
            });
            signal.throwIfAborted();
            await storage.keep(result.file, outputPath);
            return result.sizeBytes;
          });
          const completedAt = now().toISOString();
          repository.update(id, { status: "succeeded", outputPath, sizeBytes, completedAt });
        } catch (error) {
          // Whoever cancelled it removes the record too.
          if (signal.aborted) return;
          console.error(
            "Couldn't export a video.",
            error instanceof ProcessError ? error.details : error,
          );
          const completedAt = now().toISOString();
          repository.update(id, { status: "failed", error: explain(error), completedAt });
        } finally {
          progress.delete(id);
          reading.delete(id);
        }
      });
      return toView(get(projectId, id));
    },

    /** Stops an unfinished export, or permanently deletes a finished one and its file. */
    async delete(projectId: string, id: string): Promise<void> {
      get(projectId, id);
      await jobs.cancel(jobKey(id));
      reading.delete(id);
      const { outputPath } = get(projectId, id);
      try {
        await storage.removeFiles([outputPath]);
      } catch (error) {
        throw new AppError(
          "conflict",
          "This video is open in another program. Close it there, then try again.",
          { cause: error },
        );
      }
      repository.delete(id);
    },

    getFile(projectId: string, id: string): string {
      const { outputPath } = get(projectId, id);
      if (!outputPath) throw new AppError("not_found", "This export isn’t finished.");
      return storage.resolve(outputPath);
    },

    /** Refuses if an unfinished export still needs this file. */
    checkNotReading(assetId: string) {
      if ([...reading.values()].some((ids) => ids.has(assetId))) {
        throw new AppError(
          "conflict",
          "This file is being exported. Wait for that to finish, or cancel it, then try again.",
        );
      }
    },

    /** An export can't carry on where it left off, so say what happened instead. */
    failInterrupted(projectId?: string) {
      for (const unfinished of repository.listUnfinished()) {
        if (projectId && unfinished.projectId !== projectId) continue;
        const { id } = unfinished.job;
        reading.delete(id);
        const completedAt = now().toISOString();
        repository.update(id, { status: "failed", error: STOPPED, completedAt });
      }
    },
  };
}

export type ExportService = ReturnType<typeof createExportService>;
