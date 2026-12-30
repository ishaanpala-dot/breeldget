import "server-only";
import { desc, eq, isNotNull, isNull } from "drizzle-orm";
import { type Project, projectSchema } from "@/features/projects/schema";
import type { AppDatabase } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";

type Row = typeof projects.$inferSelect;

function toProject({ platform, width, height, frameRate, ...rest }: Row): Project {
  return projectSchema.parse({ ...rest, settings: { platform, width, height, frameRate } });
}

function toRow({ settings, ...rest }: Project): Row {
  return { ...rest, ...settings };
}

export function createProjectRepository(db: AppDatabase) {
  return {
    list(filter: { archived: boolean }): Project[] {
      const { archivedAt } = projects;
      return db
        .select()
        .from(projects)
        .where(filter.archived ? isNotNull(archivedAt) : isNull(archivedAt))
        .orderBy(desc(projects.updatedAt), projects.id)
        .all()
        .map(toProject);
    },

    find(id: string): Project | null {
      const row = db.select().from(projects).where(eq(projects.id, id)).get();
      return row ? toProject(row) : null;
    },

    insert(project: Project) {
      db.insert(projects).values(toRow(project)).run();
    },

    update(project: Project) {
      db.update(projects).set(toRow(project)).where(eq(projects.id, project.id)).run();
    },

    delete(id: string) {
      db.delete(projects).where(eq(projects.id, id)).run();
    },
  };
}

export type ProjectRepository = ReturnType<typeof createProjectRepository>;
