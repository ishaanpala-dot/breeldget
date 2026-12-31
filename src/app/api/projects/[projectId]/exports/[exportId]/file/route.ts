import { getExportService } from "@/server/container";
import { serveFile } from "@/server/fileResponse";
import { respond } from "@/server/http";

type Context = { params: Promise<{ projectId: string; exportId: string }> };

export function GET(request: Request, { params }: Context) {
  return respond(async () => {
    const { projectId, exportId } = await params;
    return serveFile(request, (await getExportService()).getFile(projectId, exportId));
  });
}
