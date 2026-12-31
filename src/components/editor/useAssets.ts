"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssetRole, AssetView } from "@/features/media/schema";
import { formatBytes } from "@/features/media/format";
import { deleteAsset, listAssets, retryAsset, uploadAsset } from "@/lib/api/assetsClient";

export type Upload = {
  id: string;
  name: string;
  role: AssetRole;
  /** `checking` starts once everything is sent and Breeldget is inspecting the file. */
  status: "waiting" | "sending" | "checking" | "failed";
  progress: number;
  error: string | null;
};

const POLL_MS = 1000;
const isUnfinished = (asset: AssetView) =>
  asset.status === "pending" || asset.status === "processing";

/** The project's media: importing it, following its processing, and removing it. */
export function useAssets(projectId: string, initial: AssetView[], maxUploadBytes: number) {
  const router = useRouter();
  const [assets, setAssets] = useState(initial);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const queue = useRef<{ id: string; file: File; role: AssetRole; controller: AbortController }[]>(
    [],
  );
  const controllers = useRef(new Map<string, AbortController>());
  const sending = useRef(false);

  const patchUpload = useCallback((id: string, change: Partial<Upload>) => {
    setUploads((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }, []);
  const dropUpload = useCallback((id: string) => {
    controllers.current.delete(id);
    setUploads((all) => all.filter((item) => item.id !== id));
  }, []);
  const replaceAsset = useCallback((next: AssetView) => {
    setAssets((all) => all.map((asset) => (asset.id === next.id ? next : asset)));
  }, []);

  const sendNext = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    // One at a time: sending several large files together is slower on a single disk.
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { id, file, role, controller } = next;
      if (controller.signal.aborted) continue;
      patchUpload(id, { status: "sending" });
      try {
        const asset = await uploadAsset(projectId, file, role, {
          signal: controller.signal,
          onProgress: (progress) =>
            patchUpload(id, { progress, status: progress >= 1 ? "checking" : "sending" }),
        });
        setAssets((all) => [...all.filter((item) => item.id !== asset.id), asset]);
        dropUpload(id);
      } catch (error) {
        if (!controller.signal.aborted) {
          patchUpload(id, { status: "failed", error: (error as Error).message });
        }
      }
    }
    sending.current = false;
  }, [projectId, patchUpload, dropUpload]);

  const importFiles = useCallback(
    (files: Iterable<File>, role: AssetRole) => {
      const added = [...files].map((file): Upload => {
        const id = crypto.randomUUID();
        const tooLarge = file.size > maxUploadBytes;
        if (!tooLarge) {
          const controller = new AbortController();
          controllers.current.set(id, controller);
          queue.current.push({ id, file, role, controller });
        }
        return {
          id,
          name: file.name,
          role,
          progress: 0,
          status: tooLarge ? "failed" : "waiting",
          error: tooLarge ? `This file is over the ${formatBytes(maxUploadBytes)} limit.` : null,
        };
      });
      setUploads((all) => [...all, ...added]);
      void sendNext();
    },
    [maxUploadBytes, sendNext],
  );

  /** Cancels an import, or clears a failed one from the list. */
  const dismissUpload = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      dropUpload(id);
    },
    [dropUpload],
  );

  const retry = useCallback(
    async (id: string) => replaceAsset(await retryAsset(projectId, id)),
    [projectId, replaceAsset],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteAsset(projectId, id);
      setAssets((all) => all.filter((asset) => asset.id !== id));
    },
    [projectId],
  );

  const processing = assets.some(isUnfinished);
  useEffect(() => {
    if (!processing) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const latest = new Map((await listAssets(projectId)).map((asset) => [asset.id, asset]));
        // Update what is on screen only, so a slow reply can't undo a newer import or removal.
        if (active) setAssets((all) => all.map((asset) => latest.get(asset.id) ?? asset));
      } catch {
        // Breeldget may be restarting. Keep asking.
      }
      if (active) timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [processing, projectId]);

  const importing = uploads.some((upload) => upload.status !== "failed");
  useEffect(() => {
    if (!importing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [importing]);

  useEffect(() => {
    const all = controllers.current;
    return () => all.forEach((controller) => controller.abort());
  }, []);

  // Coming back to this page can reuse the browser's stored copy, so keep that copy current.
  const contents = assets.map((asset) => `${asset.id} ${asset.status}`).join();
  const lastContents = useRef(contents);
  useEffect(() => {
    if (lastContents.current === contents) return;
    lastContents.current = contents;
    router.refresh();
  }, [contents, router]);

  return { assets, uploads, importFiles, dismissUpload, retry, remove };
}
