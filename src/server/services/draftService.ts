import "server-only";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { assembleEdit } from "@/features/ai/assemble";
import { listMoments, type Moment } from "@/features/ai/moments";
import { MAX_MOMENTS } from "@/features/ai/request";
import { type DraftInput, type DraftView, type EditPlan, isDrafting } from "@/features/ai/schema";
import type { Asset } from "@/features/media/schema";
import type { Transcript } from "@/features/speech/schema";
import { isUnsure } from "@/features/speech/transcript";
import type { EditPlanner } from "@/lib/ai/ollama";
import type { MediaTools } from "@/lib/ffmpeg/mediaTools";
import type { AssetStorage } from "@/lib/filesystem/assetStorage";
import type { TimeRange } from "@/lib/time";
import { AppError } from "@/server/errors";
import type { JobQueue } from "@/server/jobs/jobQueue";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { EditService } from "./editService";
import type { ProjectService } from "./projectService";
import type { TranscriptService } from "./transcriptService";

const jobKey = (projectId: string) => `draft ${projectId}`;
const quote = (names: string[]) => names.map((name) => `“${name}”`).join(", ");

/** Things the user should know before posting, worked out from the edit itself. */
export function findWarnings(options: {
  footage: Asset[];
  transcripts: Transcript[];
  moments: Moment[];
  picks: EditPlan["picks"];
  durationMs: number;
  targetMs: number;
}): string[] {
  const { footage, transcripts, moments, picks, durationMs, targetMs } = options;
  const byNumber = new Map(moments.map((moment) => [moment.number, moment]));
  const used = picks.flatMap(({ moment }) => byNumber.get(moment) ?? []);
  const usedIds = new Set(used.map((moment) => moment.assetId));
  const videos = footage.filter((file) => file.kind === "video");
  const names = (files: Asset[]) => quote(files.map((file) => file.originalName));

  const judgedByEye = videos.filter((file) =>
    used.some((moment) => moment.assetId === file.id && moment.speech === null),
  );
  const unclear = footage.filter((file) =>
    transcripts.some((item) => item.assetId === file.id && item.segments.some(isUnsure)),
  );
  const unused = footage.filter((file) => !usedIds.has(file.id));
  const seconds = (ms: number) => Math.round(ms / 1000);
  return [
    Math.abs(durationMs - targetMs) > targetMs * 0.2 &&
      `The edit is ${seconds(durationMs)} seconds long. You asked for about ${seconds(targetMs)}.`,
    judgedByEye.length > 0 &&
      `Nobody speaks in ${names(judgedByEye)}, so the AI judged it from one picture per clip.`,
    unclear.length > 0 && `Some words in ${names(unclear)} were unclear, so they were left out.`,
    unused.length > 0 && `Nothing was used from ${names(unused)}.`,
  ].filter((warning) => warning !== false);
}

