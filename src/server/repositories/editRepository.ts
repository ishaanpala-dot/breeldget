import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { type EditVersion, editVersionSchema, type Timeline } from "@/features/timeline/schema";
import type { AppDatabase } from "@/lib/db/client";
import { editVersions } from "@/lib/db/schema";

const toEdit = ({ styleProfileId, ...row }: typeof editVersions.$inferSelect): EditVersion =>
  editVersionSchema.parse({ ...row, ...(styleProfileId ? { styleProfileId } : {}) });

export function createEditRepository(db: AppDatabase) {
  return {
    /** Newest first. */
    listByProject: (projectId: string): EditVersion[] =>
      db
        .select()
        .from(editVersions)
        .where(eq(editVersions.projectId, projectId))
        .orderBy(desc(editVersions.createdAt), editVersions.id)
        .all()
        .map(toEdit),

    insert(edit: EditVersion) {
      db.insert(editVersions).values(edit).run();
    },

    /** Saves only if nobody else has saved since `revision`. Returns whether it did. */
    saveTimeline(id: string, revision: number, timeline: Timeline): boolean {
      const result = db
        .update(editVersions)
        .set({ timeline, revision: revision + 1 })
        .where(and(eq(editVersions.id, id), eq(editVersions.revision, revision)))
        .run();
      return result.changes === 1;
    },
  };
}

export type EditRepository = ReturnType<typeof createEditRepository>;
