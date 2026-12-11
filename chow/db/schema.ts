import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, check, index, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";

export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
});
/**
 * A group is one JSON document (`data`, a GroupState) saved under compare-and-swap on `version`. The generated columns
 * read what the queries need to find a group by out of the document, so finding your own groups, the listed ones, an
 * invite, an owner's open groups or whether one has closed is an index lookup, never a scan that parses every row
 * (see app/lib/group-store.ts).
 */
export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
  ownerId: text("owner_id").generatedAlwaysAs(sql`json_extract(data, '$.ownerId')`, { mode: "virtual" }),
  listed: integer("listed").generatedAlwaysAs(sql`json_extract(data, '$.listed')`, { mode: "virtual" }),
  inviteCode: text("invite_code").generatedAlwaysAs(sql`json_extract(data, '$.inviteCode')`, { mode: "virtual" }),
  /**
   * The group's public listing as JSON (see listingOf in app/lib/domain.ts) while it's listed and open, else null:
   * written by the app in the same statement as `data`, so the Find screen reads every listed group from the
   * `groups_listing` index alone and never another group's history. Null on a listed group saved before 0009 until
   * it's next read or saved (see findGroups in app/lib/group-store.ts). That index keeps whose the group is beside its
   * listing (0016_listing_owner), spelled as the expression Find's own statement asks for: SQLite answers from an
   * index alone only where what is asked is in it as written, and never says so of a generated column like `owner_id`.
   */
  listing: text("listing"),
  /** When the owner closed the group (ms, see "group.close"), or null while it's open. */
  closedAt: integer("closed_at").generatedAlwaysAs(sql`json_extract(data, '$.closed.at')`, { mode: "virtual" }),
}, table => [
  index("groups_owner").on(table.ownerId),
  index("groups_listed").on(table.listed),
  index("groups_invite").on(table.inviteCode),
  index("groups_listing").on(table.listing, sql`json_extract(data, '$.ownerId')`).where(sql`listing IS NOT NULL`),
  index("groups_listing_due").on(table.listed).where(sql`listing IS NULL`),
  index("groups_owner_open").on(table.ownerId).where(sql`closed_at IS NULL`),
]);
/**
 * Who is in, or has asked to join, each group: one row per member (`kind` "member") and per request of any status
 * (`kind` "request"), kept in step with `groups.data` by the triggers in drizzle/0003_group_index.sql, never written by
 * the app itself. The index that answers "which groups are this account's" (see app/lib/group-store.ts, app/api/calendar).
 */
export const groupPeople = sqliteTable("group_people", {
  groupId: text("group_id").notNull(),
  accountId: text("account_id").notNull(),
  kind: text("kind", { enum: ["member", "request"] }).notNull(),
}, table => [
  primaryKey({ columns: [table.groupId, table.accountId, table.kind] }),
  index("group_people_account").on(table.accountId, table.kind),
]);
export const areaCache = sqliteTable("area_cache", {
  query: text("query").primaryKey(),
  data: text("data").notNull(),
  expires: integer("expires").notNull(),
});
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  until: integer("until").notNull(),
});

export const chowAccounts = sqliteTable("chow_accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  recoveryHash: text("recovery_hash").notNull(),
  version: integer("version").notNull().default(1),
  /** What the account wants email about: everything, requests and bookings only, or nothing (see app/lib/notify.ts). */
  notify: text("notify", { enum: ["all", "some", "none"] }).notNull().default("all"),
  /**
   * When chow first heard the account's email was confirmed (ms): from Firebase, at a sign-in after a link it emailed
   * the address was opened (see "firebase" in app/api/auth); null while it hasn't. A note and nothing more: no account
   * waits for it and no email is held back for it. Accounts with passwords of chow's own were given it as they were made.
   */
  verified: integer("verified"),
  /**
   * The Firebase Authentication user this account signs in as (see app/lib/firebase-auth.ts), or null for an account
   * that still signs in with the password kept here: one from before, until its next sign-in moves it across.
   */
  firebaseUid: text("firebase_uid"),
  /** 1 when chow's own sign-up made that Firebase user, so deleting the account may delete it too; else it was someone's already and stays. */
  firebaseMade: integer("firebase_made"),
  /** Firebase's `validSince` (s) as last seen: when it moves on (a password reset or change), every older chow session goes. */
  firebaseSince: integer("firebase_since"),
}, table => [uniqueIndex("chow_account_firebase_uid").on(table.firebaseUid)]);
/**
 * What to tell each account, as it happens (see app/lib/notices.ts): saved in the same batch as the change that
 * caused it, then sent as email by the sender (app/lib/notify.ts, run by the cron trigger or POST /api/notices) and
 * marked `sent`, and pushed to the account's devices by a pass of its own (app/lib/notify-push.ts) and marked
 * `pushed`; neither waits for the other. `payload` is the notice's facts as JSON; `group_id` is "" for notices about
 * the account itself.
 */
