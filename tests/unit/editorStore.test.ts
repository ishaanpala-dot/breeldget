import { describe, expect, it } from "vitest";
import { deleteClip, findClip, updateClip, updateTrack } from "@/features/timeline/operations";
import { createEditorStore } from "@/stores/editorStore";
import { makeSource, makeTimeline } from "../helpers/timeline";

function setUp() {
  const [a, b] = [makeSource(), makeSource()];
  const { timeline, ids } = makeTimeline(a, b);
  const store = createEditorStore(timeline);
  return { a, ids, original: timeline, store, get: store.getState };
}

describe("editor store", () => {
  it("undoes and redoes, and a new edit clears redo", () => {
    const { store, ids, original, get } = setUp();
    get().edit((timeline) => deleteClip(timeline, ids[0]));
    const shorter = get().timeline;
    get().undo();
    expect(get().timeline).toBe(original);
    get().redo();
    expect(get().timeline).toBe(shorter);
    get().undo();
    get().edit((timeline) => deleteClip(timeline, ids[1]!));
    get().redo();
    expect(store.getState().timeline.tracks[0]!.clips[0]!.id).toBe(ids[0]);
    get().undo();
    get().undo();
    expect(get().timeline).toBe(original);
  });

  it("treats one slider drag as one step, and an edit that changes nothing as none", () => {
    const { ids, original, get } = setUp();
    for (const volume of [0.9, 0.5, 0.2]) {
      get().edit((timeline) => updateClip(timeline, ids[0], { volume }), { mergeKey: "volume" });
    }
    expect(findClip(get().timeline, ids[0])!.volume).toBe(0.2);
    get().edit((timeline) => timeline);
    expect(get().past).toHaveLength(1);
    get().undo();
    expect(get().timeline).toBe(original);
  });

  it("keeps the playhead and selection valid when clips go", () => {
    const { ids, get } = setUp();
    get().seek(99_999);
    expect(get().playheadMs).toBe(8000);
    get().select({ type: "clip", id: ids[1]! });
    get().edit((timeline) => deleteClip(timeline, ids[1]!));
    expect(get()).toMatchObject({ playheadMs: 4000, selection: null });
  });

  it("refuses edits on a locked track but can unlock it", () => {
    const { ids, get } = setUp();
    get().edit((timeline) => updateTrack(timeline, "video", { locked: true }));
    const locked = get().timeline;
    get().edit((timeline) => deleteClip(timeline, ids[0]));
    expect(get().timeline).toBe(locked);
    get().edit((timeline) => updateTrack(timeline, "video", { locked: false }), {
      evenIfLocked: true,
    });
    get().edit((timeline) => deleteClip(timeline, ids[0]));
    expect(get().timeline.durationMs).toBe(4000);
  });

  it("starts again from the beginning when played at the end", () => {
    const { get } = setUp();
    get().seek(8000);
    get().setPlaying(true);
    expect(get()).toMatchObject({ playing: true, playheadMs: 0 });
    get().edit((timeline) => updateTrack(timeline, "video", { muted: true }), {
      keepPlaying: true,
    });
    expect(get().playing).toBe(true);
    get().select({ type: "asset", id: "x" });
    expect(get().playing).toBe(false);
  });

  it("can't bring back clips of a removed file", () => {
    const { a, ids, get } = setUp();
    get().edit((timeline) => deleteClip(timeline, ids[0]));
    get().forgetAsset(a.id);
    get().undo();
    expect(findClip(get().timeline, ids[0])).toBeNull();
  });

  it("won't play an empty timeline", () => {
    const { getState } = createEditorStore(makeTimeline().timeline);
    getState().setPlaying(true);
    expect(getState().playing).toBe(false);
  });
});
