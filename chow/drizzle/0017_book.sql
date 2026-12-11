-- The recipe book (see app/lib/recipe-book.ts): each saved recipe's place in its owner's book, kept beside the recipe
-- and never in it. `starred` marks a favourite, `chapter` names the chapter it's filed under ('' for none), and `note`
-- is the cook's own note on it. None of them is part of the recipe's text or its fingerprint, and none ever travels
-- to a dinner that uses the recipe.
--
-- Columns only, each with a default: a build from before this still saves a recipe naming the five columns it knows,
-- and reads back the same rows. No row changes.
ALTER TABLE `saved_recipes` ADD `starred` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `saved_recipes` ADD `chapter` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `saved_recipes` ADD `note` text DEFAULT '' NOT NULL;