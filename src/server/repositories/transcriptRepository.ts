import "server-only";
import { eq, getTableColumns, inArray } from "drizzle-orm";
import { type Transcript, transcriptSchema } from "@/features/speech/schema";
import type { AppDatabase } from "@/lib/db/client";
import { assets, transcripts } from "@/lib/db/schema";

const toTranscript = (row: typeof transcripts.$inferSelect): Transcript =>
  transcriptSchema.parse(row);

export function createTranscriptRepository(db: AppDatabase) {
  return {
    listByProject: (projectId: string): Transcript[] =>
      db
        .select(getTableColumns(transcripts))
        .from(transcripts)
        .innerJoin(assets, eq(assets.id, transcripts.assetId))
        .where(eq(assets.projectId, projectId))
        .all()
        .map(toTranscript),

    listUnfinished: (): Transcript[] =>
      db
        .select()
        .from(transcripts)
        .where(inArray(transcripts.status, ["pending", "processing"]))
        .all()
        .map(toTranscript),

    find(assetId: string): Transcript | null {
      const row = db.select().from(transcripts).where(eq(transcripts.assetId, assetId)).get();
      return row ? toTranscript(row) : null;
    },

    /** Replaces any earlier transcript of the same file. */
    put(transcript: Transcript) {
      db.insert(transcripts)
        .values(transcript)
        .onConflictDoUpdate({ target: transcripts.assetId, set: transcript })
        .run();
    },

    update(assetId: string, change: Partial<Omit<Transcript, "assetId">>) {
      db.update(transcripts).set(change).where(eq(transcripts.assetId, assetId)).run();
    },

    delete(assetId: string) {
      db.delete(transcripts).where(eq(transcripts.assetId, assetId)).run();
    },
  };
}

export type TranscriptRepository = ReturnType<typeof createTranscriptRepository>;
