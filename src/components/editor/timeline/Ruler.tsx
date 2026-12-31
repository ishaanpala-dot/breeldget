"use client";

import { memo } from "react";
import { getRulerStepMs, toPixels } from "./layout";

const label = (ms: number) => {
  const seconds = ms / 1000;
  const rest = Number((seconds % 60).toFixed(1));
  return `${Math.floor(seconds / 60)}:${rest < 10 ? "0" : ""}${rest}`;
};

export const Ruler = memo(function Ruler({ lengthMs, zoom }: { lengthMs: number; zoom: number }) {
  const step = getRulerStepMs(zoom);
  const marks = Array.from({ length: Math.ceil(lengthMs / step) }, (_, index) => index * step);
  return marks.map((ms) => (
    <span
      key={ms}
      className="border-line-strong pointer-events-none absolute inset-y-0 border-l pl-1 leading-6"
      style={{ left: toPixels(ms, zoom) }}
    >
      {label(ms)}
    </span>
  ));
});
