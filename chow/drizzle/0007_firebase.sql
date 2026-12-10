ALTER TABLE `chow_accounts` ADD `firebase_uid` text;--> statement-breakpoint
ALTER TABLE `chow_accounts` ADD `firebase_made` integer;--> statement-breakpoint
ALTER TABLE `chow_accounts` ADD `firebase_since` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `chow_account_firebase_uid` ON `chow_accounts` (`firebase_uid`);--> statement-breakpoint
-- Everyone who signed up while no confirmation link could be sent counts as confirmed, as in 0006.
UPDATE `chow_accounts` SET `verified` = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE `verified` IS NULL;
