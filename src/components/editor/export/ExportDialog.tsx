"use client";

import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, buttonClass } from "@/components/shared/Button";
import { Dialog } from "@/components/shared/Dialog";
import { useSubmit } from "@/components/shared/useSubmit";
import { formatBytes, formatDuration } from "@/features/media/format";
import { describeCanvas } from "@/features/projects/format";
import type { Project } from "@/features/projects/schema";
import {
  isExporting,
  type Quality,
  type RenderJobView,
  type StartExportInput,
} from "@/features/rendering/schema";
import { getTrack } from "@/features/timeline/operations";
import type { Timeline } from "@/features/timeline/schema";
import { exportFileUrl } from "@/lib/api/exportsClient";
import { useEditor, useEditorStore } from "@/stores/editorStore";
import { Progress } from "../Progress";
import type { SaveState } from "../useSaveQueue";
import type { Exports } from "./useExports";

const QUALITY_LABELS: Record<Quality, [string, string]> = {
  high: ["High quality", "Best for posting"],
  small: ["Smaller file", "Easier to send, with less detail"],
};

/** Things switched off in the editor that would be a surprise in the finished video. */
function getWarnings(timeline: Timeline): string[] {
  const off = (type: "video" | "captions" | "audio") => {
    const { muted, clips } = getTrack(timeline, type);
    return muted && clips.length > 0;
  };
  return [
    off("captions") && "Captions are hidden, so they won’t be in the video.",
    off("video") && "The video track is muted, so its sound won’t be heard.",
    off("audio") && "The audio track is muted, so it won’t be heard.",
  ].filter((warning) => warning !== false);
}

export function ExportDialog({
  project,
  exports: { exports, active, start, remove },
  saveState,
  getSaved,
  onClose,
}: {
  project: Project;
  exports: Exports;
  saveState: SaveState;
  /** Which saved edit is on screen. */
  getSaved: () => Omit<StartExportInput, "quality">;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const timeline = useEditor((state) => state.timeline);
  const [quality, setQuality] = useState<Quality>("high");
  const { busy, error, submit, reset } = useSubmit();
  const { width, height, frameRate } = project.settings;
  const empty = timeline.durationMs === 0;
  const finished = exports.filter((job) => !isExporting(job));

  const run = () =>
    submit(async () => {
      const current = { ...store.getState().timeline, width, height, frameRate };
      await start(current, { ...getSaved(), quality });
      reset();
    });

  return (
    <Dialog title="Export" onClose={onClose}>
      {active ? (
        <section aria-label="Export in progress">
          <p role="status">
            {active.status === "queued"
              ? "Waiting for other work on this computer to finish"
              : `Exporting, ${Math.floor(active.progress * 100)}%`}
          </p>
          <Progress label="Export" value={active.progress > 0 ? active.progress : null} />
          <p className="text-ink-soft mt-3">
            You can close this and keep editing. Changes you make now won’t be in this video.
          </p>
          <Button
            className="mt-3"
            disabled={busy}
            onClick={() =>
              submit(async () => {
                await remove(active.id);
                reset();
              })
            }
          >
            {busy ? "Cancelling…" : "Cancel export"}
          </Button>
        </section>
      ) : (
        <section aria-label="New export">
          <p className="text-ink-soft">
            {empty
              ? "Add footage to the timeline before exporting."
              : `MP4, ${describeCanvas(project.settings)}, ${frameRate} fps, ${formatDuration(timeline.durationMs)} long.`}
          </p>
          <fieldset className="mt-4 grid gap-2" disabled={busy}>
            <legend className="sr-only">Quality</legend>
            {(Object.keys(QUALITY_LABELS) as Quality[]).map((value) => (
              <label key={value} className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="quality"
                  className="accent-accent"
                  checked={quality === value}
                  onChange={() => setQuality(value)}
                />
                <span>
                  {QUALITY_LABELS[value][0]}
                  <span className="text-ink-faint">. {QUALITY_LABELS[value][1]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {getWarnings(timeline).map((warning) => (
            <p key={warning} className="text-accent mt-3">
              {warning}
            </p>
          ))}
          {saveState.status === "error" && (
            <p className="text-danger mt-3">Your latest changes aren’t saved, so export is off.</p>
          )}
          <Button
            variant="primary"
            className="mt-4 w-full"
            disabled={empty || busy || saveState.status !== "saved"}
            onClick={run}
          >
            {busy ? "Starting…" : "Export video"}
          </Button>
        </section>
      )}
      {error && (
        <p role="alert" className="text-danger mt-3">
          {error}
        </p>
      )}
      {finished.length > 0 && (
        <section aria-label="Earlier exports" className="border-line mt-5 border-t pt-4">
          <h3 className="font-semibold">Exports</h3>
          <ul className="mt-3 grid gap-4">
            {finished.map((job, index) => (
              <ExportItem
                key={job.id}
                job={job}
                project={project}
                showVideo={index === 0}
                onRemove={() => remove(job.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

function ExportItem({
  job,
  project,
  showVideo,
  onRemove,
}: {
  job: RenderJobView;
  project: Project;
  showVideo: boolean;
  onRemove: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit();
  const url = exportFileUrl(project.id, job.id);
  const date = new Date(job.createdAt);
  const when = date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const failed = job.status === "failed";
  return (
    <li>
      <p>{when}</p>
      {failed ? (
        <p className="text-danger mt-1">{job.error}</p>
      ) : (
        <p className="text-ink-soft">
          {formatDuration(job.durationMs)}, {job.width} × {job.height}, {job.frameRate} fps,{" "}
          {formatBytes(job.sizeBytes ?? 0)}
        </p>
      )}
      {showVideo && !failed && (
        <video
          src={url}
          controls
          playsInline
          preload="metadata"
          aria-label="Finished video"
          className="border-line mx-auto mt-3 max-h-80 max-w-full border bg-black"
        />
      )}
      {asking ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span>Delete this video for good?</span>
          <Button variant="danger" disabled={busy} onClick={() => submit(onRemove)}>
            {busy ? "Deleting…" : "Delete"}
          </Button>
          <Button autoFocus disabled={busy} onClick={() => setAsking(false)}>
            Keep
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          {!failed && (
            <a
              href={url}
              download={`${project.name}.mp4`}
              className={buttonClass(showVideo ? "primary" : "secondary")}
            >
              <Download size={14} aria-hidden /> Download
            </a>
          )}
          <Button disabled={busy} onClick={() => (failed ? submit(onRemove) : setAsking(true))}>
            <Trash2 size={14} aria-hidden /> {failed ? "Dismiss" : "Delete"}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger mt-2">
          {error}
        </p>
      )}
    </li>
  );
}
