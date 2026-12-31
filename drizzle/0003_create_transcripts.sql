CREATE TABLE `transcripts` (
	`asset_id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`error` text,
	`language` text,
	`segments` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
