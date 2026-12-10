-- `listing` is each listed, open group's public projection, written by the app with `data` (see listingOf in
-- app/lib/domain.ts), so the Find screen reads it from `groups_listing` alone. It starts null here: SQL can't make the
-- projection, so a group listed before this lands is read whole, as before, from `groups_listing_due` until its listing
-- is saved, by its next change or the first read that finds it (see findGroups in app/lib/group-store.ts). Every
-- listed group stays on the map throughout.
ALTER TABLE `groups` ADD `listing` text;--> statement-breakpoint
ALTER TABLE `groups` ADD `closed_at` integer GENERATED ALWAYS AS (json_extract(data, '$.closed.at')) VIRTUAL;--> statement-breakpoint
CREATE INDEX `groups_listing` ON `groups` (`listing`) WHERE listing IS NOT NULL;--> statement-breakpoint
CREATE INDEX `groups_listing_due` ON `groups` (`listed`) WHERE listing IS NULL;--> statement-breakpoint
CREATE INDEX `groups_owner_open` ON `groups` (`owner_id`) WHERE closed_at IS NULL;
