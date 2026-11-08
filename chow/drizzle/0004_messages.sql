CREATE TABLE `chat_seen` (
	`group_id` text NOT NULL,
	`account_id` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`group_id`, `account_id`)
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`account_id` text NOT NULL,
	`name` text NOT NULL,
	`text` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_group_time` ON `messages` (`group_id`,`at`,`id`);--> statement-breakpoint
INSERT OR IGNORE INTO `messages` (`id`, `group_id`, `account_id`, `name`, `text`, `at`)
  SELECT json_extract(m.value, '$.id'), g.id, json_extract(m.value, '$.userId'), json_extract(m.value, '$.name'), json_extract(m.value, '$.text'), json_extract(m.value, '$.at')
  FROM `groups` g, json_each(g.data, '$.chat') m
  WHERE json_extract(m.value, '$.id') IS NOT NULL AND json_extract(m.value, '$.at') IS NOT NULL;--> statement-breakpoint
UPDATE `groups` SET `data` = json_set(`data`, '$.chat', json('[]')) WHERE json_array_length(`data`, '$.chat') > 0;