export const notices = sqliteTable("notices", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  kind: text("kind").notNull(),
  groupId: text("group_id").notNull(),
  payload: text("payload").notNull(),
  created: integer("created").notNull(),
  sent: integer("sent"),
  read: integer("read"),
  pushed: integer("pushed"),
}, table => [
  index("notices_unsent").on(table.sent, table.created),
  index("notices_account").on(table.accountId, table.created),
  index("notices_unpushed").on(table.pushed, table.created),
]);
/**
 * A device that asked for notifications (Web Push, see app/api/push): one row per browser subscription, its id a hash
 * of the endpoint. Tied to the session that made it, so signing out, a session expiring or a password change stops
 * pushes to it with nothing asked of the device. `p256dh` and `auth` are the browser's keys (base64url) the payload is
 * encrypted to (app/lib/web-push.ts). A push service's 404 or 410 deletes the row; other refusals count in `failed`.
 */
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  sessionId: text("session_id").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  created: integer("created").notNull(),
  /** The last time the device said it still wants them (see keepPush in app/lib/push-client.ts). */
  seen: integer("seen").notNull(),
  /** The last push the service accepted. */
  sent: integer("sent"),
  /** Refusals in a row, for the log. */
  failed: integer("failed").notNull().default(0),
}, table => [
  index("push_subscriptions_account").on(table.accountId),
  index("push_subscriptions_session").on(table.sessionId),
]);
export const chowSessions = sqliteTable("chow_sessions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull().references(() => chowAccounts.id),
  version: integer("version").notNull(),
  expires: integer("expires").notNull(),
}, table => [index("chow_session_expiry").on(table.expires)]);
export const chowAuthLimits = sqliteTable("chow_auth_limits", {
  id: text("id").primaryKey(),
  attempts: integer("attempts").notNull(),
  until: integer("until").notNull(),
}, table => [index("chow_auth_limit_expiry").on(table.until)]);

/**
 * A signed-in account's own recipe book. `owner_id` is always the account from the session, never a client's word.
 * `data` is the validated recipe as canonical JSON; `fingerprint` is its SHA-256, so one account saves the same recipe
 * once. At most 100 rows per owner (see app/lib/saved-recipes.ts).
 *
 * `starred`, `chapter` and `note` are the recipe's place in the book (see app/lib/recipe-book.ts): a star, the chapter
 * it's filed under ("" for none) and the cook's own note. They sit beside the recipe, never in `data`, so they don't
 * change its fingerprint and never travel to a dinner that uses it. Each has a default, so a build from before 0017
 * still saves a recipe without naming them.
 */
export const savedRecipes = sqliteTable("saved_recipes", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => chowAccounts.id),
  fingerprint: text("fingerprint").notNull(),
  data: text("data").notNull(),
  savedAt: integer("saved_at").notNull(),
  starred: integer("starred").notNull().default(0),
  chapter: text("chapter").notNull().default(""),
  note: text("note").notNull().default(""),
}, table => [
  index("saved_recipe_owner_time").on(table.ownerId, table.savedAt),
  uniqueIndex("saved_recipe_owner_fingerprint").on(table.ownerId, table.fingerprint),
]);

/**
 * Chat, one row per message, out of the group document (see "chat.send" in app/api/chow and app/api/messages): a
 * message is an insert that touches no group's version, so chat never makes a booking retry, and a group's row stays
 * small however much is said. `name` is the sender's household name as it was then. Read newest first by
 * (group_id, at, id); the bootstrap carries each group's last 50, and the Chat tab pages older ones.
 */
export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  accountId: text("account_id").notNull(),
  name: text("name").notNull(),
  text: text("text").notNull(),
  at: integer("at").notNull(),
}, table => [index("messages_group_time").on(table.groupId, table.at, table.id)]);
/** How far each account has read each group's chat (`at` of the newest message seen), so the dock's dot is the same on every device. */
export const chatSeen = sqliteTable("chat_seen", {
  groupId: text("group_id").notNull(),
  accountId: text("account_id").notNull(),
  at: integer("at").notNull(),
}, table => [primaryKey({ columns: [table.groupId, table.accountId] })]);

/**
 * What each household made of a dinner once it had happened, 1 to 10 (see app/lib/ratings.ts and app/api/ratings): a
 * row of its own per group, dinner and account, and never in the group document, so no group's `data`, nothing
 * /api/chow answers and nothing a browser is sent ever says who gave what, or which households have. All that leaves
 * this table is a dinner's count, its average once two households have scored it, and the asker's own score. A score
 * given again replaces the one before (`at` is when). The rows are found by group and dinner through the key, and by
 * account when one is deleted or asks for its own data.
 */
