import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { schemaServes } from "../app/lib/schema-version.ts";

// Whether a database's schema serves a build (app/lib/schema-version.ts, asked by GET /api/health): the build's own
// last migration, or a later one, since migrations only add. A build rolled back behind its database stays healthy
// rather than answer 503 until someone notices; one ahead of its database doesn't.

const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
const latest = journal.entries.at(-1).tag;

test("the build's own last migration serves; a later one too (a rollback); an earlier one, or none, doesn't", () => {
  assert.equal(schemaServes(latest, latest), true);
  assert.equal(schemaServes("0009_later", "0008_push"), true, "rolled back one migration");
  assert.equal(schemaServes("0012_much_later", "0008_push"), true);
  assert.equal(schemaServes("0010_tables", "0009_columns"), true, "numbered, not spelled: 10 is after 9");
  assert.equal(schemaServes("0007_firebase", "0008_push"), false, "the migrations haven't been run");
  assert.equal(schemaServes(null, "0008_push"), false, "nothing recorded");
  assert.equal(schemaServes("not_a_migration", "0008_push"), false);
  assert.equal(schemaServes("0008_push", null), true, "a build with no migrations needs none");
});

test("every tag in the journal is numbered in order, so a later migration always reads as later", () => {
  const tags = journal.entries.map((e) => e.tag);
  for (let i = 1; i < tags.length; i++) {
    assert.equal(schemaServes(tags[i], tags[i - 1]), true, `${tags[i]} serves a build made for ${tags[i - 1]}`);
    assert.equal(schemaServes(tags[i - 1], tags[i]), false, `${tags[i - 1]} doesn't serve a build made for ${tags[i]}`);
  }
});
