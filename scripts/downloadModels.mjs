// Downloads the free models Breeldget uses: two for speech (about 640 MB), checked on arrival,
// and one for AI edits (several GB), which Ollama fetches and checks.
// Nothing about you or your footage is sent.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import aiDefaults from "../src/lib/config/aiDefaults.json" with { type: "json" };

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

// Breeldget's own copy of Ollama, or the one that opens with the Ollama app. Both use the same models.
const urls = [process.env.OLLAMA_URL?.trim() || aiDefaults.url, "http://127.0.0.1:11434"];
const model = process.env.AI_MODEL?.trim() || aiDefaults.model;
if (/[:-]cloud$/.test(model)) throw new Error(`${model} runs on somebody else's computers.`);

let response = null;
for (const url of urls) {
  response ??= await fetch(`${url}/api/pull`, {
    method: "POST",
    body: JSON.stringify({ model }),
  }).catch(() => null);
}
if (response?.ok && response.body) {
  console.log(`Downloading ${model} for AI edits…`);
  let shown = -1;
  let rest = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines.filter(Boolean)) {
      const { error, total, completed } = JSON.parse(line);
      if (error) throw new Error(`Couldn't download ${model}. ${error}`);
      const percent = total > 1e8 ? Math.floor((100 * (completed ?? 0)) / total) : -1;
      if (percent >= shown + 5) {
        shown = percent;
        console.log(`${percent}%`);
      }
    }
  }
  console.log("The AI model is ready.");
} else {
  console.log(
    "\nThe AI model wasn't downloaded, because Ollama isn't running. To use AI edits, install it from https://ollama.com, open it, then run this again. Everything else works without it.",
  );
}
