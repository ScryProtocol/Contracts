-- A paid group with a cook location in California now says so in its listing (`homeKitchen`, see publicGroup in
-- app/lib/domain.ts and app/lib/home-kitchen.ts), and a saved listing stays as it was made until its group's next
-- save. So the listings that could gain one are set back to null here, to be made again from their groups the first
-- time they're read (see findGroups in app/lib/group-store.ts): the ones whose spots cost and that have a place inside
-- the box around California. The app itself decides which of those are in the state; every other listing, and every
-- group's document and version, is left exactly as it is. No table or column is added.
UPDATE `groups` SET `listing` = NULL
WHERE `listing` IS NOT NULL
  AND json_extract(`data`, '$.weeklyPrice') > 0
  AND EXISTS (
    SELECT 1 FROM json_each(`groups`.`data`, '$.venues') AS place
    WHERE json_extract(place.value, '$.lat') BETWEEN 32.5 AND 42.02
      AND json_extract(place.value, '$.lng') BETWEEN -125 AND -114.1
  );
