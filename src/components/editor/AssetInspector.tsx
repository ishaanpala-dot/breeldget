"use client";

import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { Dialog } from "@/components/shared/Dialog";
import { useSubmit } from "@/components/shared/useSubmit";
import { formatBytes, formatDuration, KIND_LABELS } from "@/features/media/format";
import type { AssetView } from "@/features/media/schema";
import { TranscriptSection } from "./inspector/TranscriptSection";
import type { Speech } from "./useSpeech";

function getDetails(asset: AssetView): [string, string][] {
  const { width, height, fps, durationMs, codec, metadata } = asset;
  const rows: [string, string | null][] = [
    ["Type", KIND_LABELS[asset.kind]],
    ["Length", durationMs === null ? null : formatDuration(durationMs)],
    ["Size", width && height ? `${width} × ${height}` : null],
    [
      "Frame rate",
      fps ? `${Number(fps.toFixed(2))} fps${metadata.variableFrameRate ? ", varies" : ""}` : null,
    ],
    [
      "Colour",
      asset.kind === "audio" || asset.kind === "image" ? null : metadata.hdr ? "HDR" : "Standard",
    ],
    ["Format", codec],
    ["Sound", asset.kind === "image" ? null : (metadata.audioCodec ?? "None")],
    ["File size", formatBytes(asset.sizeBytes)],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

export function AssetInspector({
  asset,
  uses,
  speech,
  onRetry,
  onDelete,
}: {
  asset: AssetView;
  /** How many clips on the timeline come from this file. */
  uses: number;
  speech: Speech;
  onRetry: () => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const removal = useSubmit();
  const retrying = useSubmit();

  return (
    <>
      <h2 className="font-semibold break-words">{asset.originalName}</h2>
      {asset.kind === "reference-video" && (
        <p className="text-ink-soft mt-1">Guides style only. Never placed on your timeline.</p>
      )}
      <dl className="mt-4 grid gap-2">
        {getDetails(asset).map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-faint">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      {asset.status === "failed" && (
        <div className="mt-4 grid gap-2">
          <p className="text-danger">{asset.error}</p>
          <Button
            disabled={retrying.busy}
            onClick={() => void retrying.submit(onRetry).finally(retrying.reset)}
          >
            Try again
          </Button>
          {retrying.error && (
            <p role="alert" className="text-danger">
              {retrying.error}
            </p>
          )}
        </div>
      )}
      {asset.status === "ready" && asset.audioPresent && asset.kind !== "reference-video" && (
        <TranscriptSection asset={asset} speech={speech} />
      )}
      <Button className="mt-6 w-full" disabled={uses > 0} onClick={() => setConfirming(true)}>
        Remove from project
      </Button>
      {uses > 0 && (
        <p className="text-ink-soft mt-2">
          Used {uses === 1 ? "once" : `${uses} times`} on the timeline. Delete{" "}
          {uses === 1 ? "that clip" : "those clips"} before removing it.
        </p>
      )}
      {confirming && (
        <Dialog
          title={`Remove “${asset.originalName}”?`}
          description="This deletes Breeldget’s copy. The file you imported it from isn’t touched."
          busy={removal.busy}
          onClose={() => setConfirming(false)}
        >
          {removal.error && (
            <p role="alert" className="text-danger mb-3">
              {removal.error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={removal.busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={removal.busy}
              onClick={() => void removal.submit(onDelete)}
            >
              {removal.busy ? "Removing…" : "Remove"}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
