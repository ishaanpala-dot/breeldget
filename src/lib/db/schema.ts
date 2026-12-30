import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** After changing this file, run `npm run db:generate` and commit the new migration. */
export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    platform: text("platform").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    frameRate: integer("frame_rate").notNull(),
    // ISO 8601 UTC text, which sorts in time order.
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    archivedAt: text("archived_at"),
  },
  (table) => [index("projects_updated_at_idx").on(table.updatedAt)],
);
