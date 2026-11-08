CREATE TABLE `group_people` (
	`group_id` text NOT NULL,
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	PRIMARY KEY(`group_id`, `account_id`, `kind`)
);
--> statement-breakpoint
CREATE INDEX `group_people_account` ON `group_people` (`account_id`,`kind`);--> statement-breakpoint
ALTER TABLE `groups` ADD `owner_id` text GENERATED ALWAYS AS (json_extract(data, '$.ownerId')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `groups` ADD `listed` integer GENERATED ALWAYS AS (json_extract(data, '$.listed')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `groups` ADD `invite_code` text GENERATED ALWAYS AS (json_extract(data, '$.inviteCode')) VIRTUAL;--> statement-breakpoint
CREATE INDEX `groups_owner` ON `groups` (`owner_id`);--> statement-breakpoint
CREATE INDEX `groups_listed` ON `groups` (`listed`);--> statement-breakpoint
CREATE INDEX `groups_invite` ON `groups` (`invite_code`);--> statement-breakpoint
CREATE TRIGGER `group_people_insert` AFTER INSERT ON `groups` BEGIN
  INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
    SELECT NEW.id, json_extract(m.value, '$.userId'), 'member' FROM json_each(NEW.data, '$.members') m;
  INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
    SELECT NEW.id, json_extract(r.value, '$.userId'), 'request' FROM json_each(NEW.data, '$.requests') r;
END;--> statement-breakpoint
CREATE TRIGGER `group_people_update` AFTER UPDATE OF `data` ON `groups` BEGIN
  DELETE FROM `group_people` WHERE `group_id` = NEW.id;
  INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
    SELECT NEW.id, json_extract(m.value, '$.userId'), 'member' FROM json_each(NEW.data, '$.members') m;
  INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
    SELECT NEW.id, json_extract(r.value, '$.userId'), 'request' FROM json_each(NEW.data, '$.requests') r;
END;--> statement-breakpoint
CREATE TRIGGER `group_people_delete` AFTER DELETE ON `groups` BEGIN
  DELETE FROM `group_people` WHERE `group_id` = OLD.id;
END;--> statement-breakpoint
INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
  SELECT g.id, json_extract(m.value, '$.userId'), 'member' FROM `groups` g, json_each(g.data, '$.members') m;--> statement-breakpoint
INSERT OR IGNORE INTO `group_people` (`group_id`, `account_id`, `kind`)
  SELECT g.id, json_extract(r.value, '$.userId'), 'request' FROM `groups` g, json_each(g.data, '$.requests') r;
