import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { captionSpeech, splitIntoLines } from "@/features/captions/fromSpeech";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { TranscriptWord } from "@/features/media/schema";
import {
  buildSegments,
  findAgreement,
  isUnsure,
  removeSoundNotes,
} from "@/features/speech/transcript";
import {
  findItem,
  getTrack,
  moveClip,
  splitClipAt,
  trimClip,
  updateClip,
  updateTrack,
} from "@/features/timeline/operations";
import { addAudio, addCaption, trimItem, updateCaption } from "@/features/timeline/placed";
import { type Timeline, timelineSchema } from "@/features/timeline/schema";
import { escapeFilterValue, whisperArgs } from "@/lib/ffmpeg/commands";
import { chooseParts, parseSilences, parseWords } from "@/lib/speech/parse";
import { createWhisperTranscriber } from "@/lib/speech/whisper";
import { canTestSpeech, makeSpokenVideo, modelsDir } from "../helpers/speech";
import { makeTempDir } from "../helpers/tempDir";
import { makeSource, makeTimeline } from "../helpers/timeline";

/** Words of 250 ms each, one after another. */
const say = (text: string, fromMs = 0): TranscriptWord[] =>
  text.split(" ").map((word, index) => ({
    text: word,
    startMs: fromMs + index * 250,
    endMs: fromMs + (index + 1) * 250,
  }));
const texts = (words: { text: string }[]) => words.map((word) => word.text).join(" ");

describe("reading Whisper's output", () => {
  const whole = { startMs: 0, endMs: 10_000 };

  it("reads words, even with quotes FFmpeg doesn't escape", () => {
    const { words, language } = parseWords(
      '{"start":0,"end":500,"text":"Say","language":"en"}\n{"start":500,"end":900,"text":""hi"","language":"en"}\n',
      whole,
    );
    expect(language).toBe("en");
    expect(words).toEqual([
      { startMs: 0, endMs: 500, text: "Say" },
      { startMs: 500, endMs: 900, text: '"hi"' },
    ]);
  });

  it("gives every word some time, in order, within its part", () => {
    const { words } = parseWords(
      [
        [0, 400, "a"],
        [300, 300, "b"],
        [900, 5000, "c"],
        [1500, 1600, "d"],
      ]
        .map(([start, end, text]) => `{"start":${start},"end":${end},"text":"${text}"}`)
        .join("\n"),
      { startMs: 60_000, endMs: 61_000 },
    );
    expect(words).toEqual([
      { startMs: 60_000, endMs: 60_400, text: "a" },
      { startMs: 60_400, endMs: 60_401, text: "b" },
      { startMs: 60_900, endMs: 61_000, text: "c" },
    ]);
  });

  it("handles silence and unreadable output", () => {
    expect(parseWords("", whole)).toEqual({ words: [], language: null });
    expect(parseWords('{"start":0,"end":5,"text":"\uFFFD"}', whole).words).toEqual([]);
  });

  it("cuts long files in their longest silence, and short ones not at all", async () => {
    const silences = parseSilences(
      "lavfi.silence_start=80.0\nlavfi.silence_end=80.3\nlavfi.silence_start=95\nlavfi.silence_end=97\nlavfi.silence_start=299",
    );
    expect(silences[1]).toEqual({ startMs: 95_000, endMs: 97_000 });
    expect(await chooseParts(300_000, async () => silences)).toEqual([
      { startMs: 0, endMs: 96_000 },
      { startMs: 96_000, endMs: 216_000 },
      { startMs: 216_000, endMs: 300_000 },
    ]);
    const unused = () => Promise.reject(new Error("Not needed"));
    expect(await chooseParts(120_000, unused)).toEqual([{ startMs: 0, endMs: 120_000 }]);
  });

  it("escapes paths that mean something to FFmpeg", () => {
    expect(escapeFilterValue("C:/a b/it's,[1].json")).toBe("C\\\\:/a b/it\\\\\\'s\\,\\[1\\].json");
    const args = whisperArgs({
      input: "C:\\in.mp4",
      output: "C:\\work\\out.json",
      model: "m.bin",
      language: "auto",
      part: { startMs: 1500, endMs: 4000 },
      useGpu: true,
    });
    expect(args).toContain("C:\\in.mp4");
    expect(args[args.indexOf("-ss") + 1]).toBe("1.500");
    expect(args[args.indexOf("-t") + 1]).toBe("2.500");
    expect(args[args.indexOf("-af") + 1]).toContain("destination=C\\\\:/work/out.json");
  });
});

