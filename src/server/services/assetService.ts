import "server-only";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { type Asset, type AssetRole, assetSchema, type AssetView } from "@/features/media/schema";
import type { MediaTools } from "@/lib/ffmpeg/mediaTools";
import type { MediaInfo } from "@/lib/ffmpeg/parseProbe";
import { ProcessError } from "@/lib/ffmpeg/runProcess";
import type { AssetStorage } from "@/lib/filesystem/assetStorage";
import { AppError } from "@/server/errors";
import type { JobQueue } from "@/server/jobs/jobQueue";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { ProjectService } from "./projectService";

export type AssetFileVariant = "thumbnail" | "proxy";

const PROXY_EXTENSION = { video: "mp4", "reference-video": "mp4", audio: "m4a", image: "webp" };

/** Names the stored original by what is really inside it, not by what it was called. */
function getExtension({ kind, codec, metadata: { container } }: MediaInfo): string {
  if (kind === "image") return codec === "mjpeg" ? "jpg" : (codec ?? "img");
  if (container.startsWith("mov,")) return kind === "audio" ? "m4a" : "mp4";
  if (container.startsWith("matroska")) return "mkv";
  return container === "mpegts" ? "ts" : container.split(",")[0]!;
}

export function createAssetService({
  repository,
  storage,
  tools,
  jobs,
  projects,
  limits,
  findUse,
  releaseFile,
  now = () => new Date(),
}: {
  repository: AssetRepository;
  storage: AssetStorage;
  tools: MediaTools;
  jobs: JobQueue;
  projects: Pick<ProjectService, "get" | "touch">;
  limits: { maxBytes: number; maxDurationMs: number };
  /** Whether any edit still needs this file. */
  /** The name of an edit that uses a file, if any does. */
  findUse: (projectId: string, assetId: string) => string | null;
  /** Stops other work that is reading this file, or refuses if that work matters more. */
  releaseFile: (assetId: string) => Promise<void>;
  now?: () => Date;
}) {
  // Progress changes many times a second and means nothing after a restart, so it stays in memory.
  const progress = new Map<string, number>();

  const toView = (asset: Asset): AssetView => ({
    ...asset,
    progress: asset.status === "ready" ? 1 : (progress.get(asset.id) ?? 0),
  });

  function get(projectId: string, assetId: string): Asset {
    projects.get(projectId);
    const asset = repository.find(assetId);
    if (!asset || asset.projectId !== projectId) {
      throw new AppError("not_found", "This file isn’t in the project any more.");
    }
    return asset;
  }

  function checkLimits(info: MediaInfo, role: AssetRole) {
    if (role === "reference" && info.kind !== "video") {
      throw new AppError("unsupported", "References must be videos. Add this under Media instead.");
    }
    if (info.durationMs && info.durationMs > limits.maxDurationMs) {
      const minutes = Math.round(limits.maxDurationMs / 60_000);
      throw new AppError("too_large", `This file is longer than the ${minutes}-minute limit.`);
    }
  }

  function startProcessing(asset: Asset) {
    jobs.add(asset.id, asset.projectId, async (signal) => {
      repository.update(asset.id, { status: "processing", error: null });
      try {
        const proxyPath = await storage.withWorkFolder(async (folder) => {
          const output = path.join(folder, "proxy");
          await tools.makeProxy(storage.resolve(asset.storagePath), output, asset, {
            signal,
            onProgress: (value) => progress.set(asset.id, value),
          });
          signal.throwIfAborted();
          const name = `${asset.id}.${PROXY_EXTENSION[asset.kind]}`;
          const relativePath = storage.toStore(asset.projectId, "proxies", name);
          await storage.keep(output, relativePath);
          return relativePath;
        });
        repository.update(asset.id, { status: "ready", proxyPath });
      } catch (error) {
        // Cancelled work is either being deleted or will be started again.
        if (signal.aborted) return;
        console.error(
          "Couldn't prepare an imported file.",
          error instanceof ProcessError ? error.details : error,
        );
        repository.update(asset.id, {
          status: "failed",
          error:
            error instanceof AppError
              ? error.message
              : "FFmpeg couldn’t convert this file for preview. Your original file is unchanged.",
        });
      } finally {
        progress.delete(asset.id);
      }
    });
  }

  return {
    list(projectId: string): AssetView[] {
      projects.get(projectId);
      return repository.listByProject(projectId).map(toView);
    },

    /** Stores an upload, checks what it really is, then prepares a preview copy in the background. */
    async import(input: {
      projectId: string;
      role: AssetRole;
      name: string;
      declaredBytes: number | null;
      body: ReadableStream<Uint8Array>;
      signal?: AbortSignal;
    }): Promise<AssetView> {
      const { projectId, role, signal } = input;
      projects.get(projectId);
      if (input.declaredBytes !== null && input.declaredBytes > limits.maxBytes) {
        const megabytes = Math.round(limits.maxBytes / 1024 ** 2).toLocaleString("en");
        throw new AppError("too_large", `This file is over the ${megabytes} MB limit.`);
      }

      return storage.withWorkFolder(async (folder) => {
        const upload = path.join(folder, "upload");
        const sizeBytes = await storage.receive(input.body, upload, limits.maxBytes, signal);
        if (sizeBytes === 0) throw new AppError("invalid_input", "This file is empty.");
        if (input.declaredBytes !== null && sizeBytes !== input.declaredBytes) {
          throw new AppError("invalid_input", "The file didn’t arrive complete. Try again.");
        }

        const info = await tools.inspect(upload, signal);
        checkLimits(info, role);

        const id = randomUUID();
        const thumbnail = path.join(folder, "thumbnail");
        if (info.kind !== "audio") {
          try {
            await tools.makeThumbnail(upload, thumbnail, info, signal);
          } catch (error) {
            if (!(error instanceof ProcessError)) throw error;
            // The headers looked fine but no frame could be read, so the file is unusable.
            throw new AppError(
              "unsupported",
              "This file’s picture can’t be read. It may be damaged.",
              {
                cause: error,
              },
            );
          }
        }

        const folderName = role === "reference" ? "references" : "source";
        const asset = assetSchema.parse({
          ...info,
          id,
          projectId,
          kind: role === "reference" ? "reference-video" : info.kind,
          originalName: input.name,
          storagePath: storage.toStore(projectId, folderName, `${id}.${getExtension(info)}`),
          status: "pending",
          error: null,
          sizeBytes,
          thumbnailPath:
            info.kind === "audio" ? null : storage.toStore(projectId, "thumbnails", `${id}.jpg`),
          proxyPath: null,
          createdAt: now().toISOString(),
        } satisfies Asset);

        try {
          signal?.throwIfAborted();
          await storage.keep(upload, asset.storagePath);
          if (asset.thumbnailPath) await storage.keep(thumbnail, asset.thumbnailPath);
          repository.insert(asset);
        } catch (error) {
          await storage.removeFiles([asset.storagePath, asset.thumbnailPath]);
          projects.get(projectId); // Gives the clearer "project was deleted" message if so.
          throw error;
        }
        projects.touch(projectId);
        startProcessing(asset);
        return toView(asset);
      });
    },

    retry(projectId: string, assetId: string): AssetView {
      const asset = get(projectId, assetId);
      if (asset.status !== "failed") {
        throw new AppError("conflict", "This file doesn’t need to be tried again.");
      }
      repository.update(assetId, { status: "pending", error: null });
      startProcessing(asset);
      return toView(get(projectId, assetId));
    },

    /** Removes Breeldget's copy. The file it was imported from is never touched. */
    async delete(projectId: string, assetId: string): Promise<void> {
      const asset = get(projectId, assetId);
      const usedIn = findUse(projectId, assetId);
      if (usedIn) {
        throw new AppError(
          "conflict",
          `This file is used in “${usedIn}”. Delete its clips there first.`,
        );
      }
      await releaseFile(assetId);
      await jobs.cancel(assetId);
      const current = repository.find(assetId) ?? asset;
      repository.delete(assetId);
      projects.touch(projectId);
      await storage
        .removeFiles([current.storagePath, current.thumbnailPath, current.proxyPath])
        .catch((error: unknown) => {
          console.error("Some files were in use and will go when the project is deleted.", error);
        });
    },

    getFile(projectId: string, assetId: string, variant: AssetFileVariant): string {
      const asset = get(projectId, assetId);
      const relativePath = variant === "proxy" ? asset.proxyPath : asset.thumbnailPath;
      if (!relativePath) throw new AppError("not_found", "This preview isn’t ready.");
      return storage.resolve(relativePath);
    },

    stopWork: (projectId: string) => jobs.cancelGroup(projectId),

    resumeWork(projectId?: string) {
      for (const asset of repository.listUnfinished()) {
        if (!projectId || asset.projectId === projectId) startProcessing(asset);
      }
    },
  };
}

export type AssetService = ReturnType<typeof createAssetService>;
