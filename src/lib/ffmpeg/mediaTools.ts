import "server-only";
import fsp from "node:fs/promises";
import type { Asset } from "@/features/media/schema";
import { parseSilences } from "@/lib/speech/parse";
import type { TimeRange } from "@/lib/time";
import { AppError } from "@/server/errors";
import {
  audioProxyArgs,
  colourSpaceArgs,
  findSilencesArgs,
  imageProxyArgs,
  parseProgress,
  pictureArgs,
  probeArgs,
  thumbnailArgs,
  videoProxyArgs,
  type VisualInput,
} from "./commands";
import { type MediaInfo, parseProbe } from "./parseProbe";
import { ProcessError, runProcess } from "./runProcess";

type Described = Pick<Asset, "width" | "height" | "durationMs" | "fps" | "metadata">;

function toVisual({ width, height, durationMs, fps, metadata }: Described): VisualInput {
  if (!width || !height) throw new Error("This media has no picture");
  const { variableFrameRate, hdr } = metadata;
  return { width, height, durationMs, fps, variableFrameRate, hdr };
}

/** Everything Breeldget asks FFmpeg to do. */
export function createMediaTools(programs: { ffmpeg: string; ffprobe: string }) {
  return {
    async inspect(input: string, signal?: AbortSignal): Promise<MediaInfo> {
      let json: string;
      try {
        json = await runProcess(programs.ffprobe, probeArgs(input), { signal, timeoutMs: 60_000 });
      } catch (error) {
        if (!(error instanceof ProcessError)) throw error;
        throw new AppError(
          "unsupported",
          "This file is damaged, or isn’t a type Breeldget can read.",
          { cause: error },
        );
      }
      return parseProbe(json);
    },

    /** Whether a video says which colour standard it uses. Many files leave it out. */
    async hasColourSpace(input: string, signal?: AbortSignal): Promise<boolean> {
      const options = { signal, timeoutMs: 60_000 };
      const text = (await runProcess(programs.ffprobe, colourSpaceArgs(input), options)).trim();
      return /^\w+/.test(text) && !text.startsWith("unknown");
    },

    async makeThumbnail(input: string, output: string, info: Described, signal?: AbortSignal) {
      const args = thumbnailArgs(input, output, toVisual(info));
      await runProcess(programs.ffmpeg, args, { signal, timeoutMs: 60_000 });
    },

    /** A small JPEG of one moment of a playback copy. */
    async makePicture(
      input: string,
      output: string,
      atMs: number | null,
      signal?: AbortSignal,
    ): Promise<Uint8Array> {
      const args = pictureArgs(input, output, atMs);
      await runProcess(programs.ffmpeg, args, { signal, timeoutMs: 60_000 });
      return fsp.readFile(output);
    },

    async makeProxy(
      input: string,
      output: string,
      info: Described & { kind: Asset["kind"] },
      options: { signal: AbortSignal; onProgress: (progress: number) => void },
    ) {
      const args =
        info.kind === "audio"
          ? audioProxyArgs(input, output)
          : info.kind === "image"
            ? imageProxyArgs(input, output, toVisual(info))
            : videoProxyArgs(input, output, toVisual(info));
      await runProcess(programs.ffmpeg, args, {
        signal: options.signal,
        onStdout: (text) => {
          const progress = parseProgress(text, info.durationMs ?? 0);
          if (progress !== null) options.onProgress(progress);
        },
      });
    },

    /** The pauses in a file's sound. */
    async findSilences(input: string, signal?: AbortSignal): Promise<TimeRange[]> {
      const options = { signal, timeoutMs: 15 * 60_000 };
      return parseSilences(await runProcess(programs.ffmpeg, findSilencesArgs(input), options));
    },

    /** FFmpeg's version, or null if it can't be run. */
    async getVersion(): Promise<string | null> {
      try {
        const options = { timeoutMs: 10_000 };
        const [text] = await Promise.all([
          runProcess(programs.ffmpeg, ["-version"], options),
          runProcess(programs.ffprobe, ["-version"], options),
        ]);
        return /^ffmpeg version (\S+)/.exec(text)?.[1] ?? "unknown version";
      } catch {
        return null;
      }
    },
  };
}

export type MediaTools = ReturnType<typeof createMediaTools>;
