"use client";

import { useEffect, useRef } from "react";
import type { AssetView } from "@/features/media/schema";
import { getSourceTime, getTrack } from "@/features/timeline/operations";
import { getGainAt } from "@/features/timeline/placed";
import { getTimelineRange } from "@/features/timeline/schema";
import { assetFileUrl } from "@/lib/api/assetsClient";
import { type EditorState, useEditor, useEditorStore } from "@/stores/editorStore";

/** Correcting the sound causes an audible skip, so small differences are left alone. */
const MAX_DRIFT_SECONDS = 0.12;
/** The playhead stands still this long only when the picture is waiting to load. */
const STALL_MS = 250;

/** Plays the audio track, following the playhead that the picture moves. */
export function AudioPlayer({ assets }: { assets: AssetView[] }) {
  const store = useEditorStore();
  const { clips, muted } = useEditor((state) => getTrack(state.timeline, "audio"));
  // The clip playing now or coming up, plus the one after it, so both are loaded in time.
  const first = useEditor((state) =>
    getTrack(state.timeline, "audio").clips.findIndex(
      (clip) => getTimelineRange(clip).endMs > state.playheadMs,
    ),
  );
  const mounted = first === -1 ? [] : clips.slice(first, first + 2);
  const players = useRef(new Map<string, HTMLAudioElement>());

  useEffect(() => {
    let lastMs = -1;
    let movedAt = 0;

    function follow({ timeline, playheadMs, playing }: EditorState) {
      const now = performance.now();
      if (playheadMs !== lastMs) [lastMs, movedAt] = [playheadMs, now];
      const running = playing && now - movedAt < STALL_MS;

      for (const [id, player] of players.current) {
        const clip = getTrack(timeline, "audio").clips.find((item) => item.id === id);
        const range = clip && getTimelineRange(clip);
        const wanted = clip ? getSourceTime(clip, playheadMs) / 1000 : 0;
        const audible = range && playheadMs >= range.startMs && playheadMs < range.endMs && running;
        // The playable copy can be a touch shorter than the original.
        if (!clip || !audible || wanted > player.duration - 0.02) {
          player.pause();
          continue;
        }
        player.volume = Math.min(1, getGainAt(clip, playheadMs, timeline.durationMs));
        if (player.paused || Math.abs(player.currentTime - wanted) > MAX_DRIFT_SECONDS) {
          player.currentTime = wanted;
        }
        if (player.paused) {
          // Refused only if stopped again at once, which needs no action.
          player.play().catch(() => {});
        }
      }
    }

    return store.subscribe(follow);
  }, [store]);

  return mounted.map((clip) => {
    const asset = assets.find((item) => item.id === clip.assetId);
    if (!asset) return null;
    return (
      <audio
        key={clip.id}
        data-testid="track-audio"
        ref={(player) => {
          if (!player) return;
          players.current.set(clip.id, player);
          return () => {
            player.pause();
            players.current.delete(clip.id);
          };
        }}
        src={assetFileUrl(asset, "proxy")}
        preload="auto"
        muted={muted}
      />
    );
  });
}
