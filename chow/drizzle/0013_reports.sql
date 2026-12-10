-- Reports, and the operator's way in to deal with them (see app/lib/moderation.ts). `reports`: what someone told
-- whoever runs chow is wrong with a group, a household in one or a message, with what was reported as it stood then;
-- one open report per reporter and thing, open until the operator acts on it or dismisses it. `operator_key`: the one
-- key to POST /api/moderation, made by the Worker the first time anyone knocks and read by scripts/moderate.mjs off
-- the database file itself, so nothing has to be set for the operator to be let in. Nothing is filled in: nothing
-- had been reported before this, and there is no key until it is first needed.
CREATE TABLE `operator_key` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`made` integer NOT NULL,
	CONSTRAINT "operator_key_one" CHECK("operator_key"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`group_id` text NOT NULL,
	`target_id` text NOT NULL,
	`reporter_id` text,
	`reason` text NOT NULL,
	`note` text NOT NULL,
	`snapshot` text NOT NULL,
	`at` integer NOT NULL,
	`resolved` integer,
	`outcome` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_once` ON `reports` (`reporter_id`,`kind`,`group_id`,`target_id`) WHERE resolved IS NULL;--> statement-breakpoint
CREATE INDEX `reports_reporter` ON `reports` (`reporter_id`);