export function createDraftService({
  assets,
  edits,
  jobs,
  planner,
  projects,
  storage,
  tools,
  transcripts,
}: {
  assets: Pick<AssetRepository, "listByProject">;
  edits: Pick<EditService, "addFromAi">;
  jobs: JobQueue;
  planner: EditPlanner;
  projects: Pick<ProjectService, "get">;
  storage: Pick<AssetStorage, "resolve" | "withWorkFolder">;
  tools: Pick<MediaTools, "findSilences" | "makePicture">;
  transcripts: Pick<TranscriptService, "cancel" | "list" | "start">;
}) {
  // Not in the database: a draft takes a minute or two, and only its result is worth keeping.
  type Draft = Omit<DraftView, "progress"> & {
    /** How much of the looking is done, from 0 to 1. */
    looked: number;
    listeningTo: string[];
    /** Listening nobody had asked for before, so cancelling the draft ends it too. */
    startedListening: string[];
  };
  const drafts = new Map<string, Draft>();

  function toView(projectId: string, draft: Draft): DraftView {
    const { id, status, error, editId, listeningTo, looked } = draft;
    if (status === "looking") return { id, status, error, editId, progress: looked };
    const heard = transcripts.list(projectId).filter((item) => listeningTo.includes(item.assetId));
    const total = heard.reduce((sum, item) => sum + item.progress, 0);
    const progress = listeningTo.length > 0 ? total / listeningTo.length : 1;
    return { id, status, error, editId, progress: Math.min(1, progress) };
  }

  /** Has the AI look at every moment where nobody speaks. */
  async function look(
    moments: Moment[],
    footage: Asset[],
    signal: AbortSignal,
    onProgress: (progress: number) => void,
  ): Promise<Moment[]> {
    const silent = moments.filter((moment) => moment.speech === null);
    const seen = new Map<number, string>();
    await storage.withWorkFolder(async (folder) => {
      for (const [index, moment] of silent.entries()) {
        onProgress(index / silent.length);
        const file = footage.find(({ id }) => id === moment.assetId);
        if (!file?.proxyPath) continue;
        const output = path.join(folder, `${moment.number}.jpg`);
        const middleMs = Math.round((moment.startMs + moment.endMs) / 2);
        const atMs = file.kind === "image" ? null : middleMs;
        const input = storage.resolve(file.proxyPath);
        const picture = await tools.makePicture(input, output, atMs, signal);
        seen.set(moment.number, await planner.describe(picture, signal));
      }
    });
    return moments.map((moment) => ({ ...moment, picture: seen.get(moment.number) || null }));
  }

  async function makeEdit(
    draft: Draft,
    projectId: string,
    footage: Asset[],
    input: DraftInput,
    signal: AbortSignal,
  ): Promise<string> {
    const spoken = footage.filter((file) => file.kind === "video" && file.audioPresent);
    const known = transcripts.list(projectId);
    const heard = spoken.map((file): Transcript => {
      const transcript = known.find((item) => item.assetId === file.id);
      if (transcript?.status === "ready") return transcript;
      const reason = transcript?.error ?? "Listening was stopped.";
      throw new AppError("conflict", `Couldn’t listen to “${file.originalName}”. ${reason}`);
    });
    const pauses = new Map<string, TimeRange[]>();
    for (const file of spoken) {
      if (!file.proxyPath) continue;
      pauses.set(file.id, await tools.findSilences(storage.resolve(file.proxyPath), signal));
    }
    const found = listMoments(footage, heard, pauses);
    if (found.length === 0) {
      throw new AppError("invalid_input", "There is nothing to use in the footage you chose.");
    }
    if (found.length > MAX_MOMENTS) {
      throw new AppError(
        "too_large",
        "That’s too much footage for one AI edit. Choose fewer files, then try again.",
      );
    }
    let moments = found;
    if (found.some((moment) => moment.speech === null)) {
      draft.status = "looking";
      moments = await look(found, footage, signal, (progress) => (draft.looked = progress));
      draft.status = "choosing";
    }
    const { brief, targetMs } = input;
    const picks = await planner.choose({ brief, targetMs, moments, signal });
    signal.throwIfAborted();

    const { width, height, frameRate } = projects.get(projectId).settings;
    const { timeline, reasons } = assembleEdit({
      picks,
      moments,
      sources: footage,
      transcripts: heard,
      canvas: { width, height, frameRate },
      captions: input.captions,
      music: assets.listByProject(projectId).find((file) => file.id === input.musicId) ?? null,
      newId: randomUUID,
    });
    const { durationMs } = timeline;
    const facts = { footage, transcripts: heard, moments, picks, durationMs, targetMs };
    const ai = { model: planner.model, targetMs, reasons, warnings: findWarnings(facts) };
    return edits.addFromAi(projectId, { brief, timeline, ai }).id;
  }

  return {
    /** The latest AI edit being made in this project, or that just finished. */
    get(projectId: string): DraftView | null {
      projects.get(projectId);
      const draft = drafts.get(projectId);
      return draft ? toView(projectId, draft) : null;
    },

    async start(projectId: string, input: DraftInput): Promise<DraftView> {
      projects.get(projectId);
      const all = assets.listByProject(projectId);
      const footage = all.filter((file) => input.assetIds.includes(file.id));
      if (footage.length < new Set(input.assetIds).size) {
        throw new AppError("not_found", "Some of these files aren’t in the project any more.");
      }
      if (footage.some((file) => file.kind !== "video" && file.kind !== "image")) {
        throw new AppError("unsupported", "Only footage and images can be edited together.");
      }
      const music = all.find((file) => file.id === input.musicId);
      if (input.musicId && music?.kind !== "audio") {
        throw new AppError("not_found", "That music isn’t in the project any more.");
      }
      if ([...footage, ...(music ? [music] : [])].some((file) => file.status !== "ready")) {
        throw new AppError("conflict", "Some of these files are still being prepared.");
      }
      const problem = await planner.getProblem();
      if (problem) throw new AppError("unavailable", problem);
      const existing = drafts.get(projectId);
      if (existing && isDrafting(existing)) {
        throw new AppError("conflict", "An AI edit is already being made for this project.");
      }

      // The queue runs one job at a time, so the listening finishes before the choosing starts.
      const spoken = footage.filter((file) => file.kind === "video" && file.audioPresent);
      const known = transcripts.list(projectId).filter((item) => item.status !== "failed");
      const newFiles = spoken.filter((file) => !known.some((item) => item.assetId === file.id));
      for (const file of spoken) transcripts.start(projectId, file.id);
      const draft: Draft = {
        id: randomUUID(),
        status: "listening",
        error: null,
        editId: null,
        looked: 0,
        listeningTo: spoken.map((file) => file.id),
        startedListening: newFiles.map((file) => file.id),
      };
      drafts.set(projectId, draft);
      jobs.add(jobKey(projectId), projectId, async (signal) => {
        draft.status = "choosing";
        try {
          draft.editId = await makeEdit(draft, projectId, footage, input, signal);
          draft.status = "ready";
        } catch (error) {
          if (signal.aborted) return;
          // Never log what was said, only what went wrong.
          if (!(error instanceof AppError)) console.error("Couldn't make an AI edit.", error);
          draft.status = "failed";
          draft.error =
            error instanceof AppError
              ? error.message
              : "The AI stopped unexpectedly. The terminal window shows the details. Try again.";
        }
      });
      return toView(projectId, draft);
    },

    /** Stops an unfinished draft, or forgets a finished one. The edit it made is kept. */
    async cancel(projectId: string): Promise<void> {
      projects.get(projectId);
      const draft = drafts.get(projectId);
      await jobs.cancel(jobKey(projectId));
      drafts.delete(projectId);
      if (draft && isDrafting(draft)) {
        for (const id of draft.startedListening) await transcripts.cancel(projectId, id);
      }
    },

    /** After the project's work was stopped from outside. */
    forget: (projectId: string) => void drafts.delete(projectId),
  };
}

export type DraftService = ReturnType<typeof createDraftService>;
