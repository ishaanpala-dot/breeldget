"use client";

import { useCallback, useEffect, useRef } from "react";
import type { AssetView } from "@/features/media/schema";
import { findClipAt, getSourceTime, getVideoTrack } from "@/features/timeline/operations";
import { getTimelineRange, type TimelineClip } from "@/features/timeline/schema";
import { assetFileUrl } from "@/lib/api/assetsClient";
import { useEditor, useEditorStore } from "@/stores/editorStore";

/** Below this, `readyState` means the next frame hasn't loaded yet. */
const CAN_PLAY = 3;

/**
 * Plays the timeline one clip after another. The playing video is the clock: the playhead
 * follows what is really on screen, so the two can't drift apart. The next clip waits
 * underneath, already loaded and at its first frame, which keeps cuts quick.
 */
export function VideoPlayer({ assets }: { assets: AssetView[] }) {
  const store = useEditorStore();
  const timeline = useEditor((state) => state.timeline);
  const playing = useEditor((state) => state.playing);
  const jumps = useEditor((state) => state.jumps);
  const activeId = useEditor((state) => findClipAt(state.timeline, state.playheadMs)?.id);
  const videos = useRef(new Map<string, HTMLVideoElement>());

  const { clips, muted } = getVideoTrack(timeline);
  const activeIndex = clips.findIndex((clip) => clip.id === activeId);
  const mounted = activeIndex === -1 ? [] : clips.slice(activeIndex, activeIndex + 2);

  /** Puts a video on the frame it should show now. */
  const position = useCallback(
    (clipId: string) => {
      const video = videos.current.get(clipId);
      const { timeline: current, playheadMs } = store.getState();
      const clip = getVideoTrack(current).clips.find((item) => item.id === clipId);
      if (!video || !clip) return;
      const active = findClipAt(current, playheadMs)?.id === clipId;
      const sourceMs = active ? getSourceTime(clip, playheadMs) : clip.sourceInMs;
      // The very end of a file has no frame to show, so stop just short of it.
      const last = Number.isFinite(video.duration) ? video.duration - 0.05 : Infinity;
      video.currentTime = Math.max(0, Math.min(sourceMs / 1000, last));
    },
    [store],
  );

  useEffect(() => {
    for (const [id, video] of videos.current) {
      if (!video.isConnected) videos.current.delete(id);
    }
  });

  // Follow jumps and edits. During normal playback the videos lead instead.
  useEffect(() => {
    for (const id of videos.current.keys()) position(id);
  }, [jumps, position]);

  useEffect(() => {
    for (const [id, video] of videos.current) {
      if (!playing || id !== activeId) video.pause();
    }
    // The clip that has just become "next" was mounted at its first frame by `register`.
  }, [playing, activeId]);

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now();
    let request = requestAnimationFrame(function tick(now) {
      const elapsed = now - previous;
      previous = now;
      const { timeline: current, playheadMs, followPlayback, setPlaying } = store.getState();
      const clip = findClipAt(current, playheadMs);
      if (playheadMs >= current.durationMs) return setPlaying(false);

      const { startMs, endMs } = clip
        ? getTimelineRange(clip)
        : { startMs: 0, endMs: current.durationMs };
      const video = clip && videos.current.get(clip.id);
      let next = playheadMs;
      if (!video) {
        next += elapsed; // A still image, or music on its own: time simply passes.
      } else if (video.ended) {
        next = endMs;
      } else if (!video.error) {
        if (video.paused) {
          video.play().catch((error: DOMException) => {
            // "AbortError" only means playback was paused again before it began.
            if (error.name !== "AbortError") setPlaying(false);
          });
        }
        if (!video.seeking && video.readyState >= CAN_PLAY) {
          next = startMs + (video.currentTime * 1000 - clip.sourceInMs) / clip.playbackRate;
        }
      } else {
        setPlaying(false);
      }
      followPlayback(Math.min(Math.max(next, startMs), endMs));
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, store]);

  function register(clip: TimelineClip, video: HTMLVideoElement | null) {
    // React clears and sets refs on every redraw. Only a different element needs setting up,
    // because repositioning one that is about to play would make every cut stutter.
    if (!video) return;
    if (videos.current.get(clip.id) !== video) {
      videos.current.set(clip.id, video);
      position(clip.id);
    }
    video.volume = Math.min(1, clip.volume);
    video.playbackRate = clip.playbackRate;
  }

  return mounted.map((clip) => {
    const asset = assets.find((item) => item.id === clip.assetId);
    if (!asset) return null;
    const active = clip.id === activeId;
    const fit = clip.transform.fit === "cover" ? "object-cover" : "object-contain";
    const className = `absolute inset-0 size-full ${fit} ${active ? "" : "invisible"}`;
    if (asset.kind === "image") {
      return (
        // eslint-disable-next-line @next/next/no-img-element -- a local file, already resized
        <img
          key={clip.id}
          src={assetFileUrl(asset, "proxy")}
          alt={active ? asset.originalName : ""}
          className={className}
        />
      );
    }
    return (
      <video
        key={clip.id}
        ref={(video) => register(clip, video)}
        data-testid={active ? "active-video" : undefined}
        src={assetFileUrl(asset, "proxy")}
        preload="auto"
        playsInline
        muted={muted}
        aria-hidden={!active}
        aria-label={active ? asset.originalName : undefined}
        onLoadedMetadata={() => position(clip.id)}
        className={className}
      />
    );
  });
}
