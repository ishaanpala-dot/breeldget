"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { captionSpeech, isFromSpeech } from "@/features/captions/fromSpeech";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { TranscriptView } from "@/features/speech/schema";
import { isUnsure } from "@/features/speech/transcript";
import { getTrack } from "@/features/timeline/operations";
import type { Caption } from "@/features/timeline/schema";
import { cancelTranscript, listTranscripts, startTranscript } from "@/lib/api/transcriptsClient";
import type { EditorStore } from "@/stores/editorStore";

const POLL_MS = 700;
/** Long enough for Breeldget to be restarted. */
const MAX_FAILED_POLLS = 30;

export const isListening = ({ status }: Pick<TranscriptView, "status">) =>
  status === "pending" || status === "processing";

type Outcome = { added: number; unsure: number; assetIds: string[] };

/** Recognising speech in the project's files, and making captions from it. */
export function useSpeech(projectId: string, initial: TranscriptView[], store: EditorStore) {
  const router = useRouter();
  const [transcripts, setTranscripts] = useState(initial);
  const [making, setMaking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const following = useRef<Promise<void> | null>(null);
  const open = useRef(true);

  const show = useCallback((next: TranscriptView[]) => {
    latest.current = next;
    setTranscripts(next);
  }, []);

  /** Keeps the list up to date until nothing is being listened to. */
  const follow = useCallback(() => {
    async function poll() {
      let failures = 0;
      while (open.current && latest.current.some(isListening)) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        try {
          const next = await listTranscripts(projectId);
          failures = 0;
          if (open.current) show(next);
        } catch (problem) {
          if (++failures >= MAX_FAILED_POLLS) throw problem;
        }
      }
      // The browser may have kept an older copy of this page.
      if (open.current) router.refresh();
    }
    following.current ??= poll().finally(() => {
      following.current = null;
    });
    return following.current;
  }, [projectId, router, show]);

  useEffect(() => {
    open.current = true;
    // Work started on an earlier visit carries on without this page.
    if (latest.current.some(isListening)) follow().catch(() => {});
    return () => {
      open.current = false;
    };
  }, [follow]);

  /** Recognises the speech in some files, if that isn't done already. */
  const listen = useCallback(
    async (assetIds: string[]) => {
      for (const assetId of assetIds) {
        const started = await startTranscript(projectId, assetId);
        show([...latest.current.filter((item) => item.assetId !== assetId), started]);
      }
      // More than once if an earlier round of polling was just ending.
      const unfinished = () =>
        latest.current.some((item) => assetIds.includes(item.assetId) && isListening(item));
      while (open.current && unfinished()) await follow();
    },
    [projectId, follow, show],
  );

  const makeCaptions = useCallback(
    async (assetIds: string[], includeUnsure = false) => {
      setMaking(true);
      setOutcome(null);
      setError(null);
      try {
        await listen(assetIds);
        if (!open.current) return;
        const heard = latest.current.filter((item) => assetIds.includes(item.assetId));
        const failed = heard.find((item) => item.status === "failed");
        if (failed) throw new Error(failed.error ?? "Speech recognition failed.");
        // Cancelling removes the transcript.
        if (heard.length < assetIds.length) return;
        const { timeline, edit } = store.getState();
        if (getTrack(timeline, "captions").locked) {
          throw new Error("The captions are locked. Unlock them, then try again.");
        }
        const options = {
          includeUnsure,
          defaultStyle: DEFAULT_CAPTION_STYLE,
          newId: () => crypto.randomUUID(),
        };
        const made = captionSpeech(timeline, heard, options);
        const replaces = getTrack(timeline, "captions").clips.some(isFromSpeech);
        if (made.added > 0 || replaces) edit(() => made.timeline, { track: "captions" });
        setOutcome({ added: made.added, unsure: made.unsure, assetIds });
      } catch (problem) {
        if (open.current) setError((problem as Error).message);
      } finally {
        if (open.current) setMaking(false);
      }
    },
    [listen, store],
  );

  const cancel = useCallback(async () => {
    const unfinished = latest.current.filter(isListening);
    await Promise.all(unfinished.map((item) => cancelTranscript(projectId, item.assetId))).catch(
      (problem: Error) => setError(problem.message),
    );
  }, [projectId]);

  const unsureText = useMemo(() => {
    const unsure = transcripts.flatMap((item) => item.segments).filter(isUnsure);
    return new Map(unsure.map((segment) => [segment.id, segment.text]));
  }, [transcripts]);
  /** Whether a caption still shows words that may have been misheard. */
  const needsChecking = (caption: Caption) =>
    caption.sourceTranscriptSegmentIds.some((id) => unsureText.get(id)?.includes(caption.text));

  return { transcripts, making, outcome, error, listen, makeCaptions, cancel, needsChecking };
}

export type Speech = ReturnType<typeof useSpeech>;
