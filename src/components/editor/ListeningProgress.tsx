"use client";

import { Button } from "@/components/shared/Button";
import type { TranscriptView } from "@/features/speech/schema";
import { Progress } from "./Progress";

export function ListeningProgress({
  name,
  transcript,
  onCancel,
}: {
  name: string;
  transcript: TranscriptView;
  onCancel: () => void;
}) {
  const waiting = transcript.status === "pending";
  return (
    <div>
      <p className="text-ink-soft break-words" role="status">
        {waiting ? `Waiting to listen to ${name}` : `Listening to ${name}`}
      </p>
      <Progress
        label={`Listening to ${name}`}
        value={transcript.progress > 0 ? transcript.progress : null}
      />
      <Button className="mt-3 w-full" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
