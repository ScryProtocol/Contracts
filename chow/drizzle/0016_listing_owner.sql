-- Find now reads whose each listed group is beside its listing, to say where paid spots wait on an owner's chow host
-- (see findGroups in app/lib/group-store.ts, and spotsOff in app/api/chow). The owner is in the group's document, so
-- with `groups_listing` on the listing alone every poll opened every listed group's row, and parsed its whole history,
-- to answer it: what 0009 was made to stop. The index is made again with the owner beside the listing, as the
-- expression Find's statement spells: SQLite reads a value from an index alone only where it is in it as written,
-- and never says so of a generated column like `owner_id`.
--
-- Same name, same rows, one value more: a build from before this still finds `groups_listing` (/api/health asks by
-- name) and reads listings from it as it did. No table, column or row changes.
DROP INDEX `groups_listing`;--> statement-breakpoint
CREATE INDEX `groups_listing` ON `groups` (`listing`, json_extract(data, '$.ownerId')) WHERE listing IS NOT NULL;
