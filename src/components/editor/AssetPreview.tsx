"use client";

import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { KIND_LABELS } from "@/features/media/format";
import type { AssetView } from "@/features/media/schema";
import { assetFileUrl } from "@/lib/api/assetsClient";

/** Plays one imported file on its own, separately from the edit. */
export function AssetPreview({ asset, onClose }: { asset: AssetView; onClose: () => void }) {
  const [broken, setBroken] = useState(false);
  const url = assetFileUrl(asset, "proxy");
  const props = {
    src: url,
    "aria-label": asset.originalName,
    onError: () => setBroken(true),
  };

  function renderMedia() {
    if (broken) {
      return (
        <p role="alert" className="text-danger">
          This preview couldn’t be played. Remove the file and import it again.
        </p>
      );
    }
    if (asset.status === "failed") {
      return (
        <p className="text-danger max-w-sm text-center">
          {asset.error} Open the inspector to try again.
        </p>
      );
    }
    if (asset.status !== "ready") {
      return (
        <p role="status" className="text-ink-soft">
          Preparing preview…{" "}
          {asset.status === "processing" && `${Math.floor(asset.progress * 100)}%`}
        </p>
      );
    }
    if (asset.kind === "audio") return <audio controls className="w-full max-w-md" {...props} />;
    if (asset.kind === "image") {
      // eslint-disable-next-line @next/next/no-img-element -- a local file that is already resized
      return <img alt={asset.originalName} className="max-h-full max-w-full" {...props} />;
    }
    return <video controls playsInline className="max-h-full max-w-full bg-black" {...props} />;
  }

  return (
    <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="m-4 flex min-h-0 flex-1 items-center justify-center">{renderMedia()}</div>
      <div className="border-line flex min-h-10 items-center justify-between gap-4 border-t px-4 py-1">
        <p className="text-ink-faint min-w-0 truncate">
          {KIND_LABELS[asset.kind]}: <span className="text-ink-soft">{asset.originalName}</span>
        </p>
        <Button variant="ghost" onClick={onClose}>
          Back to edit
        </Button>
      </div>
    </section>
  );
}
