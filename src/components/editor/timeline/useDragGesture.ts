"use client";

import { type PointerEvent as ReactPointerEvent, useEffect, useState } from "react";

export type DragPart = "body" | "start" | "end";
export type Drag = { id: string; part: DragPart; deltaX: number };
type Gesture = Drag & { fromX: number; moved: boolean };

/** Smaller movements are treated as a click. */
const DRAG_THRESHOLD = 4;

/**
 * Dragging something on the timeline, or one of its ends. Nothing is changed until release,
 * so a drag is one undo step and Escape abandons it. `active` says what to draw until then.
 */
export function useDragGesture({
  onPress,
  onDrop,
}: {
  /** Runs on every press. Returning false allows the click but not a drag. */
  onPress: (id: string) => boolean;
  onDrop: (drag: Drag) => void;
}) {
  const [gesture, setGesture] = useState<Gesture | null>(null);

  useEffect(() => {
    if (!gesture) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setGesture(null);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [gesture]);

  const handlers = (id: string, part: DragPart) => ({
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.stopPropagation();
      if (!onPress(id)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setGesture({ id, part, fromX: event.clientX, deltaX: 0, moved: false });
    },
    onPointerMove({ clientX }: ReactPointerEvent<HTMLElement>) {
      setGesture((current) => {
        if (!current) return null;
        const deltaX = clientX - current.fromX;
        return { ...current, deltaX, moved: current.moved || Math.abs(deltaX) >= DRAG_THRESHOLD };
      });
    },
    onPointerUp() {
      if (gesture?.moved) onDrop(gesture);
      setGesture(null);
    },
    onPointerCancel: () => setGesture(null),
  });

  return { active: gesture?.moved ? (gesture as Drag) : null, handlers };
}
