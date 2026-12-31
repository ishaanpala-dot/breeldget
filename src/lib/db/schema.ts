import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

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

export const assets = sqliteTable(
  "assets",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    originalName: text("original_name").notNull(),
    // Paths are relative to the data folder, so the folder can be moved.
    storagePath: text("storage_path").notNull(),
    durationMs: integer("duration_ms"),
    width: integer("width"),
    height: integer("height"),
    fps: real("fps"),
    codec: text("codec"),
    audioPresent: integer("audio_present", { mode: "boolean" }).notNull(),
    status: text("status").notNull(),
    error: text("error"),
    sizeBytes: integer("size_bytes").notNull(),
    thumbnailPath: text("thumbnail_path"),
    proxyPath: text("proxy_path"),
    metadata: text("metadata", { mode: "json" }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("assets_project_id_idx").on(table.projectId)],
);

export const transcripts = sqliteTable("transcripts", {
  assetId: text("asset_id")
    .primaryKey()
    .references(() => assets.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  error: text("error"),
  language: text("language"),
  segments: text("segments", { mode: "json" }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const editVersions = sqliteTable(
  "edit_versions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: text("created_at").notNull(),
    brief: text("brief").notNull(),
    styleProfileId: text("style_profile_id"),
    // Always read and written whole, so one JSON column beats a table per clip.
    timeline: text("timeline", { mode: "json" }).notNull(),
    status: text("status").notNull(),
    revision: integer("revision").notNull(),
    updatedAt: text("updated_at"),
    ai: text("ai", { mode: "json" }),
  },
  (table) => [index("edit_versions_project_id_idx").on(table.projectId)],
);

export const renderJobs = sqliteTable(
  "render_jobs",
  {
    id: text("id").primaryKey(),
    editVersionId: text("edit_version_id")
      .notNull()
      .references(() => editVersions.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    quality: text("quality").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    frameRate: integer("frame_rate").notNull(),
    durationMs: integer("duration_ms").notNull(),
    outputPath: text("output_path"),
    sizeBytes: integer("size_bytes"),
    error: text("error"),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (table) => [index("render_jobs_edit_version_id_idx").on(table.editVersionId)],
);
