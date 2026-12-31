"use client";

import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Caption } from "@/features/timeline/schema";
import { CaptionText } from "../preview/CaptionText";

/** Characters an SVG file isn't allowed to contain. */
const NOT_ALLOWED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

/** Draws a caption, exactly as the preview does, on a see-through PNG the size of the canvas. */
export async function drawCaption(
  caption: Caption,
  canvas: { width: number; height: number },
): Promise<Blob> {
  const { width, height } = canvas;
  const text = caption.text.toWellFormed().replace(NOT_ALLOWED, "");
  const host = document.createElement("div");
  Object.assign(host.style, {
    position: "relative",
    width: `${width}px`,
    height: `${height}px`,
    overflow: "hidden",
  });
  const root = createRoot(host);
  flushSync(() => root.render(<CaptionText caption={{ ...caption, text }} canvas={canvas} />));
  const markup = new XMLSerializer().serializeToString(host);
  root.unmount();

  const image = new Image();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  try {
    await image.decode();
    const surface = new OffscreenCanvas(width, height);
    surface.getContext("2d")!.drawImage(image, 0, 0);
    // Some browsers refuse to read back a picture made from page content.
    return await surface.convertToBlob({ type: "image/png" });
  } catch (error) {
    throw new Error("This browser can’t draw captions for export. Use Chrome, Edge or Firefox.", {
      cause: error,
    });
  }
}
