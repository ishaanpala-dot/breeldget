/** Builds FFmpeg argument lists. Pure functions, so they can be tested without FFmpeg. */

/**
 * Formats FFmpeg may open. Leaving out playlist formats matters for safety: a crafted
 * playlist could otherwise make FFmpeg read other files on this computer.
 */
const FORMATS = [
  "mov,mp4,m4a,3gp,3g2,mj2",
  "matroska,webm",
  "avi",
  "mpegts",
  "mp3",
  "wav",
  "flac",
  "aac",
  "ogg",
  "jpeg_pipe",
  "png_pipe",
  "webp_pipe",
  // Chosen by file name, for JPEGs that FFmpeg can't recognise by content alone. It could read
  // a numbered series, but Breeldget names every file itself.
  "image2",
].join(",");

export const safeInput = ["-protocol_whitelist", "file", "-format_whitelist", FORMATS];

/** Asks which colour standard a video says it uses. */
export function colourSpaceArgs(input: string): string[] {
  const entry = ["-show_entries", "stream=color_space", "-of", "csv=p=0"];
  return ["-v", "error", ...safeInput, "-select_streams", "V:0", ...entry, input];
}

const PROXY_SHORT_SIDE = 720;
const PROXY_MAX_FPS = 30;
const THUMBNAIL_SHORT_SIDE = 240;

export type VisualInput = {
  width: number;
  height: number;
  durationMs: number | null;
  fps: number | null;
  variableFrameRate: boolean;
  hdr: boolean;
};

export function probeArgs(input: string): string[] {
  return [
    "-v",
    "error",
    ...safeInput,
    "-show_entries",
    "format=format_name,duration:format_tags=major_brand:stream=index,codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,sample_aspect_ratio,color_transfer,duration:stream_disposition=attached_pic:stream_side_data=rotation",
    "-of",
    "json",
    input,
  ];
}

export const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/** Shrinks to the given short side, keeping the shape. Never enlarges. */
export function fitShortSide(size: { width: number; height: number }, shortSide: number) {
  const factor = Math.min(1, shortSide / Math.min(size.width, size.height));
  return { width: even(size.width * factor), height: even(size.height * factor) };
}

/** Phone HDR looks grey and washed out unless it is converted to normal range. */
export const HDR_TO_NORMAL = [
  "zscale=t=linear:npl=100",
  "format=gbrpf32le",
  "tonemap=hable:desat=0",
  "zscale=p=bt709:t=bt709:m=bt709:r=tv",
];

function videoFilter(input: VisualInput, shortSide: number, first?: string): string {
  const { width, height } = fitShortSide(input, shortSide);
  const filters = [first, `scale=${width}:${height}`, "setsar=1"];
  if (input.hdr) filters.push(...HDR_TO_NORMAL);
  filters.push("format=yuv420p");
  return filters.filter(Boolean).join(",");
}

export const common = ["-hide_banner", "-nostdin", "-v", "error", "-y"];
/** Drops tags such as the GPS position phones embed. The original keeps them. */
export const dropMetadata = ["-map_metadata", "-1", "-map_chapters", "-1"];

export function thumbnailArgs(input: string, output: string, visual: VisualInput): string[] {
  // Skips the first moments, which are often black or shaky.
  const seekMs = Math.round((visual.durationMs ?? 0) * 0.1);
  const pickFrame = visual.durationMs ? "thumbnail=n=30" : undefined;
  return [
    ...common,
    ...(seekMs > 0 ? ["-ss", (seekMs / 1000).toFixed(3)] : []),
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:V:0",
    "-vf",
    videoFilter(visual, THUMBNAIL_SHORT_SIDE, pickFrame),
    "-frames:v",
    "1",
    ...dropMetadata,
    "-q:v",
    "4",
    "-f",
    "image2",
    "-update",
    "1",
    output,
  ];
}

