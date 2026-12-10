CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`session_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created` integer NOT NULL,
	`seen` integer NOT NULL,
	`sent` integer,
	`failed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_subscriptions_account` ON `push_subscriptions` (`account_id`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_session` ON `push_subscriptions` (`session_id`);--> statement-breakpoint
ALTER TABLE `notices` ADD `pushed` integer;--> statement-breakpoint
CREATE INDEX `notices_unpushed` ON `notices` (`pushed`,`created`);--> statement-breakpoint
-- Notices already waiting when this lands were saved before anyone could have a device to push them to: they count
-- as pushed, so the first run after deploying sends nothing old.
UPDATE `notices` SET `pushed` = `created` WHERE `pushed` IS NULL;
