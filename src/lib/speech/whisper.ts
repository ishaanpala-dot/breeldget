import "server-only";
import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { TranscriptSegment, TranscriptWord } from "@/features/media/schema";
import { buildSegments, removeSoundNotes } from "@/features/speech/transcript";
import { findSilencesArgs, whisperArgs } from "@/lib/ffmpeg/commands";
import { ProcessError, runProcess } from "@/lib/ffmpeg/runProcess";
import { AppError } from "@/server/errors";
import { chooseParts, parseSilences, parseWords } from "./parse";

/** Anything that can turn a file's speech into text. Swap this to use another recogniser. */
export interface Transcriber {
  transcribe(input: {
    assetId: string;
    /** The playable copy, whose times match what the editor shows. */
    audioPath: string;
    durationMs: number;
    /** A private folder for unfinished files. */
    workFolder: string;
    signal: AbortSignal;
    onProgress: (progress: number) => void;
  }): Promise<{ language: string | null; segments: TranscriptSegment[] }>;
  /** Why speech can't be recognised on this computer, or null if it can. */
  getProblem(): Promise<string | null>;
}

/** `small` writes the words. `base` is quicker, and only checks them. */
export const SPEECH_MODELS = { write: "ggml-small.bin", check: "ggml-base.bin" };

const PART_TIMEOUT_MS = 15 * 60_000;

/** Recognises speech on this computer with the copy of whisper.cpp inside FFmpeg. */
export function createWhisperTranscriber({
  ffmpeg,
  modelsDir,
}: {
  ffmpeg: string;
  modelsDir: string;
}): Transcriber {
  async function getProblem(): Promise<string | null> {
    const found = await Promise.all(
      Object.values(SPEECH_MODELS).map((name) =>
        fsp.access(path.join(modelsDir, name)).then(
          () => true,
          () => false,
        ),
      ),
    );
    if (found.includes(false)) {
      return "The speech models aren’t installed. Run “npm run models” in the Breeldget folder, then try again.";
    }
    const help = await runProcess(ffmpeg, ["-hide_banner", "-h", "filter=whisper"], {
      timeoutMs: 10_000,
    }).catch(() => "");
    return help.includes("whisper.cpp")
      ? null
      : "This copy of FFmpeg can’t recognise speech. The README says which one to install.";
  }

  async function hear(
    model: string,
    language: string,
    part: { startMs: number; endMs: number },
    input: { audioPath: string; workFolder: string; signal: AbortSignal },
  ) {
    const output = path.join(input.workFolder, `${randomUUID()}.json`);
    const run = (useGpu: boolean) =>
      runProcess(
        ffmpeg,
        whisperArgs({ input: input.audioPath, output, model, language, part, useGpu }),
        // Run beside the models, so their location never has to be escaped.
        { cwd: modelsDir, signal: input.signal, timeoutMs: PART_TIMEOUT_MS },
      );
    try {
      await run(true);
    } catch (error) {
      if (!(error instanceof ProcessError)) throw error;
      // Some graphics drivers can't manage this. The processor always can, more slowly.
      console.warn("Speech recognition failed on the graphics chip. Trying the processor.");
      await run(false);
    }
    return parseWords(await fsp.readFile(output, "utf8"), part);
  }

  return {
    getProblem,

    async transcribe({ assetId, durationMs, onProgress, ...input }) {
      const problem = await getProblem();
      if (problem) throw new AppError("unavailable", problem);

      const parts = await chooseParts(durationMs, async () =>
        parseSilences(
          await runProcess(ffmpeg, findSilencesArgs(input.audioPath), {
            signal: input.signal,
            timeoutMs: PART_TIMEOUT_MS,
          }),
        ),
      );
      const words: TranscriptWord[] = [];
      const check: TranscriptWord[] = [];
      let language: string | null = null;
      for (const [index, part] of parts.entries()) {
        const written = await hear(SPEECH_MODELS.write, language ?? "auto", part, input);
        // Writing takes about three quarters of the time and checking the rest.
        onProgress((index + 0.75) / parts.length);
        const said = removeSoundNotes(written.words);
        if (said.length > 0) {
          language ??= written.language;
          const second = await hear(SPEECH_MODELS.check, language ?? "auto", part, input);
          words.push(...said);
          check.push(...removeSoundNotes(second.words));
        }
        onProgress((index + 1) / parts.length);
      }
      return { language, segments: buildSegments(assetId, words, check, language, randomUUID) };
    },
  };
}
