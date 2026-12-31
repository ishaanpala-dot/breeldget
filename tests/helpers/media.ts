import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";

export function hasFfmpeg(): boolean {
  try {
    execFileSync(ffmpeg, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Makes tiny synthetic files, so no real footage is ever committed. */
export async function makeFixtures(dir: string) {
  // Playwright can run a file's `afterAll`, then more of its tests, without reloading the file.
  fs.mkdirSync(dir, { recursive: true });
  const file = (name: string) => path.join(dir, name);
  const make = (name: string, ...args: string[]) =>
    run(ffmpeg, ["-v", "error", "-y", ...args, file(name)]);
  const picture = (size: string, seconds: number, rate: string) => [
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${size}:rate=${rate}:duration=${seconds}`,
  ];
  const tone = (seconds: number) => ["-f", "lavfi", "-i", `sine=duration=${seconds}`];
  const h264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];

  await Promise.all([
    make("clip.mp4", ...picture("1080x1920", 2, "30000/1001"), ...tone(2), ...h264, "-shortest"),
    make("silent.mp4", ...picture("320x240", 1, "25"), ...h264),
    make("music.mp3", ...tone(2)),
    make("photo.png", ...picture("1200x800", 1, "1"), "-frames:v", "1"),
    make("photo.jpg", ...picture("1200x800", 1, "1"), "-frames:v", "1"),
    make(
      "hdr.mp4",
      ...picture("640x360", 1, "30"),
      ...h264,
      "-x264-params",
      "colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
    ),
  ]);
  await Promise.all([
    // Stored sideways with a rotation note, the way phones do it.
    make("phone.mp4", "-display_rotation", "90", "-i", file("silent.mp4"), "-c", "copy"),
    make(
      "cover.mp3",
      ...["-i", file("music.mp3"), "-i", file("photo.png"), "-map", "0:a", "-map", "1:v"],
      ...["-c:a", "copy", "-c:v", "png", "-disposition:v", "attached_pic"],
    ),
  ]);
  fs.writeFileSync(file("notes.mp4"), "This is only text.");
  fs.writeFileSync(file("empty.mp4"), "");
  // A playlist pretending to be a video, pointing at another file on this computer.
  fs.writeFileSync(
    file("playlist.mp4"),
    `#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\n${file("clip.mp4")}\n#EXT-X-ENDLIST\n`,
  );
  return file;
}