describe("telling speech from guesses", () => {
  it("removes notes about sounds, but keeps real brackets left open", () => {
    expect(texts(removeSoundNotes(say("[Music] Hello (soft piano music) there ♪ ♪♪")))).toBe(
      "Hello there",
    );
    const open = "well (I think this one is never closed at all";
    expect(texts(removeSoundNotes(say(open)))).toBe(open);
  });

  it("finds the words two recognisers share, in order", () => {
    const agreed = findAgreement(say("First, clean your lens."), say("first lean your lens"));
    expect(agreed).toEqual([true, false, true, true]);
    expect(findAgreement(say("a b"), [])).toEqual([false, false]);
    expect(findAgreement(say("— !"), say("? —"))).toEqual([false, false]);
  });

  it("splits into sentences and marks the ones only one of them heard", () => {
    const words = [...say("Clean your lens."), ...say("Partners, auditors and sales.", 2000)];
    const segments = buildSegments("a", words, say("clean your lens thanks"), "en", randomUUID);
    expect(segments.map(({ text, confidence }) => [text, confidence])).toEqual([
      ["Clean your lens.", 1],
      ["Partners, auditors and sales.", 0],
    ]);
    expect(segments.map(isUnsure)).toEqual([false, true]);
  });

  it("also breaks at long pauses and in endless sentences", () => {
    const paused = [...say("one two"), ...say("three", 5000)];
    expect(buildSegments("a", paused, [], "en", randomUUID)).toHaveLength(2);
    const endless = say(Array(120).fill("word").join(" "));
    const lengths = buildSegments("a", endless, [], "en", randomUUID).map(
      (segment) => segment.endMs - segment.startMs,
    );
    expect(Math.max(...lengths)).toBeLessThanOrEqual(12_000);
  });
});

describe("splitting sentences into captions", () => {
  it("makes short pieces of similar length and loses nothing", () => {
    const sentence =
      "Today I'm going to show you three simple ways to make your videos look better, and none of them cost any money.";
    const lines = splitIntoLines(say(sentence), "en").map(texts);
    expect(lines.join(" ")).toBe(sentence);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(32);
    expect(Math.min(...lines.map((line) => line.split(" ").length))).toBeGreaterThan(1);
    expect(splitIntoLines(say("Clean your lens."), "en")).toHaveLength(1);
    expect(splitIntoLines([], "en")).toEqual([]);
  });

  it("breaks where a reader would", () => {
    const split = (text: string) => splitIntoLines(say(text), "en").map(texts);
    expect(split("Turn off the ceiling light, because it makes shadows under your eyes.")).toEqual([
      "Turn off the ceiling light,",
      "because it makes shadows",
      "under your eyes.",
    ]);
    for (const line of split("It sounds silly, but a smudge on your phone will ruin every shot.")) {
      expect(line).not.toMatch(/ (a|the|your|on)$/);
    }
  });

  it("copes with one very long word and with languages without spaces", () => {
    expect(splitIntoLines(say("x".repeat(80)), "en")).toHaveLength(1);
    const lines = splitIntoLines(say(Array(40).fill("あ").join(" ")), "ja");
    expect(lines).toHaveLength(2);
  });
});

