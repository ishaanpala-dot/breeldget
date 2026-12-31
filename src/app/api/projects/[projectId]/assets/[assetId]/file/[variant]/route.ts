import { getAssetService } from "@/server/container";
import { AppError } from "@/server/errors";
import { serveFile } from "@/server/fileResponse";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; assetId: string; variant: string }> };

export function GET(request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, assetId, variant } = await params;
    if (variant !== "thumbnail" && variant !== "proxy") {
      throw new AppError("not_found", "There is no such file.");
    }
    return serveFile(request, (await getAssetService()).getFile(projectId, assetId, variant));
  });
}
