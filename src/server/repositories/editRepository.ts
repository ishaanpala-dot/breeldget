import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { type EditVersion, editVersionSchema, type Timeline } from "@/features/timeline/schema";
import type { AppDatabase } from "@/lib/db/client";
import { editVersions } from "@/lib/db/schema";

/** The database says "none" with null, and the schema by leaving the field out. */
const toEdit = (row: typeof editVersions.$inferSelect): EditVersion =>
  editVersionSchema.parse(
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)),
  );

export function createEditRepository(db: AppDatabase) {
  return {
    /** The one worked on most recently first. */
    listByProject: (projectId: string): EditVersion[] =>
      db
        .select()
        .from(editVersions)
        .where(eq(editVersions.projectId, projectId))
        .orderBy(
          desc(sql`coalesce(${editVersions.updatedAt}, ${editVersions.createdAt})`),
          editVersions.id,
        )
        .all()
        .map(toEdit),

    insert(edit: EditVersion) {
      db.insert(editVersions).values(edit).run();
    },

    /** Saves only if nobody else has saved since `revision`. Returns whether it did. */
    saveTimeline(id: string, revision: number, timeline: Timeline, updatedAt: string): boolean {
      const result = db
        .update(editVersions)
        .set({ timeline, revision: revision + 1, updatedAt })
        .where(and(eq(editVersions.id, id), eq(editVersions.revision, revision)))
        .run();
      return result.changes === 1;
    },

    delete(id: string) {
      db.delete(editVersions).where(eq(editVersions.id, id)).run();
    },
  };
}

export type EditRepository = ReturnType<typeof createEditRepository>;
