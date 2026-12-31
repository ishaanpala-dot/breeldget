import "server-only";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { AppError } from "./errors";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
};

export type ByteRange = { start: number; end: number };

/** Reads a Range header. Both ends are inclusive, as HTTP defines them. */
export function parseRange(header: string | null, size: number): ByteRange | "invalid" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  // No range, or a form we don't serve (such as several ranges): send the whole file.
  if (!match || (!match[1] && !match[2])) return null;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start > end || start >= size ? "invalid" : { start, end };
}

/** Streams a file from disk. Ranges are what let a video player jump to any point. */
export async function serveFile(request: Request, filePath: string): Promise<Response> {
  const stats = await fsp.stat(filePath).catch(() => null);
  if (!stats?.isFile())
    throw new AppError("not_found", "This file is missing from the data folder.");

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": TYPES[path.extname(filePath)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    // Finished files never change; a new import always gets a new ID.
    "Cache-Control": "private, max-age=3600",
  });
  const range = parseRange(request.headers.get("range"), stats.size);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${stats.size}`);
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = range ?? { start: 0, end: stats.size - 1 };
  headers.set("Content-Length", String(end - start + 1));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${stats.size}`);

  const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
  return new Response(stream as ReadableStream<Uint8Array>, { status: range ? 206 : 200, headers });
}
