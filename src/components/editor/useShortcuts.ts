"use client";

import { useEffect, useRef } from "react";

const TYPING =
  "input:not([type='checkbox']):not([type='range']), textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']";
/** Controls that already do something with these keys when focused. */
const OWN_KEYS: Record<string, string> = {
  " ": "button:not([data-space-plays]), a, input, audio, video",
  arrowleft: "[role='tab'], input, audio, video",
  arrowright: "[role='tab'], input, audio, video",
  home: "[role='tab'], input, audio, video",
  end: "[role='tab'], input, audio, video",
};

/** Names a key press, such as "s", "mod+z" or "mod+shift+z". Mod is Ctrl, or Cmd on a Mac. */
function describe(event: KeyboardEvent): string {
  const mod = event.ctrlKey || event.metaKey ? "mod+" : "";
  const shift = mod && event.shiftKey ? "shift+" : "";
  return `${mod}${shift}${event.key.toLowerCase()}`;
}

/** Runs a handler for a key press, except while the user is typing. */
export function useShortcuts(handlers: Record<string, () => void>) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.defaultPrevented) return;
      const key = describe(event);
      const handler = Object.hasOwn(latest.current, key) ? latest.current[key] : undefined;
      if (!handler) return;
      if (event.target instanceof Element) {
        const own = OWN_KEYS[key];
        if (event.target.closest(TYPING) || (own && event.target.closest(own))) return;
      }
      event.preventDefault();
      // Holding a key steps through frames, but shouldn't flick a toggle on and off.
      if (!event.repeat || key.startsWith("arrow")) handler();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
