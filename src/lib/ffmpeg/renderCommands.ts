import type { Quality } from "@/features/rendering/schema";
import type { CaptionRun, MusicPart, RenderPlan, Segment } from "@/features/rendering/plan";
import { common, dropMetadata, even, HDR_TO_NORMAL, safeInput, seconds } from "./commands";

/** Builds the FFmpeg commands that turn a render plan into a video. Pure functions. */

const SAMPLE_RATE = 48_000;
const STEREO = `aresample=${SAMPLE_RATE}:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo`;
/** Lower keeps more detail. */
const CRF: Record<Quality, number> = { high: 18, small: 25 };

/** Lists only files this app has just written, in the folder the list is in. */
const listInput = (formats: string) => [
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  `concat,${formats}`,
  "-f",
  "concat",
  "-safe",
  "0",
];

/** FFmpeg changes speed by at least half in one step, so slower takes two. */
function changeSpeed(rate: number): string[] {
  if (rate === 1) return [];
  return rate < 0.5 ? ["atempo=0.5", `atempo=${rate / 0.5}`] : [`atempo=${rate}`];
}

/** The still images that make up a clip's captions, each shown for a number of frames. */
export function captionList(
  runs: CaptionRun[],
  frameRate: number,
  getFile: (captionId: string | null) => string,
): string {
  const entries = runs.map(
    ({ captionId, frames }) =>
      // The frame rate sets how finely times are kept, so every change lands on its frame.
      `file ${getFile(captionId)}\noption framerate ${frameRate}\nduration ${(frames / frameRate).toFixed(6)}\n`,
  );
  return `ffconcat version 1.0\n${entries.join("")}`;
}

export function blankImageArgs({ width, height }: RenderPlan, output: string): string[] {
  const source = `color=c=black@0:s=${width}x${height},format=rgba`;
  return [...common, "-f", "lavfi", "-i", source, "-frames:v", "1", "-f", "image2", output];
}

/** How large to make a picture so it fills the canvas, or fits inside it. */
export function getPictureSize(
  source: { width: number | null; height: number | null },
  canvas: { width: number; height: number },
  fit: Segment["fit"],
) {
  if (!source.width || !source.height) throw new Error("This media has no picture");
  const across = canvas.width / source.width;
  const down = canvas.height / source.height;
  const factor = fit === "cover" ? Math.max(across, down) : Math.min(across, down);
  const size = { width: even(source.width * factor), height: even(source.height * factor) };
  if (fit !== "cover") return size;
  return {
    width: Math.max(canvas.width, size.width),
    height: Math.max(canvas.height, size.height),
  };
}

/** Renders one clip: its picture with captions, and its own sound in a separate file. */
export function segmentArgs(options: {
  plan: RenderPlan;
  segment: Segment;
  input: string;
  /** A list made by `captionList`, or null if the clip has no captions. */
  captions: string | null;
  video: string;
  sound: string;
  quality: Quality;
  /** The video doesn't say which colour standard it uses. */
  colourUnknown: boolean;
}): string[] {
  const { plan, segment, input, captions, video, sound, quality, colourUnknown } = options;
  const { width, height, frameRate } = plan;
  const { source, playbackRate, frames, fit, gain } = segment;
  const isImage = source.kind === "image";
  const { hdr } = source.metadata;
  const size = getPictureSize(source, plan, fit);
  const samples = Math.round((frames * SAMPLE_RATE) / frameRate);

  const picture = [
    // Browsers take such video to be the modern standard, and FFmpeg the old one.
    colourUnknown ? "setparams=colorspace=bt709" : null,
    playbackRate === 1 ? null : `setpts=PTS/${playbackRate}`,
    isImage ? null : `fps=${frameRate}:start_time=0`,
    `scale=${size.width}:${size.height}${hdr ? "" : ":out_color_matrix=bt709:out_range=tv"}`,
    ...(hdr ? HDR_TO_NORMAL : []),
    fit === "cover" ? `crop=${width}:${height}` : null,
    "setsar=1",
    // Pictures can be see-through, and show black behind as they do in the preview.
    `format=${isImage ? "yuva420p" : "yuv420p"}`,
  ];
  const filters = [
    // Everything is laid over black, which also covers a source that ends a moment early.
    `color=c=black:s=${width}x${height}:r=${frameRate},format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709[back]`,
    `[0:V:0]${picture.filter(Boolean).join(",")}[picture]`,
    `[back][picture]overlay=(W-w)/2:(H-h)/2:eof_action=repeat[plain]`,
    captions
      ? "[1:V:0]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p[words];[plain][words]overlay=eof_action=repeat,format=yuv420p[video]"
      : "[plain]format=yuv420p[video]",
    gain > 0
      ? `[0:a:0]${[STEREO, ...changeSpeed(playbackRate), `volume=${gain}`, `apad=whole_len=${samples}`].join(",")},atrim=end_sample=${samples}[sound]`
      : `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=end_sample=${samples}[sound]`,
  ];
  const readMs = (frames / frameRate) * 1000 * playbackRate + 500;

  return [
    ...common,
    "-progress",
    "pipe:1",
    "-nostats",
    ...(isImage ? [] : ["-ss", seconds(segment.sourceStartMs), "-t", seconds(readMs)]),
    ...safeInput,
    "-i",
    input,
    ...(captions ? [...listInput("png_pipe,image2"), "-i", captions] : []),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[video]",
    ...dropMetadata,
    "-frames:v",
    String(frames),
    "-r",
    String(frameRate),
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    String(CRF[quality]),
    "-profile:v",
    "high",
    "-g",
    String(frameRate * 2),
    ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"],
    ...["-color_range", "tv"],
    // Divides evenly by every frame rate on offer, so clips join without rounding.
    "-video_track_timescale",
    "90000",
    "-f",
    "mp4",
    video,
    "-map",
    "[sound]",
    ...dropMetadata,
    "-c:a",
    "pcm_s16le",
    "-f",
    "wav",
    sound,
  ];
}

