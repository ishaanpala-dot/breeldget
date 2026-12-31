import type { Caption } from "@/features/timeline/schema";

/**
 * How captions look and where they sit. The preview and the final video must both read
 * these, so that what you see is what gets exported.
 *
 * Sizes are fractions of the canvas's shorter side, so they suit any shape.
 */
export type CaptionPreset = {
  id: string;
  label: string;
  fontFamily: string;
  fontWeight: number;
  size: number;
  uppercase: boolean;
  colour: string;
  outline: { colour: string; width: number } | null;
  background: string | null;
};

const CLASSIC: CaptionPreset = {
  id: "classic",
  label: "Classic: white with an outline",
  fontFamily: "Arial",
  fontWeight: 700,
  size: 0.066,
  uppercase: false,
  colour: "#ffffff",
  outline: { colour: "#000000", width: 0.007 },
  background: null,
};

export const CAPTION_PRESETS: CaptionPreset[] = [
  CLASSIC,
  {
    ...CLASSIC,
    id: "punchy",
    label: "Punchy: large yellow capitals",
    fontFamily: "Arial Black",
    fontWeight: 900,
    size: 0.084,
    uppercase: true,
    colour: "#ffe14d",
    outline: { colour: "#000000", width: 0.01 },
  },
  {
    ...CLASSIC,
    id: "boxed",
    label: "Boxed: white on black",
    size: 0.058,
    outline: null,
    background: "#000000",
  },
  {
    ...CLASSIC,
    id: "minimal",
    label: "Minimal: small and light",
    fontWeight: 400,
    size: 0.048,
    outline: { colour: "#000000", width: 0.003 },
  },
];

export const DEFAULT_CAPTION_STYLE: Caption["style"] = {
  presetId: CLASSIC.id,
  position: "bottom",
};

export const CAPTION_POSITIONS = [
  { value: "top", label: "Top" },
  { value: "centre", label: "Middle" },
  { value: "bottom", label: "Bottom" },
] as const;

export const getCaptionPreset = (id: string): CaptionPreset =>
  CAPTION_PRESETS.find((preset) => preset.id === id) ?? CLASSIC;

/** Rough share of the frame that Reels-style apps cover with their own buttons and text. */
export const SAFE_AREA = { top: 0.14, right: 0.12, bottom: 0.2, left: 0.06 };

/** Captions are centred, so both sides keep the larger of the two safe margins. */
export const CAPTION_SIDE_MARGIN = Math.max(SAFE_AREA.left, SAFE_AREA.right);
