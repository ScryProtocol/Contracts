import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SESSION_SECONDS } from "../app/lib/auth-crypto.ts";
import { CHAT_KEEP } from "../app/lib/group-messages.ts";
import { KEPT, LEGAL_AGE, LEGAL_COMPANY, LEGAL_EMAIL, LEGAL_UPDATED, PRIVACY_PATH, TERMS_PATH } from "../app/lib/legal.ts";
import { HK_DISCLOSURE } from "../app/lib/home-kitchen.ts";
import { REPORTS_KEPT_DAYS } from "../app/lib/moderation.ts";
import { RECENT_PLANS_LIMIT } from "../app/lib/recipe.ts";

// chow's terms and privacy policy (app/terms, app/privacy, app/lib/legal.ts). The privacy policy says how long chow
// keeps things, and each number it quotes is decided somewhere else in the code: these hold every one to the constant
// that really decides it, so changing how long something is kept fails here until the policy says so too.

const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("what the privacy policy says chow keeps, and for how long, is what the code does", () => {
  assert.equal(KEPT.sessionDays * 24 * 60 * 60, SESSION_SECONDS, "a sign-in lasts as long as its cookie");
  assert.equal(KEPT.chatMessages, CHAT_KEEP, "a group's chat keeps this many messages");
  assert.equal(KEPT.reportDays, REPORTS_KEPT_DAYS, "a report dealt with goes after this long");
  assert.equal(KEPT.aiPlanNames, RECENT_PLANS_LIMIT, "this many AI-planned recipe names are remembered");
  // The sign-in limits' window and the backups kept are not exported by anything node:test can load: read where they are set.
  assert.match(file("app/api/auth/route.ts"), new RegExp(`const WINDOW_MS = ${KEPT.signInMinutes} \\* 60 \\* 1000;`), "the sign-in limits forget after this long");
  assert.match(file("deploy/chow-backup.service"), new RegExp(`--keep ${KEPT.backupNights}\\b`), "this many nightly backups are kept");
});

test("the two pages are where the links point, and name who runs chow and how to reach them", () => {
  assert.equal(TERMS_PATH, "/terms");
  assert.equal(PRIVACY_PATH, "/privacy");
  for (const path of [TERMS_PATH, PRIVACY_PATH]) assert.ok(existsSync(new URL(`../app${path}/page.tsx`, import.meta.url)), `app${path}/page.tsx`);
  // The same company California's disclosure names (app/lib/home-kitchen.ts).
  assert.ok(HK_DISCLOSURE.includes(LEGAL_COMPANY));
  assert.match(LEGAL_EMAIL, /^[^@\s]+@[^@\s]+\.[a-z]+$/);
  assert.match(LEGAL_UPDATED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  assert.equal(LEGAL_AGE, 18);
});
