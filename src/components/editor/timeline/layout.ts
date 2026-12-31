export const HEADER_WIDTH = 124;
/** Room after the last clip, so there is somewhere to drop the next one. */
export const TAIL_WIDTH = 240;
export const SNAP_PIXELS = 8;
/** Footage and audio are told apart by type, because only the type is known mid-drag. */
export const ASSET_DRAG_TYPE = "application/x-breeldget-asset";
export const AUDIO_DRAG_TYPE = "application/x-breeldget-audio";

export const toPixels = (ms: number, zoom: number) => (ms / 1000) * zoom;
export const toMs = (pixels: number, zoom: number) => (pixels / zoom) * 1000;

const STEPS_SECONDS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
const MIN_LABEL_PIXELS = 56;

/** The gap between ruler labels that keeps them readable at this zoom. */
export function getRulerStepMs(zoom: number): number {
  const seconds = STEPS_SECONDS.find((step) => step * zoom >= MIN_LABEL_PIXELS);
  return (seconds ?? STEPS_SECONDS.at(-1)!) * 1000;
}
