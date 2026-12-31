import "server-only";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { AppError } from "@/server/errors";
import type { DataPaths } from "./paths";

const remove = (target: string) =>
  fsp.rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export function createAssetStorage(paths: DataPaths) {
  return {
    /**
     * Gives `task` a private folder for unfinished files and removes it afterwards, so a
     * half-written file never appears in a project.
     */
    async withWorkFolder<T>(task: (folder: string) => Promise<T>): Promise<T> {
      const folder = path.join(paths.work, randomUUID());
      await fsp.mkdir(folder, { recursive: true });
      try {
        return await task(folder);
      } finally {
        // Anything still locked is removed at next start.
        await remove(folder).catch(() => {});
      }
    },

    /** Only call at start, before any import or conversion is running. */
    clearWork: () => remove(paths.work),

    /** Writes an upload to disk as it arrives. Returns its size in bytes. */
    async receive(
      body: ReadableStream<Uint8Array>,
      target: string,
      maxBytes: number,
      signal?: AbortSignal,
    ): Promise<number> {
      let size = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length;
          if (size > maxBytes) done(new AppError("too_large", "This file is over the size limit."));
          else done(null, chunk);
        },
      });
      try {
        await pipeline(
          Readable.fromWeb(body as NodeReadableStream<Uint8Array>),
          limit,
          fs.createWriteStream(target, { flags: "wx" }),
          { signal },
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOSPC") throw error;
        throw new AppError("too_large", "There isn’t enough free disk space for this file.", {
          cause: error,
        });
      }
      return size;
    },

    /** Moves a finished file into its project. The project's folder must still exist. */
    async keep(from: string, relativePath: string) {
      await fsp.rename(from, paths.stored(relativePath));
    },

    async removeFiles(relativePaths: (string | null)[]) {
      await Promise.all(
        relativePaths.filter((item) => item !== null).map((item) => remove(paths.stored(item))),
      );
    },

    resolve: (relativePath: string) => paths.stored(relativePath),
    toStore: paths.toStore,
  };
}

export type AssetStorage = ReturnType<typeof createAssetStorage>;
