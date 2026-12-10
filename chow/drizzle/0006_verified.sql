ALTER TABLE `chow_accounts` ADD `verified` integer;--> statement-breakpoint
UPDATE `chow_accounts` SET `verified` = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE `verified` IS NULL;
