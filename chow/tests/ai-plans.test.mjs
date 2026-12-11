import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { forgetAiPlans, recentAiPlans, recordAiPlan } from "../app/lib/ai-plans.ts";
import { anonymizePlanNames, planBody, recentMenus } from "../app/lib/recipe.ts";
import { migrate } from "../scripts/worker-host.mjs";
import { d1, migrated } from "./d1-sqlite.mjs";

test("recordAiPlan remembers the last 10 AI plans per group, prunes older ones, and isolates groups", async () => {
  const { db, sqlite } = migrated();
  for (let i = 1; i <= 12; i++) {
    await recordAiPlan(db, { accountId: i % 2 ? "u-ada" : "u-bo", groupId: "g-1", name: `Plan ${i}`, at: 1000 + i });
  }
  await recordAiPlan(db, { accountId: "u-ada", groupId: "g-2", name: "Other group dish", at: 2000 });

  const g1 = await recentAiPlans(db, { accountId: "u-bo", groupId: "g-1" });
  assert.equal(g1.length, 10);
  assert.deepEqual(g1, ["Plan 12", "Plan 11", "Plan 10", "Plan 9", "Plan 8", "Plan 7", "Plan 6", "Plan 5", "Plan 4", "Plan 3"]);

  // Pruned in SQLite too: g-1 has exactly 10 rows left, and g-2 is untouched.
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ai_plans WHERE group_id = 'g-1'").get().n, 10);
  assert.deepEqual(await recentAiPlans(db, { accountId: "u-ada", groupId: "g-2" }), ["Other group dish"]);
});

test("personal recipe book AI plans stay per account, prune at 10, and never leak into group plans", async () => {
  const { db, sqlite } = migrated();
  for (let i = 1; i <= 11; i++) {
    await recordAiPlan(db, { accountId: "u-ada", name: `Solo ${i}`, at: 1000 + i });
  }
  await recordAiPlan(db, { accountId: "u-bo", name: "Bo solo", at: 2000 });
  await recordAiPlan(db, { accountId: "u-ada", groupId: "g-1", name: "Group dish", at: 3000 });

  const adaSolo = await recentAiPlans(db, { accountId: "u-ada" });
  assert.equal(adaSolo.length, 10);
  assert.equal(adaSolo[0], "Solo 11");
  assert.equal(adaSolo[9], "Solo 2");
  assert.deepEqual(await recentAiPlans(db, { accountId: "u-bo" }), ["Bo solo"]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ai_plans WHERE account_id = 'u-ada' AND group_id = ''").get().n, 10);
});

test("forgetAiPlans deletes only the deleted account's rows", async () => {
  const { db } = migrated();
  await recordAiPlan(db, { accountId: "u-ada", groupId: "g-1", name: "Ada plan", at: 1000 });
  await recordAiPlan(db, { accountId: "u-bo", groupId: "g-1", name: "Bo plan", at: 1001 });
  await recordAiPlan(db, { accountId: "u-ada", name: "Ada solo", at: 1002 });

  await db.batch([forgetAiPlans(db, "u-ada")]);
  assert.deepEqual(await recentAiPlans(db, { accountId: "u-bo", groupId: "g-1" }), ["Bo plan"]);
  assert.deepEqual(await recentAiPlans(db, { accountId: "u-ada" }), []);
});

test("group AI plans and recent dinner menus combine cleanly without duplicates or member names", async () => {
  const { db } = migrated();
  await recordAiPlan(db, { accountId: "u-ada", groupId: "g-1", name: "Ada's Tofu Stir-Fry", at: 2000 });
  await recordAiPlan(db, { accountId: "u-bo", groupId: "g-1", name: "Red Lentil Dal", at: 1900 });
  const group = {
    members: [{ name: "Ada", diners: [{ id: "d1", name: "Ada", diet: "" }] }],
    dinners: [
      { date: "2026-12-06", menu: "red lentil dal" },
      { date: "2026-12-05", menu: "Miso Salmon" },
    ],
  };
  const ai = anonymizePlanNames(await recentAiPlans(db, { accountId: "u-ada", groupId: "g-1" }), group);
  const menus = recentMenus(group);
  const prompt = planBody({ brief: "something warm", portions: 4, minutes: 45, needs: [], recent: [...ai, ...menus] }).messages[0].content;
  assert.match(prompt, /- someone's Tofu Stir-Fry/);
  assert.match(prompt, /- Red Lentil Dal/);
  assert.match(prompt, /- Miso Salmon/);
  assert.ok(!/\bAda\b/.test(prompt));
  assert.equal((prompt.match(/red lentil dal/gi) ?? []).length, 1);
});

test("a database at 0010_ratings upgrades cleanly to 0011_ai_plans", async () => {
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const tags = journal.entries.map(e => e.tag);
  assert.deepEqual(tags.slice(10, 12), ["0010_ratings", "0011_ai_plans"]);
  const before = tags.filter(tag => tag < "0011");
  for (const tag of before) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  sqlite.exec("CREATE TABLE schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const tag of before) sqlite.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(tag);

  const db = d1(sqlite);
  const done = await migrate(db, { log: () => {} });
  assert.equal(done.applied[0], "0011_ai_plans");
  await recordAiPlan(db, { accountId: "u-ada", groupId: "g-1", name: "Upgraded Curry", at: 1 });
  assert.deepEqual(await recentAiPlans(db, { accountId: "u-ada", groupId: "g-1" }), ["Upgraded Curry"]);
});
