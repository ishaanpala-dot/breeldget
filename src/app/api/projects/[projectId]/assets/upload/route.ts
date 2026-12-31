import { NextResponse } from "next/server";
import { z } from "zod";
import { assetRoleSchema } from "@/features/media/schema";
import { getAssetService } from "@/server/container";
import { AppError } from "@/server/errors";
import { respond } from "@/server/http";
import { getRefusalReason } from "@/server/requestGuard";

const querySchema = z.object({
  role: assetRoleSchema,
  name: z.string().trim().min(1).max(255),
});

/** Takes the file itself as the request body, so it can go to disk without filling memory. */
export function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  return respond(async () => {
    // This route skips `proxy.ts` (see there), so it must check the request itself.
    const reason = getRefusalReason(request);
    if (reason) {
      return NextResponse.json({ error: { code: "forbidden", message: reason } }, { status: 403 });
    }
    const { projectId } = await params;
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success || !request.body) {
      throw new AppError("invalid_input", "The upload needs a file, its name and where it goes.");
    }
    const length = request.headers.get("content-length");
    const service = await getAssetService();
    try {
      const asset = await service.import({
        projectId,
        ...query.data,
        declaredBytes: length === null ? null : Number(length),
        body: request.body,
        signal: request.signal,
      });
      return NextResponse.json({ asset }, { status: 201 });
    } catch (error) {
      if (!request.signal.aborted) throw error;
      throw new AppError("conflict", "The import was cancelled.", { cause: error });
    }
  });
}
