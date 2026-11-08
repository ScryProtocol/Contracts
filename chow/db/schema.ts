import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";

export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
});
/**
 * A group is one JSON document (`data`, a GroupState) saved under compare-and-swap on `version`. The three generated
 * columns read what the queries need to find a group by out of the document, so finding your own groups, the listed
 * ones, an invite or an owner's groups is an index lookup, never a scan that parses every row (see app/api/chow).
 */
export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
  ownerId: text("owner_id").generatedAlwaysAs(sql`json_extract(data, '$.ownerId')`, { mode: "virtual" }),
  listed: integer("listed").generatedAlwaysAs(sql`json_extract(data, '$.listed')`, { mode: "virtual" }),
  inviteCode: text("invite_code").generatedAlwaysAs(sql`json_extract(data, '$.inviteCode')`, { mode: "virtual" }),
}, table => [
  index("groups_owner").on(table.ownerId),
  index("groups_listed").on(table.listed),
  index("groups_invite").on(table.inviteCode),
]);
/**
 * Who is in, or has asked to join, each group: one row per member (`kind` "member") and per request of any status
 * (`kind` "request"), kept in step with `groups.data` by the triggers in drizzle/0003_group_index.sql, never written by
 * the app itself. The index that answers "which groups are this account's" (see app/api/chow, app/api/calendar).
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
});
/**
 * What to tell each account, as it happens (see app/lib/notices.ts): saved in the same batch as the change that
 * caused it, then sent as email by the sender (app/lib/notify.ts, run by the cron trigger or POST /api/notices) and
 * marked `sent`. `payload` is the notice's facts as JSON; `group_id` is "" for notices about the account itself.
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
}, table => [
  index("notices_unsent").on(table.sent, table.created),
  index("notices_account").on(table.accountId, table.created),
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
 * A signed-in account's personal "My recipes" collection. `owner_id` is always the account from the session, never a
 * client's word. `data` is the validated recipe as canonical JSON; `fingerprint` is its SHA-256, so one account saves
 * the same recipe once. At most 100 rows per owner (see app/lib/saved-recipes.ts).
 */
export const savedRecipes = sqliteTable("saved_recipes", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => chowAccounts.id),
  fingerprint: text("fingerprint").notNull(),
  data: text("data").notNull(),
  savedAt: integer("saved_at").notNull(),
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
