import "server-only";
import fsp from "node:fs/promises";
import path from "node:path";
import type { RenderPlan } from "@/features/rendering/plan";
import type { Quality } from "@/features/rendering/schema";
import {
  blankImageArgs,
  captionList,
  joinArgs,
  parseFrame,
  segmentArgs,
  segmentList,
} from "@/lib/ffmpeg/renderCommands";
import type { MediaTools } from "@/lib/ffmpeg/mediaTools";
import { runProcess } from "@/lib/ffmpeg/runProcess";

/** Share of the work that is rendering clips. Joining them is quick. */
const CLIPS_SHARE = 0.96;
/** Sound is stored in blocks, so a file can run slightly longer than its picture. */
const LENGTH_TOLERANCE_MS = 150;

export type Renderer = {
  render(input: {
    plan: RenderPlan;
    quality: Quality;
    /** Each caption drawn on a see-through image the size of the canvas. */
    captions: Map<string, Uint8Array>;
    resolve: (storagePath: string) => string;
    /** A private folder for unfinished files. */
    workFolder: string;
    signal: AbortSignal;
    onProgress: (progress: number) => void;
  }): Promise<{ file: string; sizeBytes: number }>;
};

/**
 * Renders each clip on its own from the original footage, then joins them. That keeps memory
 * steady however many clips there are, and the picture is only compressed once.
 */
export function createRenderer({
  ffmpeg,
  tools,
}: {
  ffmpeg: string;
  tools: Pick<MediaTools, "inspect" | "hasColourSpace">;
}): Renderer {
  /** Checks the finished file is what was asked for, rather than trusting FFmpeg's word. */
  async function check(file: string, plan: RenderPlan, signal: AbortSignal) {
    const info = await tools.inspect(file, signal);
    const wantedMs = (plan.frames * 1000) / plan.frameRate;
    const problems = [
      info.codec !== "h264" && `codec ${info.codec}`,
      info.metadata.audioCodec !== "aac" && `sound ${info.metadata.audioCodec}`,
      (info.width !== plan.width || info.height !== plan.height) &&
        `size ${info.width}x${info.height}`,
      Math.abs((info.durationMs ?? 0) - wantedMs) > LENGTH_TOLERANCE_MS &&
        `length ${info.durationMs} ms, not ${wantedMs}`,
    ].filter(Boolean);
    if (problems.length > 0) throw new Error(`The export came out wrong: ${problems.join(", ")}`);
  }

  return {
    async render({ plan, quality, captions, resolve, workFolder, signal, onProgress }) {
      const inFolder = (name: string) => path.join(workFolder, name);
      const imageNames = new Map([...captions.keys()].map((id, i) => [id, `caption${i}.png`]));
      const hasCaptions = plan.segments.some((segment) =>
        segment.captions.some((run) => run.captionId),
      );
      if (hasCaptions) {
        await runProcess(ffmpeg, blankImageArgs(plan, inFolder("blank.png")), { signal });
        for (const [id, image] of captions) {
          await fsp.writeFile(inFolder(imageNames.get(id)!), image);
        }
      }
      const getImage = (captionId: string | null) => {
        const name = captionId === null ? "blank.png" : imageNames.get(captionId);
        if (!name) throw new Error("A caption has no image");
        return name;
      };

      const colourUnknown = new Map<string, boolean>();
      let framesDone = 0;
      for (const [index, segment] of plan.segments.entries()) {
        let list: string | null = null;
        if (segment.captions.some((run) => run.captionId)) {
          list = inFolder(`captions${index}.txt`);
          await fsp.writeFile(list, captionList(segment.captions, plan.frameRate, getImage));
        }
        const { source } = segment;
        const input = resolve(source.storagePath);
        if (source.kind === "video" && !colourUnknown.has(source.id)) {
          colourUnknown.set(source.id, !(await tools.hasColourSpace(input, signal)));
        }
        const args = segmentArgs({
          plan,
          segment,
          quality,
          input,
          colourUnknown: colourUnknown.get(source.id) ?? false,
          captions: list,
          video: inFolder(`clip${index}.mp4`),
          sound: inFolder(`clip${index}.wav`),
        });
        const before = framesDone;
        await runProcess(ffmpeg, args, {
          signal,
          onStdout: (text) => {
            const frame = parseFrame(text);
            if (frame === null) return;
            const done = before + Math.min(frame, segment.frames);
            onProgress((CLIPS_SHARE * done) / plan.frames);
          },
        });
        framesDone += segment.frames;
        onProgress((CLIPS_SHARE * framesDone) / plan.frames);
      }

      const writeList = async (extension: string) => {
        const files = plan.segments.map(({ frames }, index) => ({
          name: `clip${index}.${extension}`,
          frames,
        }));
        const list = inFolder(`${extension}.txt`);
        await fsp.writeFile(list, segmentList(files, plan.frameRate));
        return list;
      };
      const file = inFolder("export.mp4");
      const [videoList, soundList] = await Promise.all([writeList("mp4"), writeList("wav")]);
      const args = joinArgs({ plan, videoList, soundList, resolve, output: file });
      await runProcess(ffmpeg, args, { signal });
      await check(file, plan, signal);
      onProgress(1);
      return { file, sizeBytes: (await fsp.stat(file)).size };
    },
  };
}
