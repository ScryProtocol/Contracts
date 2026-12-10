-- chow Plus, chow's own subscription through Stripe (see app/lib/plus.ts): one row per account that has set off for
-- Checkout, tying it to its Stripe customer, with that customer's subscription as Stripe last gave it. Nothing is
-- filled in: nobody had Plus before this. No card detail is ever kept here.
CREATE TABLE `chow_plus` (
	`account_id` text PRIMARY KEY NOT NULL,
	`customer_id` text,
	`subscription_id` text,
	`status` text DEFAULT 'none' NOT NULL,
	`period_end` integer,
	`ending` integer DEFAULT 0 NOT NULL,
	`checked` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chow_plus_customer` ON `chow_plus` (`customer_id`);