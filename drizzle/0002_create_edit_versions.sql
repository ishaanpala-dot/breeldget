CREATE TABLE `edit_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`brief` text NOT NULL,
	`style_profile_id` text,
	`timeline` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `edit_versions_project_id_idx` ON `edit_versions` (`project_id`);