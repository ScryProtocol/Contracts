CREATE TABLE `notices` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	`group_id` text NOT NULL,
	`payload` text NOT NULL,
	`created` integer NOT NULL,
	`sent` integer,
	`read` integer
);
--> statement-breakpoint
CREATE INDEX `notices_unsent` ON `notices` (`sent`,`created`);--> statement-breakpoint
CREATE INDEX `notices_account` ON `notices` (`account_id`,`created`);--> statement-breakpoint
ALTER TABLE `chow_accounts` ADD `notify` text DEFAULT 'all' NOT NULL;