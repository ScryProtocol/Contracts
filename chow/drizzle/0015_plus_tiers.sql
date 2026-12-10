-- chow's one subscription, chow Plus, becomes two (see app/lib/plus.ts): chow+, a person's own, for planning recipes
-- with AI, and chow host, a group owner's, for running paid spots in their groups. Which of them a subscription is for is
-- read off the price it is on each time Stripe is asked, and kept here as `tier`: "plus", "plusplus", or null for
-- neither.
ALTER TABLE `chow_plus` ADD `tier` text;
--> statement-breakpoint
-- A subscription there already is was to chow Plus, which an account held for itself: it stands as chow+ until Stripe
-- is next asked about its customer (at its next webhook, at the next return from Stripe's pages, or once it is two days
-- past what it paid for), which then says by its price what it really is. Nobody was on chow host before this.
UPDATE `chow_plus` SET `tier` = 'plus' WHERE `subscription_id` IS NOT NULL;
