"use client";

import { AudioLines, Plus, Upload as UploadIcon, X } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { formatDuration, KIND_LABELS } from "@/features/media/format";
import type { Asset, AssetRole, AssetView } from "@/features/media/schema";
import { assetFileUrl } from "@/lib/api/assetsClient";
import { ASSET_DRAG_TYPE, AUDIO_DRAG_TYPE } from "./timeline/layout";
import type { Upload, useAssets } from "./useAssets";

function Progress({ label, value }: { label: string; value: number | null }) {
  return (
    <progress
      aria-label={label}
      value={value ?? undefined}
      max={1}
      className="accent-accent mt-1 block h-1 w-full"
    />
  );
}

const UPLOAD_STATUS: Record<Upload["status"], string> = {
  waiting: "Waiting",
  sending: "Importing",
  checking: "Checking the file",
  failed: "Not imported",
};

function UploadRow({ upload, onDismiss }: { upload: Upload; onDismiss: () => void }) {
  const failed = upload.status === "failed";
  return (
    <li className="border-line border-b py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate" title={upload.name}>
            {upload.name}
          </p>
          <p
            className={failed ? "text-danger" : "text-ink-faint"}
            role={failed ? "alert" : undefined}
          >
            {UPLOAD_STATUS[upload.status]}
            {upload.status === "sending" && ` ${Math.floor(upload.progress * 100)}%`}
            {upload.error && `. ${upload.error}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={failed ? `Dismiss ${upload.name}` : `Cancel importing ${upload.name}`}
          className="text-ink-soft hover:bg-hover hover:text-ink grid size-6 shrink-0 place-items-center rounded"
        >
          <X size={14} aria-hidden />
        </button>
      </div>
      {!failed && (
        <Progress
          label={`Importing ${upload.name}`}
          value={upload.status === "checking" ? null : upload.progress}
        />
      )}
    </li>
  );
}

function AssetRow({
  asset,
  selected,
  onSelect,
  onAdd,
}: {
  asset: AssetView;
  selected: boolean;
  onSelect: () => void;
  onAdd: () => void;
}) {
  const busy = asset.status === "pending" || asset.status === "processing";
  const canAdd = asset.status === "ready" && asset.kind !== "reference-video";
  return (
    <li className="relative">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        draggable={canAdd}
        onDragStart={(event) => {
          const type = asset.kind === "audio" ? AUDIO_DRAG_TYPE : ASSET_DRAG_TYPE;
          event.dataTransfer.setData(type, asset.id);
          event.dataTransfer.effectAllowed = "copy";
        }}
        className={`${canAdd ? "pr-10" : ""} flex w-full items-center gap-3 rounded p-1.5 text-left ${selected ? "bg-hover" : "hover:bg-raised"}`}
      >
        <span className="border-line text-ink-faint grid size-14 shrink-0 place-items-center overflow-hidden rounded border bg-black">
          {asset.thumbnailPath ? (
            // eslint-disable-next-line @next/next/no-img-element -- already the right size, and local
            <img
              src={assetFileUrl(asset, "thumbnail")}
              alt=""
              loading="lazy"
              draggable={false}
              className="size-full object-contain"
            />
          ) : (
            <AudioLines size={20} aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate" title={asset.originalName}>
            {asset.originalName}
          </span>
          <span className="text-ink-faint block">
            {KIND_LABELS[asset.kind]}
            {asset.durationMs !== null && `, ${formatDuration(asset.durationMs)}`}
          </span>
          {asset.status === "failed" && <span className="text-danger block">Preview failed</span>}
          {busy && (
            <>
              <span className="text-ink-faint block">Preparing preview</span>
              <Progress
                label={`Preparing ${asset.originalName}`}
                value={asset.status === "pending" ? null : asset.progress}
              />
            </>
          )}
        </span>
      </button>
      {canAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Add ${asset.originalName} to timeline`}
          title="Add to the end of its track"
          className="text-ink-soft hover:bg-line-strong hover:text-ink absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded"
        >
          <Plus size={16} aria-hidden />
        </button>
      )}
    </li>
  );
}

export function MediaSection({
  title,
  role,
  kinds,
  accept,
  empty,
  media,
  selectedId,
  onSelect,
  onAdd,
}: {
  title: string;
  role: AssetRole;
  kinds: Asset["kind"][];
  accept: string;
  empty: string;
  media: ReturnType<typeof useAssets>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const assets = media.assets.filter((asset) => kinds.includes(asset.kind));
  const uploads = media.uploads.filter((upload) => upload.role === role);

  const drag = (over: boolean) => (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(over);
  };

  return (
    <div
      onDragOver={drag(true)}
      onDragLeave={drag(false)}
      onDrop={(event) => {
        drag(false)(event);
        media.importFiles(event.dataTransfer.files, role);
      }}
      className={`-m-2 min-h-72 rounded p-2 ${dragging ? "outline-accent outline-2 outline-dashed" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <Button onClick={() => input.current?.click()}>
          <UploadIcon size={14} aria-hidden />
          Import
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={accept}
        aria-label={`Import files into ${title}`}
        onChange={(event) => {
          media.importFiles(event.target.files ?? [], role);
          // Lets the same file be chosen again.
          event.target.value = "";
        }}
      />
      {uploads.length > 0 && (
        <ul aria-label="Imports in progress" className="mt-3">
          {uploads.map((upload) => (
            <UploadRow
              key={upload.id}
              upload={upload}
              onDismiss={() => media.dismissUpload(upload.id)}
            />
          ))}
        </ul>
      )}
      {assets.length > 0 ? (
        <ul aria-label={title} className="-mx-1.5 mt-3 grid gap-1">
          {assets.map((asset) => (
            <AssetRow
              key={asset.id}
              asset={asset}
              selected={asset.id === selectedId}
              onSelect={() => onSelect(asset.id)}
              onAdd={() => onAdd(asset.id)}
            />
          ))}
        </ul>
      ) : (
        uploads.length === 0 && (
          <p className="text-ink-soft mt-4">{empty} You can also drop files here.</p>
        )
      )}
    </div>
  );
}
