"use client";

import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { formatDuration } from "@/features/media/format";
import type { AssetView } from "@/features/media/schema";
import { isUnsure } from "@/features/speech/transcript";
import { ListeningProgress } from "../ListeningProgress";
import { isListening, type Speech } from "../useSpeech";

/** What was said in one file. */
export function TranscriptSection({ asset, speech }: { asset: AssetView; speech: Speech }) {
  const [error, setError] = useState<string | null>(null);
  const transcript = speech.transcripts.find((item) => item.assetId === asset.id);
  const listen = () => {
    setError(null);
    speech.listen([asset.id]).catch((problem: Error) => setError(problem.message));
  };
  const problem = error ?? (transcript?.status === "failed" ? transcript.error : null);
  return (
    <section aria-label="Transcript" className="mt-6">
      <h3 className="font-semibold">Transcript</h3>
      {transcript && isListening(transcript) ? (
        <div className="mt-2">
          <ListeningProgress
            name={asset.originalName}
            transcript={transcript}
            onCancel={speech.cancel}
          />
        </div>
      ) : transcript?.status === "ready" ? (
        transcript.segments.length > 0 ? (
          <ol className="mt-2 grid gap-2">
            {transcript.segments.map((segment) => (
              <li key={segment.id}>
                <span className="text-ink-faint font-mono text-xs">
                  {formatDuration(segment.startMs)}
                </span>{" "}
                <span className="break-words">{segment.text}</span>
                {isUnsure(segment) && <span className="text-accent"> (unclear)</span>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-ink-soft mt-2">No speech was heard in this file.</p>
        )
      ) : (
        <>
          {problem && (
            <p role="alert" className="text-danger mt-2">
              {problem}
            </p>
          )}
          <Button className="mt-2 w-full" onClick={listen}>
            {problem ? "Try again" : "Write down what’s said"}
          </Button>
          <p className="text-ink-faint mt-2">This happens on your computer. Nothing is uploaded.</p>
        </>
      )}
    </section>
  );
}
