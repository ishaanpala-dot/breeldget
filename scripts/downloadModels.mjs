// Downloads the two free Whisper speech models (about 640 MB) and checks they arrived intact.
// Nothing about you or your footage is sent.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
const folder =
  process.env.SPEECH_MODELS_DIR?.trim() ||
  path.join(process.env.BREELDGET_DATA_DIR?.trim() || "data", "models");

// Pinned to exact files, so a changed download is refused.
const MODELS = {
  "ggml-base.bin": "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
  "ggml-small.bin": "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
};

fs.mkdirSync(folder, { recursive: true });
for (const [name, expected] of Object.entries(MODELS)) {
  const target = path.join(folder, name);
  if (fs.existsSync(target)) {
    console.log(`${name} is already here.`);
    continue;
  }
  console.log(`Downloading ${name}…`);
  const url = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${name}`;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Couldn't download ${name}`);
  const hash = createHash("sha256");
  const measure = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk);
      done(null, chunk);
    },
  });
  const partial = `${target}.part`;
  await pipeline(Readable.fromWeb(response.body), measure, fs.createWriteStream(partial));
  if (hash.digest("hex") !== expected) {
    fs.rmSync(partial);
    throw new Error(`${name} arrived damaged. Run this again.`);
  }
  fs.renameSync(partial, target);
}
console.log(`Speech models are ready in ${path.resolve(folder)}`);