export const mealRatings = sqliteTable("meal_ratings", {
  groupId: text("group_id").notNull(),
  mealId: text("meal_id").notNull(),
  accountId: text("account_id").notNull(),
  score: integer("score").notNull(),
  at: integer("at").notNull(),
}, table => [
  primaryKey({ columns: [table.groupId, table.mealId, table.accountId] }),
  index("meal_ratings_account").on(table.accountId),
  check("meal_ratings_score", sql`${table.score} BETWEEN 1 AND 10`),
]);

/**
 * Recent AI-planned recipe names (see app/lib/ai-plans.ts and app/api/recipe): kept per group (`group_id` = group UUID)
 * or per account for My recipes (`group_id` = ""), pruned to the latest 10 per scope so Claude remembers what it just
 * planned even when a cook closes the planner without saving, and avoids repeating recent plans unless asked.
 */
export const aiPlans = sqliteTable("ai_plans", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  at: integer("at").notNull(),
}, table => [
  index("ai_plans_group_time").on(table.groupId, table.at),
  index("ai_plans_account_group_time").on(table.accountId, table.groupId, table.at),
]);

/**
 * chow+ and chow host, chow's own subscriptions (see app/lib/plus.ts and app/api/plus): one row per account that has ever
 * set off for Stripe's Checkout, tying it to its Stripe customer before it goes, so whatever Stripe says later of that
 * customer is that account's. The rest is the customer's subscription as Stripe last gave it: `status` in Stripe's own
 * words ("none" before there is one), `tier` which of the two it is for, read off the price it is on ("plus" for
 * chow+, "plusplus" for chow host, null with no subscription or one for neither), `period_end` when what is paid for runs
 * out (ms), `ending` 1 when it is set to stop then rather than renew. `checked` is when Stripe was last asked, taken
 * before the asking: a write only lands over one checked no later, so an answer that was slow to arrive never replaces
 * a newer one. `customer_id` is null once Stripe says that customer has gone. No card detail is ever here: Stripe
 * keeps those. (The table keeps the name it had when there was one subscription, chow Plus.)
 */
export const chowPlus = sqliteTable("chow_plus", {
  accountId: text("account_id").primaryKey(),
  customerId: text("customer_id"),
  subscriptionId: text("subscription_id"),
  status: text("status").notNull().default("none"),
  periodEnd: integer("period_end"),
  ending: integer("ending").notNull().default(0),
  checked: integer("checked").notNull().default(0),
  tier: text("tier"),
}, table => [uniqueIndex("chow_plus_customer").on(table.customerId)]);

/**
 * What someone told whoever runs chow is wrong (see app/lib/moderation.ts and app/api/reports): a group, a household
 * in one, or a message in its chat. `target_id` is that household's account or that message's id, "" for a group.
 * `reason` is one of a few words and `note` the reporter's own; `snapshot` is what was reported as it stood then, as
 * JSON, so the report still reads once a message has gone or a name has changed. One open report per reporter and
 * thing (`reports_once`), however often they press. It stays open until the operator acts on what it is about or
 * dismisses it (`resolved`, and `outcome`: what was done), and goes some weeks after that. `reporter_id` is null once
 * its account has been deleted: the report stays to be dealt with, and says nothing of who made it.
 */
export const reports = sqliteTable("reports", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["group", "member", "message"] }).notNull(),
  groupId: text("group_id").notNull(),
  targetId: text("target_id").notNull(),
  reporterId: text("reporter_id"),
  reason: text("reason").notNull(),
  note: text("note").notNull(),
  snapshot: text("snapshot").notNull(),
  at: integer("at").notNull(),
  resolved: integer("resolved"),
  outcome: text("outcome"),
}, table => [
  uniqueIndex("reports_once").on(table.reporterId, table.kind, table.groupId, table.targetId).where(sql`resolved IS NULL`),
  index("reports_reporter").on(table.reporterId),
]);
/**
 * The key to the operator's door (POST /api/moderation, see app/lib/moderation.ts): one row, made by the Worker the
 * first time anyone knocks, and read by scripts/moderate.mjs straight off the database file. Whoever can read that
 * file runs this deployment, so nothing has to be set for the operator to be let in, and nobody else ever is.
 */
export const operatorKey = sqliteTable("operator_key", {
  id: integer("id").primaryKey(),
  key: text("key").notNull(),
  made: integer("made").notNull(),
}, table => [check("operator_key_one", sql`${table.id} = 1`)]);