describe("captions from speech", () => {
  const a = makeSource({ durationMs: 10_000 });
  const spoken = [
    ...say("Clean your lens.", 1000),
    ...say("Face the big window.", 4000),
    ...say("Mumble mumble.", 7000),
  ];
  const segments = buildSegments(a.id, spoken, spoken.slice(0, 7), "en", randomUUID);
  const transcript = { assetId: a.id, language: "en", segments };
  const options = {
    includeUnsure: false,
    defaultStyle: DEFAULT_CAPTION_STYLE,
    newId: () => randomUUID() as string,
  };
  const make = (timeline: Timeline, change = {}) =>
    captionSpeech(timeline, [transcript], { ...options, ...change });
  const list = (timeline: Timeline) =>
    getTrack(timeline, "captions").clips.map(({ startMs, endMs, text }) => [startMs, endMs, text]);
  const { timeline, ids } = makeTimeline(a);

  it("land when the words are said, leaving out unclear lines unless asked", () => {
    const made = make(timeline);
    expect(made).toMatchObject({ added: 2, unsure: 1 });
    expect(list(made.timeline)).toEqual([
      [1000, 1750, "Clean your lens."],
      [4000, 5000, "Face the big window."],
    ]);
    const all = make(timeline, { includeUnsure: true });
    expect(all).toMatchObject({ added: 3, unsure: 0 });
    expect(timelineSchema.safeParse(all.timeline).success).toBe(true);
  });

  it("follow the footage that is used, wherever it now is", () => {
    let cut = splitClipAt(timeline, 3000, "second");
    cut = moveClip(cut, "second", 0);
    expect(list(make(cut).timeline)).toEqual([
      [1000, 2000, "Face the big window."],
      [8000, 8750, "Clean your lens."],
    ]);
    // Only the words that are still in the edit.
    const trimmed = trimClip(timeline, ids[0], "start", 4300, a);
    expect(list(make(trimmed).timeline)).toEqual([[0, 700, "the big window."]]);
  });

  it("ignore footage that can't be heard", () => {
    const quiet = updateClip(timeline, ids[0], { volume: 0 });
    expect(make(quiet)).toMatchObject({ added: 0, unsure: 0 });
    expect(make(updateTrack(timeline, "video", { muted: true })).added).toBe(0);
    const voice = { ...makeSource({ kind: "audio", durationMs: 10_000 }), id: a.id };
    const { timeline: other } = makeTimeline(makeSource({ durationMs: 10_000 }));
    expect(make(addAudio(other, voice, "voice", 0)).added).toBe(2);
  });

  it("never touch typed captions, and replace earlier ones from speech", () => {
    let typed = addCaption(timeline, 4500, "mine", DEFAULT_CAPTION_STYLE);
    typed = updateCaption(typed, "mine", { text: "My words" });
    const once = make(typed);
    expect(list(once.timeline)).toEqual([
      [1000, 1750, "Clean your lens."],
      [4000, 4500, "Face the big window."],
      [4500, 6500, "My words"],
    ]);
    const twice = make(once.timeline);
    expect(list(twice.timeline)).toEqual(list(once.timeline));
    // No room at all for the second line.
    const covered = make(trimItem(typed, "mine", "start", 3500));
    expect(covered.added).toBe(1);
    expect(findItem(covered.timeline, "mine")!.item).toMatchObject({ startMs: 3500, endMs: 6500 });
  });

  it("keep the look chosen for the ones they replace", () => {
    const style = { presetId: "boxed", position: "top" as const };
    const first = make(timeline).timeline;
    const { id } = getTrack(first, "captions").clips[0]!;
    const again = make(updateCaption(first, id, { style })).timeline;
    expect(getTrack(again, "captions").clips.every((item) => item.style === style)).toBe(true);
  });
});

describe("the recogniser", () => {
  const temp = makeTempDir("it's [speech], test");
  afterAll(() => temp.remove());
  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";

  it("explains missing models", async () => {
    const transcriber = createWhisperTranscriber({ ffmpeg, modelsDir: temp.dir });
    expect(await transcriber.getProblem()).toMatch(/npm run models/);
  });

  it.runIf(canTestSpeech())(
    "really hears speech, from an awkwardly named folder",
    { timeout: 90_000 },
    async () => {
      const said = "Clean your phone lens. Then face the window for better light.";
      const audioPath = await makeSpokenVideo(said, temp.dir, "talk.mp4");
      const transcriber = createWhisperTranscriber({ ffmpeg, modelsDir });
      const progress: number[] = [];
      const heard = await transcriber.transcribe({
        assetId: randomUUID(),
        audioPath,
        durationMs: 6000,
        workFolder: temp.dir,
        signal: new AbortController().signal,
        onProgress: (value) => progress.push(value),
      });
      expect(heard.language).toBe("en");
      expect(texts(heard.segments)).toBe(said);
      expect(heard.segments.every((segment) => !isUnsure(segment))).toBe(true);
      expect(progress.at(-1)).toBe(1);
      expect(fs.existsSync(path.join(temp.dir, "talk.mp4"))).toBe(true);
    },
  );
});
