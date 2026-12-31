import { z } from "zod";
import { type AssetRole, type AssetView, assetViewSchema } from "@/features/media/schema";
import { getErrorMessage, request, UNREACHABLE } from "./request";

const base = (projectId: string) => `/api/projects/${projectId}/assets`;
const assetBodySchema = z.object({ asset: assetViewSchema });

export async function listAssets(projectId: string): Promise<AssetView[]> {
  const schema = z.object({ assets: z.array(assetViewSchema) });
  return (await request("GET", base(projectId), schema)).assets;
}

export async function retryAsset(projectId: string, id: string): Promise<AssetView> {
  return (await request("POST", `${base(projectId)}/${id}/retry`, assetBodySchema)).asset;
}

export async function deleteAsset(projectId: string, id: string): Promise<void> {
  await request("DELETE", `${base(projectId)}/${id}`, z.object({ deleted: z.literal(true) }));
}

export const assetFileUrl = (
  asset: Pick<AssetView, "id" | "projectId">,
  variant: "thumbnail" | "proxy",
) => `${base(asset.projectId)}/${asset.id}/file/${variant}`;

/** Uses XMLHttpRequest because fetch can't report how much of an upload has been sent. */
export function uploadAsset(
  projectId: string,
  file: File,
  role: AssetRole,
  options: { signal: AbortSignal; onProgress: (sent: number) => void },
): Promise<AssetView> {
  return new Promise((resolve, reject) => {
    const query = new URLSearchParams({ role, name: file.name });
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base(projectId)}/upload?${query}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => options.onProgress(event.loaded / (event.total || 1));
    xhr.onload = () => {
      const parsed = assetBodySchema.safeParse(xhr.response);
      if (xhr.status === 201 && parsed.success) resolve(parsed.data.asset);
      else reject(new Error(getErrorMessage(xhr.response)));
    };
    xhr.onerror = () => reject(new Error(UNREACHABLE));
    xhr.onabort = () => reject(new Error("Cancelled"));
    options.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}
