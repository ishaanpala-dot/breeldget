import { NextResponse } from "next/server";
import { startExportInputSchema } from "@/features/rendering/schema";
import { getExportService } from "@/server/container";
import { AppError } from "@/server/errors";
import { respond } from "@/server/http";
import { getRefusalReason } from "@/server/requestGuard";

/** Room for several hundred caption pictures. They are held in memory until rendered. */
const MAX_BYTES = 200 * 1024 ** 2;

/** Takes a form: `options` as JSON, and one PNG per caption, named by the caption's ID. */
export function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  return respond(async () => {
    // This route skips `proxy.ts` (see there), so it must check the request itself.
    const reason = getRefusalReason(request);
    if (reason) {
      return NextResponse.json({ error: { code: "forbidden", message: reason } }, { status: 403 });
    }
    const length = Number(request.headers.get("content-length") ?? NaN);
    if (!(length <= MAX_BYTES)) {
      throw new AppError("too_large", "This edit has too many captions to export at once.");
    }
    const { projectId } = await params;
    const form = await request.formData().catch((error: unknown) => {
      throw new AppError("invalid_input", "The export request wasn’t readable.", { cause: error });
    });
    const captions = new Map<string, Uint8Array>();
    let options: unknown;
    for (const [name, value] of form) {
      if (typeof value !== "string") captions.set(name, new Uint8Array(await value.arrayBuffer()));
      else if (name === "options") options = parseJson(value);
    }
    const input = startExportInputSchema.safeParse(options);
    if (!input.success) throw new AppError("invalid_input", "The export options weren’t valid.");
    const job = (await getExportService()).start(projectId, input.data, captions);
    return NextResponse.json({ export: job }, { status: 202 });
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
