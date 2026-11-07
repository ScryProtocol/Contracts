CREATE TABLE `saved_recipes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`data` text NOT NULL,
	`saved_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `chow_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `saved_recipe_owner_time` ON `saved_recipes` (`owner_id`,`saved_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `saved_recipe_owner_fingerprint` ON `saved_recipes` (`owner_id`,`fingerprint`);