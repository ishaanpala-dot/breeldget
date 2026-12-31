import "server-only";
import { desc, eq, getTableColumns, inArray } from "drizzle-orm";
import { type RenderJob, renderJobSchema } from "@/features/rendering/schema";
import type { AppDatabase } from "@/lib/db/client";
import { editVersions, renderJobs } from "@/lib/db/schema";

export function createRenderJobRepository(db: AppDatabase) {
  const withProject = () =>
    db
      .select({ ...getTableColumns(renderJobs), projectId: editVersions.projectId })
      .from(renderJobs)
      .innerJoin(editVersions, eq(editVersions.id, renderJobs.editVersionId));
  type Row = ReturnType<ReturnType<typeof withProject>["all"]>[number];
  const toJob = ({ projectId, ...row }: Row) => ({ projectId, job: renderJobSchema.parse(row) });

  return {
    /** Newest first. */
    listByProject: (projectId: string): RenderJob[] =>
      withProject()
        .where(eq(editVersions.projectId, projectId))
        .orderBy(desc(renderJobs.createdAt), renderJobs.id)
        .all()
        .map((row) => toJob(row).job),

    listUnfinished: () =>
      withProject()
        .where(inArray(renderJobs.status, ["queued", "running"]))
        .all()
        .map(toJob),

    existsForEdit: (editVersionId: string): boolean =>
      db
        .select({ id: renderJobs.id })
        .from(renderJobs)
        .where(eq(renderJobs.editVersionId, editVersionId))
        .get() !== undefined,

    find(id: string) {
      const row = withProject().where(eq(renderJobs.id, id)).get();
      return row ? toJob(row) : null;
    },

    insert(job: RenderJob) {
      db.insert(renderJobs).values(job).run();
    },

    update(id: string, change: Partial<Omit<RenderJob, "id">>) {
      db.update(renderJobs).set(change).where(eq(renderJobs.id, id)).run();
    },

    delete(id: string) {
      db.delete(renderJobs).where(eq(renderJobs.id, id)).run();
    },
  };
}

export type RenderJobRepository = ReturnType<typeof createRenderJobRepository>;
