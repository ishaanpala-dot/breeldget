CREATE TABLE `render_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`edit_version_id` text NOT NULL,
	`status` text NOT NULL,
	`quality` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`frame_rate` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`output_path` text,
	`size_bytes` integer,
	`error` text,
	`created_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`edit_version_id`) REFERENCES `edit_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `render_jobs_edit_version_id_idx` ON `render_jobs` (`edit_version_id`);