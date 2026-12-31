"use client";

import { AudioLines } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { isFromSpeech } from "@/features/captions/fromSpeech";
import type { AssetView } from "@/features/media/schema";
import { getTrack } from "@/features/timeline/operations";
import { useEditor } from "@/stores/editorStore";
import { ListeningProgress } from "./ListeningProgress";
import { isListening, type Speech } from "./useSpeech";

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

export function SpeechCaptions({ assets, speech }: { assets: AssetView[]; speech: Speech }) {
  const timeline = useEditor((state) => state.timeline);
  const { clips: captions, locked } = getTrack(timeline, "captions");
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const { making, outcome, error } = speech;

  const used = new Set(
    (["video", "audio"] as const).flatMap((type) =>
      getTrack(timeline, type).clips.map((clip) => clip.assetId),
    ),
  );
  const sources = assets.filter(
    (asset) => used.has(asset.id) && asset.audioPresent && asset.status === "ready",
  );
  // An audio file is usually music, and nobody wants its lyrics by surprise.
  const isChosen = (asset: AssetView) => choices[asset.id] ?? asset.kind === "video";
  const chosen = sources.filter(isChosen).map((asset) => asset.id);
  const again = captions.some(isFromSpeech);
  const listening = speech.transcripts.find(isListening);
  const listeningTo = assets.find((asset) => asset.id === listening?.assetId);

  if (sources.length === 0) {
    return (
      <p className="text-ink-soft">
        To caption speech automatically, add footage with sound to the timeline.
      </p>
    );
  }
  return (
    <section aria-label="Captions from speech" className="grid gap-3">
      {making && listening && listeningTo ? (
        <ListeningProgress
          name={listeningTo.originalName}
          transcript={listening}
          onCancel={speech.cancel}
        />
      ) : (
        <>
          {(sources.length > 1 || sources[0]!.kind === "audio") && (
            <fieldset className="grid gap-1.5">
              <legend className="text-ink-soft mb-1.5">Listen for speech in</legend>
              {sources.map((asset) => (
                <label key={asset.id} className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    className="accent-accent shrink-0"
                    checked={isChosen(asset)}
                    onChange={(event) =>
                      setChoices((all) => ({ ...all, [asset.id]: event.target.checked }))
                    }
                  />
                  <span className="truncate" title={asset.originalName}>
                    {asset.originalName}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <Button
            variant={again ? "secondary" : "primary"}
            className="w-full"
            disabled={making || locked || chosen.length === 0}
            onClick={() => speech.makeCaptions(chosen)}
          >
            <AudioLines size={14} aria-hidden />
            {again ? "Make captions again" : "Make captions from speech"}
          </Button>
          {again && (
            <p className="text-ink-faint">
              This replaces captions made from speech, including your changes to them. Captions you
              added yourself stay.
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {outcome && !making && (
        <div role="status" className="border-line-strong rounded border p-2">
          <p>
            {outcome.added > 0
              ? `Added ${plural(outcome.added, "caption", "captions")}. Check them for mistakes.`
              : outcome.unsure > 0
                ? "No clear speech found."
                : "No speech found, or there was no room for its captions."}
          </p>
          {outcome.unsure > 0 && (
            <>
              <p className="text-ink-soft mt-1">
                {plural(outcome.unsure, "line wasn’t", "lines weren’t")} clear enough to trust, so{" "}
                {outcome.unsure === 1 ? "it was" : "they were"} left out.
              </p>
              <Button
                className="mt-2 w-full"
                disabled={locked}
                onClick={() => speech.makeCaptions(outcome.assetIds, true)}
              >
                Include unclear lines
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
