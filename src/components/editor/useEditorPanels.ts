"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const WIDE = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export type PanelSide = "left" | "right";

/**
 * Wide windows show both side panels beside the preview. Narrow windows start with them
 * closed and show one at a time on top. Each layout remembers its own state.
 */
export function useEditorPanels() {
  const isWide = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
  const [wide, setWide] = useState({ left: true, right: true });
  const [narrow, setNarrow] = useState({ left: false, right: false });

  const setPanel = useCallback(
    (side: PanelSide, open: boolean) => {
      if (isWide) setWide((current) => ({ ...current, [side]: open }));
      else setNarrow({ left: false, right: false, [side]: open });
    },
    [isWide],
  );

  return { isWide, panels: isWide ? wide : narrow, setPanel };
}
