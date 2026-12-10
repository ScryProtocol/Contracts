-- What each household made of a dinner once it had happened, 1 to 10: a row of its own per group, dinner and account
-- (see app/lib/ratings.ts), never in the group document, so no group's `data` and nothing a browser is sent says who
-- gave what. Only a dinner's count, its average once two households have scored it, and the asker's own score ever
-- leave this table. Nothing is filled in: no dinner had a score before this.
CREATE TABLE `meal_ratings` (
	`group_id` text NOT NULL,
	`meal_id` text NOT NULL,
	`account_id` text NOT NULL,
	`score` integer NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`group_id`, `meal_id`, `account_id`),
	CONSTRAINT "meal_ratings_score" CHECK("meal_ratings"."score" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE INDEX `meal_ratings_account` ON `meal_ratings` (`account_id`);