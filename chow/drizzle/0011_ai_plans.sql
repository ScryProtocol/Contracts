CREATE TABLE `ai_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_plans_group_time` ON `ai_plans` (`group_id`,`at`);--> statement-breakpoint
CREATE INDEX `ai_plans_account_group_time` ON `ai_plans` (`account_id`,`group_id`,`at`);