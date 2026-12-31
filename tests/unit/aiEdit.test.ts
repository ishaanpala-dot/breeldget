import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assembleEdit } from "@/features/ai/assemble";
import { listMoments, MAX_PIECES, snapToPauses } from "@/features/ai/moments";
import { cleanPicks, describeRequest, findPlanProblem, trimToLength } from "@/features/ai/request";
import { draftInputSchema } from "@/features/ai/schema";
import type { TranscriptSegment } from "@/features/media/schema";
import { getTrack, getVideoTrack } from "@/features/timeline/operations";
import { getGainAt } from "@/features/timeline/placed";
import { timelineSchema } from "@/features/timeline/schema";

const say = (
  assetId: string,
  startMs: number,
  endMs: number,
  text: string,
  confidence = 1,
): TranscriptSegment => {
  const words = text.split(" ");
  const each = (endMs - startMs) / words.length;
  return {
    id: randomUUID(),
    assetId,
    startMs,
    endMs,
    text,
    confidence,
    words: words.map((word, index) => ({
      startMs: Math.round(startMs + index * each),
      endMs: Math.round(startMs + (index + 1) * each),
      text: word,
    })),
  };
};

const talk = {
  id: randomUUID(),
  kind: "video" as const,
  originalName: "a.mp4",
  durationMs: 10_000,
};
const view = { id: randomUUID(), kind: "video" as const, originalName: "b.mp4", durationMs: 7_000 };
const photo = { id: randomUUID(), kind: "image" as const, originalName: "c.png", durationMs: null };
const song = { id: randomUUID(), kind: "audio" as const, durationMs: 60_000 };
const segments = [
  say(talk.id, 1000, 3000, "One two three four."),
  say(talk.id, 3000, 5000, "Um sorry start again."),
  say(talk.id, 5000, 7000, "Mumble mumble.", 0.1),
  say(talk.id, 7000, 9000, "Five six seven eight."),
];
const transcripts = [{ assetId: talk.id, language: "en", segments }];
const canvas = { width: 1080, height: 1920, frameRate: 30 };

