import { z } from "zod";
import type { Asset } from "@/features/media/schema";
import { AppError } from "@/server/errors";

const probeSchema = z.object({
  format: z.object({
    format_name: z.string(),
    duration: z.string().optional(),
    tags: z.object({ major_brand: z.string().optional() }).optional(),
  }),
  streams: z
    .array(
      z.object({
        codec_type: z.string().optional(),
        codec_name: z.string().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        avg_frame_rate: z.string().optional(),
        r_frame_rate: z.string().optional(),
        sample_aspect_ratio: z.string().optional(),
        color_transfer: z.string().optional(),
        duration: z.string().optional(),
        disposition: z.object({ attached_pic: z.number().optional() }).optional(),
        side_data_list: z.array(z.object({ rotation: z.number().optional() })).optional(),
      }),
    )
    .default([]),
});

export type MediaInfo = Pick<
  Asset,
  "durationMs" | "width" | "height" | "fps" | "codec" | "audioPresent" | "metadata"
> & { kind: "video" | "audio" | "image" };

const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);

/** Reads "30000/1001" or "4:3" as a number, or null when it is missing or 0. */
function parseRatio(text: string | undefined, separator: "/" | ":"): number | null {
  const [top, bottom = 1] = (text ?? "").split(separator).map(Number);
  const value = top! / bottom;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseDuration(...candidates: (string | undefined)[]): number | null {
  for (const text of candidates) {
    const ms = Math.round(Number(text) * 1000);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

/** Turns ffprobe's JSON into the facts Breeldget keeps. The file name plays no part. */
export function parseProbe(json: string): MediaInfo {
  const { format, streams } = probeSchema.parse(JSON.parse(json));
  if (/^(heic|heix|mif1|msf1|avif)/.test(format.tags?.major_brand ?? "")) {
    throw new AppError(
      "unsupported",
      "HEIC and AVIF photos aren’t supported yet. Save the photo as JPEG and import that.",
    );
  }

  const audio = streams.find((stream) => stream.codec_type === "audio");
  // Music files often carry their cover art as a "video" stream.
  const visual = streams.find(
    (stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic,
  );
  const isImage = format.format_name.endsWith("_pipe");
  const durationMs = isImage
    ? null
    : parseDuration(format.duration, visual?.duration, audio?.duration);
  const container = format.format_name;
  const audioCodec = audio?.codec_name ?? null;

  if (!visual?.width || !visual.height) {
    if (!audio || !durationMs) {
      throw new AppError("unsupported", "There is no video, audio or picture in this file.");
    }
    return {
      kind: "audio",
      durationMs,
      width: null,
      height: null,
      fps: null,
      codec: audioCodec,
      audioPresent: true,
      metadata: { container, audioCodec, rotation: 0, variableFrameRate: false, hdr: false },
    };
  }
  if (!isImage && !durationMs) {
    throw new AppError("unsupported", "This video has no readable length. It may be incomplete.");
  }

  // Phones record sideways and add a rotation note. Keep the size people actually see.
  const noted = visual.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ?? 0;
  const rotation = ((Math.round(noted) % 360) + 360) % 360;
  const pixelShape = parseRatio(visual.sample_aspect_ratio, ":") ?? 1;
  const width = Math.max(1, Math.round(visual.width * pixelShape));
  const sideways = rotation % 180 === 90;

  const average = isImage ? null : parseRatio(visual.avg_frame_rate, "/");
  const nominal = parseRatio(visual.r_frame_rate, "/");
  return {
    kind: isImage ? "image" : "video",
    durationMs,
    width: sideways ? visual.height : width,
    height: sideways ? width : visual.height,
    fps: average && Math.round(average * 1000) / 1000,
    codec: visual.codec_name ?? null,
    audioPresent: Boolean(audio),
    metadata: {
      container,
      audioCodec,
      rotation,
      variableFrameRate:
        average !== null && nominal !== null && Math.abs(nominal - average) / nominal > 0.01,
      hdr: HDR_TRANSFERS.has(visual.color_transfer ?? ""),
    },
  };
}
