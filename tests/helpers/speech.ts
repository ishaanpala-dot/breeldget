import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { hasFfmpeg } from "./media";

const run = promisify(execFile);
export const modelsDir = path.resolve("data/models");

/** Real recognition needs the downloaded models, and Windows' built-in voice to listen to. */
export const canTestSpeech = () =>
  process.platform === "win32" &&
  hasFfmpeg() &&
  ["ggml-base.bin", "ggml-small.bin"].every((name) => fs.existsSync(path.join(modelsDir, name)));

/** Makes a vertical video in which a computer voice reads the text. */
export async function makeSpokenVideo(text: string, folder: string, name: string) {
  const voice = path.join(folder, "voice.wav");
  const script = [
    "Add-Type -AssemblyName System.Speech;",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;",
    "$s.SetOutputToWaveFile($env:VOICE_FILE); $s.Speak($env:VOICE_TEXT); $s.Dispose()",
  ].join(" ");
  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, VOICE_FILE: voice, VOICE_TEXT: text },
  });
  const output = path.join(folder, name);
  await run(process.env.FFMPEG_PATH || "ffmpeg", [
    ...["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=30", "-i", voice],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-shortest", output],
  ]);
  return output;
}