/** Lists the rendered clips in order, for `joinArgs`. */
export function segmentList(files: { name: string; frames: number }[], frameRate: number): string {
  const entries = files.map(
    ({ name, frames }) => `file ${name}\nduration ${(frames / frameRate).toFixed(6)}\n`,
  );
  return `ffconcat version 1.0\n${entries.join("")}`;
}

/** Matches `getGainAt`, which the preview plays by. */
function musicFilter(part: MusicPart, index: number): string {
  const { lengthMs, fadeInMs, fadeOutMs, playbackRate, startMs } = part;
  // A fade longer than what is heard never reaches full volume.
  const reach = (fadeMs: number) => (fadeMs > lengthMs ? lengthMs / fadeMs : 1);
  const fadeIn = Math.min(fadeInMs, lengthMs);
  const fadeOut = Math.min(fadeOutMs, lengthMs);
  const filters = [
    STEREO,
    ...changeSpeed(playbackRate),
    `atrim=end=${seconds(lengthMs)}`,
    `volume=${part.gain * reach(fadeInMs) * reach(fadeOutMs)}`,
    fadeIn > 0 ? `afade=t=in:st=0:d=${seconds(fadeIn)}:curve=tri` : null,
    fadeOut > 0
      ? `afade=t=out:st=${seconds(lengthMs - fadeOut)}:d=${seconds(fadeOut)}:curve=tri`
      : null,
    startMs > 0 ? `adelay=${startMs}:all=1` : null,
  ];
  return `[${index + 2}:a:0]${filters.filter(Boolean).join(",")}[music${index}]`;
}

/** Joins the rendered clips without re-encoding the picture, and mixes in the music. */
export function joinArgs(options: {
  plan: RenderPlan;
  videoList: string;
  soundList: string;
  resolve: (storagePath: string) => string;
  output: string;
}): string[] {
  const { plan, videoList, soundList, resolve, output } = options;
  const { music } = plan;
  const labels = music.map((_part, index) => `[music${index}]`).join("");
  const mix =
    music.length === 0
      ? "[1:a:0]anull[sound]"
      : [
          `[1:a:0]${STEREO}[voice]`,
          ...music.map(musicFilter),
          // Adding sounds together can overload, which would crackle. The limiter prevents it.
          `[voice]${labels}amix=inputs=${music.length + 1}:duration=first:normalize=0,alimiter=limit=0.97:level=0:latency=1[sound]`,
        ].join(";");
  return [
    ...common,
    ...listInput("mov,mp4,m4a,3gp,3g2,mj2"),
    "-i",
    videoList,
    ...listInput("wav"),
    "-i",
    soundList,
    ...music.flatMap(({ source, sourceStartMs, lengthMs, playbackRate }) => [
      "-ss",
      seconds(sourceStartMs),
      "-t",
      seconds(lengthMs * playbackRate + 100),
      "-vn",
      ...safeInput,
      "-i",
      resolve(source.storagePath),
    ]),
    "-filter_complex",
    mix,
    "-map",
    "0:v:0",
    "-map",
    "[sound]",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    ...dropMetadata,
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    output,
  ];
}

/** The newest frame count in FFmpeg's `-progress` output, or null if this text has none. */
export function parseFrame(text: string): number | null {
  const last = [...text.matchAll(/^frame=\s*(\d+)/gm)].at(-1);
  return last ? Number(last[1]) : null;
}
