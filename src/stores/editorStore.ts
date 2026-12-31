import { createContext, useContext } from "react";
import { createStore, type StoreApi, useStore } from "zustand";
import { countUses, type EditableTrack, findItem, getTrack } from "@/features/timeline/operations";
import type { Timeline } from "@/features/timeline/schema";

const HISTORY_LIMIT = 200;
export const ZOOM = { min: 2, max: 300, initial: 60 };

export type Selection = { type: "asset" | "clip"; id: string } | null;

export type EditorState = {
  timeline: Timeline;
  past: Timeline[];
  future: Timeline[];
  /** Repeated edits with the same key, such as dragging a slider, undo as one step. */
  mergeKey: string | null;
  selection: Selection;
  playheadMs: number;
  playing: boolean;
  /** Goes up whenever the playhead jumps, telling the preview to jump too. */
  jumps: number;
  /** Zoom, in pixels per second. */
  zoom: number;
  snapping: boolean;

  edit: (
    change: (timeline: Timeline) => Timeline,
    options?: {
      /** The track being changed, which must not be locked. Video unless stated. */
      track?: EditableTrack;
      mergeKey?: string;
      evenIfLocked?: boolean;
      /** For changes, such as volume, that don't move anything in time. */
      keepPlaying?: boolean;
    },
  ) => void;
  undo: () => void;
  redo: () => void;
  /** Drops history that needs a removed file, so undo can't bring back a broken clip. */
  forgetAsset: (assetId: string) => void;
  select: (selection: Selection) => void;
  seek: (timeMs: number) => void;
  /** Only for the preview, which moves the playhead as the video plays. */
  followPlayback: (timeMs: number) => void;
  setPlaying: (playing: boolean) => void;
  setZoom: (zoom: number) => void;
  toggleSnapping: () => void;
};

export function createEditorStore(timeline: Timeline) {
  return createStore<EditorState>()((set, get) => {
    const clampTime = (timeMs: number, { durationMs }: Timeline) =>
      Math.min(Math.max(0, Math.round(timeMs)), durationMs);

    /** What always follows from showing a different timeline. */
    function show(next: Timeline): Partial<EditorState> {
      const { selection, playheadMs, jumps } = get();
      const gone = selection?.type === "clip" && !findItem(next, selection.id);
      return {
        timeline: next,
        playing: false,
        playheadMs: clampTime(playheadMs, next),
        jumps: jumps + 1,
        selection: gone ? null : selection,
      };
    }

    return {
      timeline,
      past: [],
      future: [],
      mergeKey: null,
      selection: null,
      playheadMs: 0,
      playing: false,
      jumps: 0,
      zoom: ZOOM.initial,
      snapping: true,

      edit(
        change,
        { track = "video", mergeKey = null, evenIfLocked = false, keepPlaying = false } = {},
      ) {
        const state = get();
        if (getTrack(state.timeline, track).locked && !evenIfLocked) return;
        const next = change(state.timeline);
        if (next === state.timeline) return;
        const merges = mergeKey !== null && mergeKey === state.mergeKey;
        set({
          ...(keepPlaying ? { timeline: next } : show(next)),
          past: merges ? state.past : [...state.past, state.timeline].slice(-HISTORY_LIMIT),
          future: [],
          mergeKey,
        });
      },

      undo() {
        const { past, future, timeline: current } = get();
        const previous = past.at(-1);
        if (!previous) return;
        set({
          ...show(previous),
          past: past.slice(0, -1),
          future: [current, ...future],
          mergeKey: null,
        });
      },

      redo() {
        const { past, future, timeline: current } = get();
        const [next, ...rest] = future;
        if (!next) return;
        set({ ...show(next), past: [...past, current], future: rest, mergeKey: null });
      },

      forgetAsset(assetId) {
        const unaffected = (item: Timeline) => countUses(item, assetId) === 0;
        set(({ past, future }) => ({
          past: past.filter(unaffected),
          future: future.filter(unaffected),
          mergeKey: null,
        }));
      },

      select: (selection) =>
        set(({ playing }) => ({
          selection,
          mergeKey: null,
          // An imported file takes over the preview, so the edit can't keep playing.
          playing: selection?.type === "asset" ? false : playing,
        })),

      seek: (timeMs) =>
        set((state) => ({
          playheadMs: clampTime(timeMs, state.timeline),
          jumps: state.jumps + 1,
          selection: state.selection?.type === "asset" ? null : state.selection,
        })),

      followPlayback: (timeMs) =>
        set((state) => ({ playheadMs: clampTime(timeMs, state.timeline) })),

      setPlaying: (playing) =>
        set((state) => {
          if (!playing) return { playing: false };
          const { durationMs } = state.timeline;
          if (durationMs === 0) return state;
          const atEnd = state.playheadMs >= durationMs;
          return {
            playing: true,
            selection: state.selection?.type === "asset" ? null : state.selection,
            ...(atEnd ? { playheadMs: 0, jumps: state.jumps + 1 } : {}),
          };
        }),

      setZoom: (zoom) => set({ zoom: Math.min(Math.max(zoom, ZOOM.min), ZOOM.max) }),
      toggleSnapping: () => set(({ snapping }) => ({ snapping: !snapping })),
    };
  });
}

export type EditorStore = StoreApi<EditorState>;
export const EditorStoreContext = createContext<EditorStore | null>(null);

export function useEditorStore(): EditorStore {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error("This component must be inside the editor");
  return store;
}

export const useEditor = <T>(selector: (state: EditorState) => T): T =>
  useStore(useEditorStore(), selector);
