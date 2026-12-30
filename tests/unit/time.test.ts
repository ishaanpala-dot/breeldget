import { describe, expect, it } from "vitest";
import { findOverlap, frameToMs, msToFrame, rangesOverlap } from "@/lib/time";

describe("frame conversion", () => {
  it("converts whole seconds exactly", () => {
    expect(msToFrame(1000, 30)).toBe(30);
    expect(frameToMs(30, 30)).toBe(1000);
  });

  it.each([24, 25, 30, 60])("gets every frame back at %i fps", (frameRate) => {
    for (let frame = 0; frame < frameRate * 90; frame++) {
      const ms = frameToMs(frame, frameRate);
      expect(Number.isInteger(ms)).toBe(true);
      expect(msToFrame(ms, frameRate)).toBe(frame);
    }
  });
});

describe("half-open ranges", () => {
  it("treats touching ranges as separate", () => {
    expect(rangesOverlap({ startMs: 0, endMs: 100 }, { startMs: 100, endMs: 200 })).toBe(false);
    expect(rangesOverlap({ startMs: 0, endMs: 101 }, { startMs: 100, endMs: 200 })).toBe(true);
  });

  it("finds an overlap whatever the order", () => {
    const a = { startMs: 500, endMs: 900 };
    const b = { startMs: 0, endMs: 501 };
    expect(findOverlap([a, b])).toEqual([b, a]);
    expect(findOverlap([a, { startMs: 0, endMs: 500 }])).toBeNull();
    expect(findOverlap([])).toBeNull();
  });
});