describe("moments", () => {
  it("offers sentences, pieces of silent footage and stills, without unclear speech", () => {
    const moments = listMoments([talk, view, photo], transcripts, new Map());
    expect(moments.map((moment) => moment.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(moments.map((moment) => moment.speech)).toEqual([
      "One two three four.",
      "Um sorry start again.",
      "Five six seven eight.",
      null,
      null,
      null,
    ]);
    expect(moments.slice(3, 5).map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [0, 3500],
      [3500, 7000],
    ]);
  });

  it("samples long silent footage evenly instead of offering all of it", () => {
    const long = { ...view, durationMs: 600_000 };
    const moments = listMoments([long, talk], [], new Map());
    expect(moments.length).toBeLessThanOrEqual(MAX_PIECES + 1);
    expect(Math.max(...moments.map(({ startMs, endMs }) => endMs - startMs))).toBeLessThan(5000);
    expect(moments.at(-1)).toMatchObject({ assetId: talk.id });
    const starts = moments.filter(({ assetId }) => assetId === long.id).map((m) => m.startMs);
    expect(starts[0]).toBeLessThan(30_000);
    expect(starts.at(-1)).toBeGreaterThan(560_000);
  });

  it("cuts in the pauses around a sentence, leaving out dead air", () => {
    const pauses = [
      { startMs: 0, endMs: 1200 },
      { startMs: 2800, endMs: 4000 },
    ];
    expect(snapToPauses(segments[0]!, pauses, 10_000)).toEqual({ startMs: 1100, endMs: 2980 });
    // With no pause nearby, the recognised times are all there is to go on.
    expect(snapToPauses(segments[0]!, [], 10_000)).toEqual({ startMs: 1000, endMs: 3000 });
    // Never past the end of the file.
    expect(snapToPauses(segments[3]!, [], 8_900).endMs).toBe(8_900);
  });

  it("never lets two moments share footage", () => {
    const close = [say(talk.id, 0, 1000, "One."), say(talk.id, 1000, 2000, "Two.")];
    const pauses = new Map([[talk.id, [{ startMs: 1300, endMs: 1700 }]]]);
    const moments = listMoments([talk], [{ assetId: talk.id, segments: close }], pauses);
    for (const [index, moment] of moments.entries()) {
      expect(moment.endMs).toBeGreaterThan(moment.startMs);
      if (index > 0) expect(moment.startMs).toBeGreaterThanOrEqual(moments[index - 1]!.endMs);
    }
  });
});

describe("the AI's plan", () => {
  const moments = listMoments([talk, view], transcripts, new Map());

  it("is asked for with the exact words, and told when nobody speaks", () => {
    const text = describeRequest("My tips", 30_000, moments);
    expect(text).toContain("Brief: My tips\nTarget length: 30 seconds");
    expect(text).toContain("1. [a.mp4, 2.0s] One two three four.");
    expect(text).toContain("4. [b.mp4, 3.5s] (nobody speaks)");
    const seen = moments.map((moment) => ({ ...moment, picture: "A calm sea" }));
    expect(describeRequest("Sea", 30_000, seen)).toContain("(nobody speaks) Picture: A calm sea");
  });

  it("can't use moments that don't exist, or use one twice", () => {
    const picks = [3, 99, 3, 0, 1].map((moment) => ({
      moment,
      reason: "",
      role: "main point" as const,
    }));
    expect(cleanPicks({ picks }, moments).map(({ moment }) => moment)).toEqual([3, 1]);
  });

  it("is sent back when it is empty or far too long", () => {
    const all = moments.map(({ number }) => ({
      moment: number,
      reason: "",
      role: "main point" as const,
    }));
    expect(findPlanProblem([], moments, 5000)).toMatch(/picked nothing/);
    expect(findPlanProblem(all, moments, 5000)).toMatch(
      /add up to 13\.0s, but the target is 5\.0s/,
    );
    expect(findPlanProblem(all, moments, 12_000)).toBeNull();
  });

  it("is trimmed to length by leaving out details", () => {
    const plan = moments.map(({ number }) => ({
      moment: number,
      reason: "",
      role:
        number === 1
          ? ("opening" as const)
          : number === 5
            ? ("ending" as const)
            : ("detail" as const),
    }));
    const trim = (targetMs: number) =>
      trimToLength(plan, moments, targetMs).map(({ moment }) => moment);
    // Lengths are 2, 2, 2, 3.5 and 3.5 seconds.
    expect(trim(13_000)).toEqual([1, 2, 3, 4, 5]);
    expect(trim(9_500)).toEqual([1, 2, 3, 5]);
    expect(trim(1_000)).toEqual([1, 5]);
  });

  it("only accepts a complete request", () => {
    const input = {
      brief: " Tips ",
      targetMs: 30_000,
      assetIds: [talk.id],
      captions: true,
      musicId: null,
    };
    expect(draftInputSchema.parse(input).brief).toBe("Tips");
    expect(draftInputSchema.safeParse({ ...input, brief: "  " }).success).toBe(false);
    expect(draftInputSchema.safeParse({ ...input, assetIds: [] }).success).toBe(false);
  });
});

describe("assembleEdit", () => {
  const moments = listMoments([talk, view, photo], transcripts, new Map());
  const build = (numbers: number[], extra: { captions?: boolean; music?: typeof song } = {}) =>
    assembleEdit({
      picks: numbers.map((moment) => ({ moment, reason: `Reason ${moment}` })),
      moments,
      sources: [talk, view, photo],
      transcripts,
      canvas,
      captions: extra.captions ?? false,
      music: extra.music ?? null,
      newId: randomUUID,
    });

  it("lays the chosen moments out in order, using exactly those parts", () => {
    const { timeline, reasons } = build([3, 6, 1]);
    const { clips } = getVideoTrack(timeline);
    expect(clips.map((c) => [c.assetId, c.sourceInMs, c.sourceOutMs, c.timelineStartMs])).toEqual([
      [talk.id, 7000, 9000, 0],
      [photo.id, 0, 2500, 2000],
      [talk.id, 1000, 3000, 4500],
    ]);
    expect(timeline.durationMs).toBe(6500);
    expect(reasons).toEqual(
      clips.map((clip, index) => ({ clipId: clip.id, reason: `Reason ${[3, 6, 1][index]}` })),
    );
    expect(timelineSchema.safeParse(timeline).success).toBe(true);
  });

  it("plays neighbouring moments on without a cut", () => {
    const { timeline, reasons } = build([1, 2, 4, 5]);
    const { clips } = getVideoTrack(timeline);
    expect(clips.map((clip) => [clip.sourceInMs, clip.sourceOutMs])).toEqual([
      [1000, 5000],
      [0, 7000],
    ]);
    expect(reasons[0]!.reason).toBe("Reason 1 Reason 2");
    // Going backwards is a real cut, even between neighbours.
    expect(getVideoTrack(build([2, 1]).timeline).clips).toHaveLength(2);
  });

  it("captions only what was really said, where it now plays", () => {
    const { timeline } = build([3, 1], { captions: true });
    const { clips } = getTrack(timeline, "captions");
    expect(clips.map((caption) => caption.text)).toEqual([
      "Five six seven eight.",
      "One two three four.",
    ]);
    expect(clips.map((caption) => caption.startMs)).toEqual([0, 2000]);
    expect(getTrack(build([3, 1]).timeline, "captions").clips).toEqual([]);
  });

  it("leaves out a stray word from the next sentence", () => {
    const late = [say(talk.id, 0, 2000, "One two."), say(talk.id, 2000, 2400, "Sorry.")];
    const said = [{ assetId: talk.id, language: "en", segments: late }];
    const pauses = new Map([[talk.id, [{ startMs: 2500, endMs: 3000 }]]]);
    const [first] = listMoments([talk], said, pauses);
    expect(first!.endMs).toBeGreaterThan(2400);
    const { timeline } = assembleEdit({
      picks: [{ moment: 1, reason: "" }],
      moments: [first!],
      sources: [talk],
      transcripts: said,
      canvas,
      captions: true,
      music: null,
      newId: randomUUID,
    });
    expect(getTrack(timeline, "captions").clips.map(({ text }) => text)).toEqual(["One two."]);
  });

  it("keeps music quiet under speech, and fades it out with the edit", () => {
    const volumeOf = (timeline: ReturnType<typeof build>["timeline"]) =>
      getTrack(timeline, "audio").clips[0]!.volume;
    const { timeline } = build([1, 3], { music: song });
    expect(volumeOf(timeline)).toBeLessThan(0.3);
    expect(volumeOf(build([4], { music: song }).timeline)).toBeGreaterThan(0.5);
    const clip = getTrack(timeline, "audio").clips[0]!;
    expect(getGainAt(clip, timeline.durationMs - 1, timeline.durationMs)).toBeLessThan(0.01);
    expect(timelineSchema.safeParse(timeline).success).toBe(true);
  });
});
