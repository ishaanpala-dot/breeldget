CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`original_name` text NOT NULL,
	`storage_path` text NOT NULL,
	`duration_ms` integer,
	`width` integer,
	`height` integer,
	`fps` real,
	`codec` text,
	`audio_present` integer NOT NULL,
	`status` text NOT NULL,
	`error` text,
	`size_bytes` integer NOT NULL,
	`thumbnail_path` text,
	`proxy_path` text,
	`metadata` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `assets_project_id_idx` ON `assets` (`project_id`);