/** A small picture of one moment, for the AI to look at. `atMs` is null for a still image. */
export function pictureArgs(input: string, output: string, atMs: number | null): string[] {
  const size = "scale=448:448:force_original_aspect_ratio=decrease:force_divisible_by=2";
  return [
    ...common,
    ...(atMs === null ? [] : ["-ss", (atMs / 1000).toFixed(3)]),
    ...safeInput,
    ...["-i", input, "-map", "0:V:0", "-vf", size, "-frames:v", "1", ...dropMetadata],
    ...["-q:v", "4", "-f", "image2", "-update", "1", output],
  ];
}

export function getProxyFrameRate({ fps, variableFrameRate }: VisualInput): number {
  if (!fps || variableFrameRate) return PROXY_MAX_FPS;
  return Math.min(fps, PROXY_MAX_FPS);
}

export function videoProxyArgs(input: string, output: string, visual: VisualInput): string[] {
  return [
    ...common,
    "-progress",
    "pipe:1",
    "-nostats",
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:V:0",
    "-map",
    "0:a:0?",
    "-vf",
    videoFilter(visual, PROXY_SHORT_SIDE),
    // A steady frame rate and frequent keyframes keep seeking quick and exact.
    "-fps_mode",
    "cfr",
    "-r",
    String(getProxyFrameRate(visual)),
    "-g",
    "15",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "25",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ac",
    "2",
    "-ar",
    "48000",
    ...dropMetadata,
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    output,
  ];
}

export function audioProxyArgs(input: string, output: string): string[] {
  return [
    ...common,
    "-progress",
    "pipe:1",
    "-nostats",
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:a:0",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ac",
    "2",
    "-ar",
    "48000",
    ...dropMetadata,
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    output,
  ];
}

export function imageProxyArgs(input: string, output: string, visual: VisualInput): string[] {
  const { width, height } = fitShortSide(visual, 1080);
  return [
    ...common,
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:V:0",
    "-vf",
    `scale=${width}:${height}`,
    "-frames:v",
    "1",
    ...dropMetadata,
    "-c:v",
    "libwebp",
    "-quality",
    "85",
    "-f",
    "webp",
    output,
  ];
}

/** Escapes a value inside a filter: once for its option list and once for the filter graph. */
export const escapeFilterValue = (value: string) =>
  value.replace(/[\\':]/g, "\\$&").replace(/[\\'[\],;]/g, "\\$&");

export const seconds = (ms: number) => (ms / 1000).toFixed(3);

/** Writes each recognised word to `output`. Must run in the folder holding the model. */
export function whisperArgs(options: {
  input: string;
  output: string;
  model: string;
  language: string;
  part: { startMs: number; endMs: number };
  useGpu: boolean;
}): string[] {
  const { input, output, model, language, part, useGpu } = options;
  const filter = [
    `model=${escapeFilterValue(model)}`,
    `language=${escapeFilterValue(language)}`,
    // Longer than any part, so Whisper hears it whole instead of cut into short pieces.
    "queue=600",
    // One entry per word.
    "max_len=1",
    `use_gpu=${useGpu}`,
    "format=json",
    `destination=${escapeFilterValue(output.replaceAll("\\", "/"))}`,
  ];
  return [
    ...common,
    "-ss",
    seconds(part.startMs),
    "-t",
    seconds(part.endMs - part.startMs),
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:a:0",
    "-af",
    `whisper=${filter.join(":")}`,
    "-f",
    "null",
    "-",
  ];
}

/** Lists the silences in a file's sound on standard output. */
export function findSilencesArgs(input: string): string[] {
  return [
    ...common,
    ...safeInput,
    "-i",
    input,
    "-map",
    "0:a:0",
    "-af",
    "silencedetect=noise=-35dB:duration=0.25,ametadata=mode=print:file=-",
    "-f",
    "null",
    "-",
  ];
}

/** Reads how far FFmpeg has got from its `-progress` output, or null if this text doesn't say. */
export function parseProgress(text: string, durationMs: number): number | null {
  const last = [...text.matchAll(/^out_time_us=(\d+)/gm)].at(-1);
  if (!last || durationMs <= 0) return null;
  return Math.min(1, Number(last[1]) / 1000 / durationMs);
}
